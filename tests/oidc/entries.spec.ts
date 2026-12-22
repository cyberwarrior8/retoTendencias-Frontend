import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { authenticate } from "./support";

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
