import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { access, authenticate } from "./support";

test.skip(process.env.PACC_ENTRADAS !== "1", "Ejecutar tests/fixtures/entradas.py");

test("solo habilita una institución verificada y descarta respuestas anteriores", async ({ page }) => {
  await page.goto("/institucion");
  const company = page.getByLabel("Institución", { exact: true });
  const login = page.getByRole("button", { name: "Iniciar sesión" });
  await page.getByLabel("Usuario o correo electrónico").fill("planificador-a");
  await expect(login).toBeDisabled();
  const route = "**/api/v1/acceso/institucion";
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let seen!: () => void;
  const arrived = new Promise<void>(resolve => { seen = resolve; });
  await page.route(route, async request => {
    const response = await request.fetch();
    seen();
    await held;
    await request.fulfill({ response });
  }, { times: 1 });
  await company.fill("A");
  await arrived;
  await company.fill("Ausente");
  await expect(page.getByText(/Institución no encontrada/)).toBeVisible();
  release();
  await expect(company).toHaveAttribute("aria-invalid", "true");
  await expect(login).toBeDisabled();
  await company.press("Enter");
  await expect(page).toHaveURL(/\/institucion$/);
  await page.screenshot({ path: "test-results/no-encontrada.png" });
  await company.fill("  Institución A ");
  await expect(page.getByText("Institución verificada")).toBeVisible();
  await expect(login).toBeEnabled();
  await page.screenshot({ path: "test-results/verificada.png" });
  await page.route(route, r => r.abort(), { times: 1 });
  await login.click();
  await expect(page.getByText(/No se pudo consultar el directorio/)).toBeVisible();
  await expect(login).toBeDisabled();
  await page.getByRole("button", { name: "Volver a consultar" }).click();
  await expect(login).toBeEnabled();
  await expect(company).toHaveValue("  Institución A ");
});

for (const [account, password, entry] of [
  ["planificador-a", "USER_A", "B"], ["planificador-a", "USER_A", "plataforma"], ["plataforma", "PLATFORM", "A"],
]) {
  test("deniega " + account + " en " + entry, async ({ page }) => {
    await page.goto("/#inicio");
    await authenticate(page, account, password, "Iniciar sesión", entry);
    await expect(page.locator("h1")).toHaveText("Acceso denegado");
    await expect(page.locator("header")).toHaveCount(0);
    await expect(page.getByRole("navigation")).toHaveCount(0);
    await page.reload();
    await expect(page.locator("form")).toBeVisible();
    await expect(page.locator("header")).toHaveCount(0);
  });
}

test("reflujo, contraste y navegación por teclado en ambas entradas", async ({ page }) => {
  for (const path of ["/plataforma", "/institucion"]) {
    await page.goto(path);
    const company = page.getByLabel("Institución", { exact: true });
    await expect(company).toHaveCount(path === "/plataforma" ? 0 : 1);
    await page.keyboard.press("Tab");
    if (path === "/institucion") {
      await expect(company).toBeFocused();
      await company.fill("desconocida");
      await expect(company).toHaveAttribute("aria-invalid", "true");
      await page.keyboard.press("Tab");
    }
    await expect(page.getByLabel("Usuario o correo electrónico")).toBeFocused();
    for (const width of [320, 390, 834, 1440]) {
      await page.setViewportSize({ width, height: 860 });
      await page.emulateMedia({ colorScheme: width === 834 ? "dark" : "light",
        contrast: width === 390 ? "more" : "no-preference", reducedMotion: "reduce" });
      await page.evaluate(zoom => document.documentElement.style.fontSize = zoom, width === 320 ? "200%" : "100%");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const report = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      expect(report.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
    }
  }
});

test("acepta barras finales y descarta una sesión del otro acceso", async ({ page }) => {
  const institution = page.getByLabel("Institución", { exact: true });
  await page.goto("/plataforma/?desde=portal#inicio");
  await expect(page.locator("h1")).toHaveText("Acceso de plataforma");
  await expect(institution).toHaveCount(0);
  await access(page, "plataforma", "PLATFORM");
  await page.goto("/plataforma//#inicio");
  await expect(page.locator("header")).toContainText("Plataforma PACC");
  await page.goto("/institucion/#inicio");
  await expect(institution).toBeVisible();
  await expect(page.locator("header")).toHaveCount(0);
  await access(page, "planificador-a", "USER_A");
  await page.goto("/plataforma/#inicio");
  await expect(page.locator("h1")).toHaveText("Acceso de plataforma");
  await expect(institution).toHaveCount(0);
  await expect(page.locator("header")).toHaveCount(0);
});

test("al limpiar la búsqueda sin resultados el foco vuelve al campo de borradores", async ({ page }) => {
  await page.route("**/api/v1/requerimientos", route => route.fulfill({ json: [{
    requerimientoId: "A-101", ejercicioId: 1001, periodoId: 1, anio: 2026, moneda: "DOP",
    revision: 1, estado: "borrador", departamentoId: 11, montoAnual: "0.00", numeroLineas: 0,
    proyectoId: null, fuenteId: null, areaId: null, responsableId: null,
  }] }));
  await page.goto("/institucion/#requerimientos");
  await access(page, "planificador-a", "USER_A");
  const search = page.getByRole("searchbox", { name: "Buscar borradores" });
  await search.fill("sin-datos");
  await page.getByRole("button", { name: "Limpiar búsqueda" }).press("Enter");
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await expect(page.getByRole("button", { name: "Detalle trimestral" })).toBeVisible();
});

for (const action of ["cerrar", "cerrar sin escritura", "denegar"]) {
  test("retira el portal al " + action + " con almacenamiento bloqueado", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.name));
    await page.goto("/institucion/#requerimientos");
    await access(page, "planificador-a", "USER_A");
    await expect(page.getByRole("button", { name: "Actualizar lista" })).toBeEnabled();
    await page.evaluate(blockWrites => {
      window.name = "pestana-de-prueba";
      const deny = () => { throw new DOMException("Bloqueado", "SecurityError"); };
      Storage.prototype.removeItem = deny;
      if (blockWrites) Storage.prototype.setItem = deny;
    }, action === "cerrar sin escritura");
    if (action.startsWith("cerrar")) {
      await page.getByRole("button", { name: "Cerrar sesión" }).click();
      await expect(page.locator("h1")).toHaveText("No se pudo verificar el acceso");
      await page.getByRole("button", { name: "Reintentar" }).click();
      await expect(page.locator("h1")).toHaveText("Acceso institucional");
    } else {
      await page.route("**/api/v1/sesion", route => route.fulfill({ status: 403 }));
      await page.getByText("Actualizar acceso").click();
      await expect(page.locator("h1")).toHaveText("Acceso denegado");
    }
    await expect(page.locator("header, nav")).toHaveCount(0);
    // Una navegación crea una entrada de historial distinta antes de recargar.
    await page.goto("/institucion/?volver=1");
    await expect(page.locator("form")).toBeVisible();
    await expect(page.locator("header, nav")).toHaveCount(0);
    expect(await page.evaluate(() => window.name)).toBe("pestana-de-prueba");
    await page.reload();
    await expect(page.locator("form")).toBeVisible();
    await expect(page.locator("header, nav")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
