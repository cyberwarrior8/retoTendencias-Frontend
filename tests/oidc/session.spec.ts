import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

async function authenticate(page: Page, user: string, key: string, action = "Iniciar sesión") {
  const password = process.env[key];
  if (!password) throw new Error("Falta la cuenta sintética " + key);
  await page.getByRole("button", { name: action }).click();
  await page.locator("#password").waitFor({ timeout: 8_000 });
  const authority = process.env.VITE_OIDC_AUTHORITY || "http://127.0.0.1:18080/realms/pacc";
  expect(page.url().startsWith(authority + "/protocol/openid-connect/auth?")).toBe(true);
  if (!(await page.locator("#username").isVisible())) {
    await page.getByRole("button", { name: "Restart login" }).click();
  }
  await page.locator("#username").fill(user, { timeout: 8_000 });
  expect(page.url().startsWith(authority + "/")).toBe(true);
  await page.locator("#password").fill(password);
  await page.locator("#kc-login").click();
}

async function access(page: Page, user: string, key: string, action?: string) {
  await authenticate(page, user, key, action);
  await expect(page.locator("header")).toBeVisible({ timeout: 15_000 });
  expect(new URL(page.url()).search).toBe("");
}

test("PKCE, retorno, navegación protegida, recarga y salida", async ({ page }) => {
  await page.goto("/#instituciones");
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await access(page, "admin-a", "ADMIN_A");
  await expect(page.locator("h1")).toHaveText("Instituciones");
  await expect(page.locator("header")).toContainText("Institución A");
  await page.reload();
  await expect(page.locator("h1")).toHaveText("Instituciones");
  await page.goto("/#requerimientos");
  await expect(page.locator("h1")).toHaveText("Acceso denegado");
  await page.getByText("Volver al inicio").click();
  await expect(page.locator("h1")).toHaveText("Mi acceso");
  await page.getByText("Cerrar sesión").click();
  await page.locator("#kc-logout").click();
  await expect(page.getByRole("button", { name: "Iniciar sesión" })).toBeVisible();
  await page.reload();
  await expect(page.locator("header")).toHaveCount(0);
});

test("BE-01-02 · el registro de plataforma no da acceso a módulos institucionales", async ({ page }) => {
  test.skip(!process.env.PLATFORM, "Requiere BE-01-02 y la cuenta de plataforma");
  await page.goto("/#instituciones");
  await access(page, "plataforma", "PLATFORM");
  await expect(page.locator("header")).toContainText("Plataforma PACC");
  await expect(page.locator("h1")).toHaveText("Instituciones");
  await expect(page.locator("main")).toContainText("Registro de instituciones");
  await page.goto("/#usuarios");
  await expect(page.locator("h1")).toHaveText("Acceso denegado");
});

test("ESC-001 · dos pestañas conservan el ámbito durante una consulta tardía", async ({ page, context }) => {
  await page.goto("/#requerimientos");
  await access(page, "planificador-a", "USER_A");
  await expect(page.locator("h1")).toHaveText("Mis requerimientos");
  const other = await context.newPage();
  await other.goto("/#correcciones");
  const gate = deferred();
  const pending = deferred();
  await page.route("**/api/v1/sesion", async (route) => {
    const response = await route.fetch();
    pending.resolve();
    await gate.promise;
    await route.fulfill({ response });
  });
  await page.getByText("Actualizar acceso").click();
  await pending.promise;
  await access(other, "planificador-b", "USER_B");
  await expect(other.locator("header")).toContainText("Institución B");
  gate.resolve();
  await expect(page.locator("header")).toContainText("Institución A");
  await expect(other.locator("header")).toContainText("Institución B");
  await expect(other.locator("h1")).toHaveText("Correcciones");
  await expect(other.getByRole("link", { name: "Instituciones" })).toHaveCount(0);
});

test("cambiar cuenta reemplaza ámbito y permisos, sin redirigir a una vista ajena", async ({ page }) => {
  await page.goto("/#instituciones");
  await access(page, "admin-a", "ADMIN_A");
  await expect(page.getByRole("link", { name: "Usuarios y roles" })).toBeVisible();
  await access(page, "planificador-b", "USER_B", "Cambiar cuenta");
  await expect(page.locator("h1")).toHaveText("Acceso denegado");
  await expect(page.locator("header")).toContainText("Institución B");
  await expect(page.getByRole("link", { name: "Usuarios y roles" })).toHaveCount(0);
  await page.getByText("Volver al inicio").click();
  await expect(page.locator("main")).toContainText("Departamento 22");
  await expect(page.locator("body")).not.toContainText("Institución A");
});

test("ESC-005 · una ruta directa con sesión caducada requiere nuevo acceso", async ({ page }) => {
  await page.goto("/#requerimientos");
  await access(page, "planificador-a", "USER_A");
  await page.clock.setFixedTime(new Date(Date.now() + 86_400_000));
  await page.reload();
  await expect(page.locator("h1")).toHaveText("Sesión vencida");
  await expect(page.getByRole("button", { name: "Iniciar sesión" })).toBeVisible();
  await expect(page.locator("nav")).toHaveCount(0);
});

test("ESC-005 · una denegación retira el contexto y permite recuperar el acceso", async ({ page }) => {
  await page.goto("/#requerimientos");
  await access(page, "planificador-a", "USER_A");
  await page.route("**/api/v1/sesion", route => route.fulfill({ status: 401 }), { times: 1 });
  await page.getByText("Actualizar acceso").click();
  await expect(page.locator("h1")).toHaveText("Sesión vencida");
  await expect(page.locator("header")).toHaveCount(0);
  await access(page, "planificador-a", "USER_A");
  await expect(page.locator("h1")).toHaveText("Mis requerimientos");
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
    await expect(page.locator("nav")).toHaveCount(0);
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(page.locator("h1")).toHaveText("Correcciones");
    await expect(page.locator("header")).toContainText("Institución B");
  });
}

test("una lectura interrumpida oculta los datos hasta revalidar la sesión", async ({ page }) => {
  await page.goto("/#requerimientos");
  await access(page, "planificador-a", "USER_A");
  await page.route("**/api/v1/sesion", route => route.abort(), { times: 1 });
  await page.getByText("Actualizar acceso").click();
  await expect(page.locator("h1")).toHaveText("No se pudo verificar el acceso");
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
