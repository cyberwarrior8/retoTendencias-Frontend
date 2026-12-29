import { brand } from "./brand";
import { access, authenticate, settings } from "./support";
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function openDrafts(page: Page) {
  await page.goto("/#requerimientos");
  await access(page, "planificador-a", "USER_A", { open: "requerimientos" });
  await expect(page.locator("h1")).toHaveText("Mis requerimientos");
  // El listado verifica la sesión al montarse. Esperar esa consulta antes de simular fallos.
  await expect(page.getByRole("button", { name: "Actualizar lista" })).toBeEnabled();
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

test("PKCE, retorno, navegación protegida, recarga y salida", async ({ page }) => {
  await page.goto("/#instituciones");
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await access(page, "admin-a", "ADMIN_A", { open: "instituciones" });
  await expect(page.locator("h1")).toHaveText("Instituciones");
  await expect(page.locator("header")).toContainText("Institución A");
  await brand(page);
  await page.reload();
  await expect(page.locator("h1")).toHaveText("Instituciones");
  await page.goto("/#requerimientos");
  await expect(page.locator("h1")).toHaveText("Acceso denegado");
  await page.getByText("Volver al inicio").click();
  await expect(page.locator("h1")).toHaveText("Mi acceso");
  await settings(page);
  await page.getByText("Cerrar sesión").click();
  await expect(page.locator("#institution")).toHaveValue("");
  await expect(page.getByRole("button", { name: "Iniciar sesión" })).toBeVisible();
  await page.reload();
  await expect(page.locator("header")).toHaveCount(0);
});

test("BE-01-02 · el registro de plataforma no da acceso a módulos institucionales", async ({ page }) => {
  test.skip(!process.env.PLATFORM, "Requiere BE-01-02 y la cuenta de plataforma");
  await page.goto("/plataforma#instituciones");
  await access(page, "plataforma", "PLATFORM", { open: "instituciones" });
  await expect(page.locator("header")).toContainText("Plataforma PACC");
  await expect(page.locator("h1")).toHaveText("Instituciones");
  await expect(page.locator("main")).toContainText("Registro de instituciones");
  await page.goto("/#usuarios");
  await expect(page.locator("h1")).toHaveText("Acceso denegado");
});

test("ESC-001 · dos pestañas conservan el ámbito durante una consulta tardía", async ({ page, context }) => {
  await openDrafts(page);
  const other = await context.newPage();
  await other.goto("/#correcciones");
  const gate = deferred();
  const pending = deferred();
  await page.route("**/api/v1/sesion", async (route) => {
    const response = await route.fetch();
    pending.resolve();
    await gate.promise;
    await route.fulfill({ response });
  }, { times: 1 });
  await page.getByText("Actualizar acceso").click();
  await pending.promise;
  await access(other, "planificador-b", "USER_B", { open: "correcciones" });
  await expect(other.locator("header")).toContainText("Institución B");
  gate.resolve();
  // El listado vuelve a validar la sesión al montarse. Esperar también esa lectura.
  await expect(page.getByRole("button", { name: "Actualizar lista" })).toBeEnabled();
  await expect(page.locator("header")).toContainText("Institución A");
  await expect(other.locator("header")).toContainText("Institución B");
  await expect(other.locator("h1")).toHaveText("Correcciones");
  await expect(other.getByRole("link", { name: "Instituciones" })).toHaveCount(0);
});

test("cambiar cuenta reemplaza ámbito y permisos, sin redirigir a una vista ajena", async ({ page }) => {
  await page.goto("/#instituciones");
  await access(page, "admin-a", "ADMIN_A", { open: "instituciones" });
  await page.getByRole("link", { name: "Usuarios y roles" }).click();
  await page.getByRole("button", { name: "Crear usuario" }).click();
  await page.getByRole("textbox", { name: "Nombre de la persona", exact: true }).fill("Copia de A");
  await page.getByRole("button", { name: "Guardar para después" }).click();
  await expect(page.getByRole("button", { name: "Crear usuario" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("pacc.formularios.v1")?.includes("Copia de A"))).toBe(true);
  await access(page, "planificador-b", "USER_B", { change: true });
  expect(await page.evaluate(() => sessionStorage.getItem("pacc.formularios.v1"))).toBeNull();
  await expect(page.locator("h1")).toHaveText("Mi acceso");
  await expect(page.locator("header")).toContainText("Institución B");
  await expect(page.getByRole("link", { name: "Usuarios y roles" })).toHaveCount(0);
  await expect(page.locator("main")).toContainText("D1 - Departamento B1");
  await page.goto("/#instituciones");
  await expect(page.locator("h1")).toHaveText("Acceso denegado");
  await expect(page.locator("body")).not.toContainText("Institución A");
});

test("PACC-13 · cambiar de cuenta abre Mi acceso aunque ambas puedan usar el módulo anterior", async ({ page }) => {
  await openDrafts(page);
  await page.reload();
  await expect(page.locator("main h1")).toHaveText("Mis requerimientos");
  const opened = page.waitForEvent("popup");
  await page.evaluate(() => { window.open("/#requerimientos", "_blank"); });
  const other = await opened;
  await expect(other.locator("header")).toContainText("Institución A");
  let exits = 0;
  page.on("request", request => {
    if (request.method() === "POST" && request.url().endsWith("/api/v1/sesion/cerrar")) exits++;
  });
  await access(page, "planificador-b", "USER_B", { change: true });
  expect(exits).toBe(0);
  await expect(page.locator("header")).toContainText("Institución B");
  await expect(page.getByRole("link", { name: "Mis requerimientos" })).toBeVisible();
  await expect(page.locator("main")).not.toContainText("Institución A");
  await other.reload();
  await expect(other.locator("header")).toContainText("Institución A");
  await expect(other.locator("main h1")).toHaveText("Mis requerimientos");
  await expect(page).toHaveURL(/#inicio$/);
  await expect(page.locator("main h1")).toHaveText("Mi acceso");
});

test("ESC-005 · una ruta directa con sesión caducada requiere nuevo acceso", async ({ page }) => {
  await openDrafts(page);
  await page.clock.setFixedTime(new Date(Date.now() + 86_400_000));
  await page.reload();
  await expect(page.locator("h1")).toHaveText("Sesión vencida");
  await brand(page, true);
  await expect(page.locator("main a")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Iniciar sesión" })).toBeVisible();
  await expect(page.locator("nav")).toHaveCount(0);
});

test("ESC-005 · una denegación retira el contexto y permite recuperar el acceso", async ({ page }) => {
  await openDrafts(page);
  await page.route("**/api/v1/sesion", route => route.fulfill({ status: 401 }), { times: 1 });
  await page.getByText("Actualizar acceso").click();
  await expect(page.locator("h1")).toHaveText("Sesión vencida");
  await expect(page.locator("header")).toHaveCount(0);
  await access(page, "planificador-a", "USER_A");
  await expect(page.locator("h1")).toHaveText("Mi acceso");
  await page.route("**/api/v1/sesion", route => route.fulfill({ status: 403 }), { times: 1 });
  await page.getByText("Actualizar acceso").click();
  await expect(page.locator("h1")).toHaveText("Acceso denegado");
  await expect(page.locator("nav")).toHaveCount(0);
});

for (const cause of ["red", "503"]) {
  test("reintenta la primera consulta tras autenticarse ante fallo de " + cause, async ({ page }) => {
    await page.goto("/#correcciones");
    await page.route("**/api/v1/sesion", route => cause === "red"
      ? route.abort()
      : route.fulfill({ status: 503, json: { code: "DEPENDENCIA_NO_DISPONIBLE" } }),
    { times: 1 });
    await authenticate(page, "planificador-b", "USER_B");
    await expect(page.locator("h1")).toHaveText("No se pudo verificar el acceso");
    await brand(page, true);
    await expect(page.locator("main a")).toHaveCount(0);
    await expect(page.locator("nav")).toHaveCount(0);
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(page.locator("h1")).toHaveText("Mi acceso");
    await expect(page.locator("header")).toContainText("Institución B");
  });
}

test("una lectura interrumpida oculta los datos hasta revalidar la sesión", async ({ page }) => {
  await openDrafts(page);
  await page.route("**/api/v1/sesion", route => route.abort(), { times: 1 });
  await page.getByText("Actualizar acceso").click();
  await expect(page.locator("h1")).toHaveText("No se pudo verificar el acceso");
  await expect(page.locator("main a")).toHaveCount(0);
  await expect(page.locator("header")).toHaveCount(0);
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.locator("h1")).toHaveText("Mis requerimientos");
  await expect(page.locator("header")).toContainText("Institución A");
  await page.setViewportSize({ width: 320, height: 720 });
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(audit.violations.map((v) => v.id)).toEqual([]);
});

test("rechaza un retorno sin estado y ofrece una recuperación accesible", async ({ page }) => {
  await page.goto("/#inicio");
  await access(page, "planificador-a", "USER_A");
  await page.goto("/callback?state=desconocido");
  await expect(page.locator("h1")).toHaveText("No se pudo verificar el acceso");
  await expect(page.locator("main a")).toHaveCount(0);
  expect(new URL(page.url()).search).toBe("");
  await page.setViewportSize({ width: 320, height: 720 });
  await expect(page.getByRole("button", { name: "Iniciar sesión" })).toBeVisible();
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(audit.violations.map((v) => v.id)).toEqual([]);
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.locator("h1")).toHaveText("Acceso institucional");
  await expect(page.locator("header")).toHaveCount(0);
});

for (const same of [true, false]) {
  test("FE-02-01 · elección de cuenta en " + (same ? "la misma pestaña" : "otra pestaña"), async ({ page, context }) => {
    test.skip(!process.env.PLATFORM, "Requiere la cuenta de plataforma");
    await page.goto("/#inicio");
    await access(page, "admin-a", "ADMIN_A");
    const target = same ? page : await context.newPage();
    // Observar el documento de confirmación antes de que access.js solicite su reinicio.
    await target.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        if (!document.querySelector("#restart")) return;
        const form = document.querySelector<HTMLFormElement>("#kc-form-login");
        const hidden = form?.hidden && !form.textContent?.includes("admin-a");
        sessionStorage.setItem("prueba.cuentaOculta", String(hidden));
      }, { once: true });
    });
    await target.goto("/plataforma#instituciones");
    await expect(target.locator("#username")).toHaveValue("");
    expect(await target.evaluate(() => sessionStorage.getItem("prueba.cuentaOculta"))).toBe("true");
    await expect(target.locator("#institution")).toHaveCount(0);
    await expect(target.locator("main")).not.toContainText("admin-a");
    await access(target, "plataforma", "PLATFORM", { open: "instituciones" });
    await expect(target.locator("header")).toContainText("Plataforma PACC");
    await expect(target.locator("main")).toContainText("Registro de instituciones");
    await target.goto("/institucion#organizacion");
    await expect(target.locator("#username")).toHaveValue("");
    await expect(target.locator("#institution")).toHaveValue("");
    await expect(target.locator("#kc-login")).toBeDisabled();
    await access(target, "admin-a", "ADMIN_A", { open: "organizacion" });
    await expect(target.locator("header")).toContainText("Institución A");
    await expect(target.locator("h1")).toHaveText("Organización");
  });
}

test("FE-02-01 · un cambio de cuenta vencido conserva el bloqueo del acceso institucional", async ({ page }) => {
  test.skip(!process.env.PLATFORM, "Requiere la cuenta de plataforma");
  await page.goto("/plataforma#instituciones");
  await access(page, "plataforma", "PLATFORM");
  await page.addInitScript(() => {
    if (location.pathname.includes("/login-actions/")) {
      const now = Date.now;
      Date.now = () => now() + 31_000;
    }
  });
  await page.goto("/institucion#organizacion");
  await expect(page.locator("#description")).toContainText("Vuelve a entrar desde el portal");
  await expect(page.locator("form")).toBeHidden();
  await expect(page.locator("header")).toHaveCount(0);
});
