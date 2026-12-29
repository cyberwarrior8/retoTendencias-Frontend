import { expect, test, type Page } from "@playwright/test";
import { access, settings } from "./support";

test.skip(process.env.PACC_ENTRADAS !== "1", "Ejecutar tests/fixtures/entradas.py");

const name = "Propuesta de organización sin guardar";
const prompt = (page: Page) => page.getByLabel("Nombre", { exact: true });
const expired = (page: Page) => page.getByRole("heading", { name: "Sesión vencida" });
const renewed = (page: Page) => page.waitForResponse(r => r.url().endsWith("/api/v1/sesion") && r.status() === 200);

async function draft(page: Page) {
  await page.clock.install();
  await page.goto("/#organizacion");
  await access(page, "admin-a", "ADMIN_A", { open: "organizacion" });
  await page.getByRole("button", { name: "Nuevo nivel", exact: true }).click();
  await page.getByLabel("Código", { exact: true }).fill("U-" + Date.now());
  await prompt(page).fill(name);
}

test("ESC-005 · conserva la propuesta al superar los 240 segundos y guarda una sola vez", async ({ page }) => {
  await draft(page);
  let writes = 0;
  page.on("request", r => {
    if (r.method() === "POST" && r.url().endsWith("/api/v1/organizacion")) writes++;
  });
  const checked = renewed(page);
  await page.clock.fastForward(241_000);
  await checked;
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(prompt(page)).toHaveValue(name);
  expect(await page.evaluate(() => [sessionStorage, localStorage].every(storage =>
    !/refresh_token|id_token|Propuesta de organización/.test(JSON.stringify(storage))))).toBe(true);
  expect(writes).toBe(0);
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  expect(writes).toBe(1);
  await settings(page);
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.locator("#institution")).toBeVisible();
  await page.reload();
  await expect(page.locator("header")).toHaveCount(0);
});

test("avisa antes del límite de inactividad y permite continuar con la edición", async ({ page }) => {
  await draft(page);
  const idle = 15 * 60_000;
  const checked = renewed(page);
  await page.clock.fastForward(5 * 60_000);
  await checked;
  await expect(prompt(page)).toHaveValue(name);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.clock.fastForward(idle - 5 * 60_000 - 55_000);
  await page.getByRole("button", { name: "Continuar sesión" }).click();
  await expect(prompt(page)).toHaveValue(name);
  await page.clock.fastForward(idle + 1_000);
  await expect(expired(page)).toBeVisible();
  await expect(prompt(page)).toHaveCount(0);
});

test("una renovación fallida avisa, permite conservar la propuesta y lleva a un nuevo acceso", async ({ page }) => {
  await draft(page);
  await page.route("**/protocol/openid-connect/token", route => route.abort(), { times: 1 });
  await page.clock.fastForward(185_000);
  await expect(page.getByRole("dialog")).toContainText("historial");
  await page.getByRole("button", { name: "Volver al formulario" }).click();
  await expect(prompt(page)).toHaveValue(name);
  await page.clock.fastForward(60_000);
  await expect(expired(page)).toBeVisible();
  await expect(page.getByRole("main")).toContainText("antes de repetirlo");
  await access(page, "planificador-b", "USER_B");
  await expect(page.locator("header")).toContainText("Institución B");
  await expect(page.locator("body")).not.toContainText(name);
});

test("un permiso revocado durante la renovación retira el formulario", async ({ page }) => {
  await draft(page);
  await page.route("**/api/v1/sesion", route => route.fulfill({ status: 403 }), { times: 1 });
  await page.clock.fastForward(185_000);
  await expect(page.getByRole("heading", { name: "Acceso denegado" })).toBeVisible();
  await expect(prompt(page)).toHaveCount(0);
  await expect(page.locator("header")).toHaveCount(0);
});

test("la renovación de A no recoge la cuenta B de otra pestaña", async ({ page, context }) => {
  await draft(page);
  // Playwright adelanta todo el contexto. La cuenta B debe seguir dentro de su primer token.
  await page.clock.fastForward(90_000);
  const other = await context.newPage();
  await other.goto("/#requerimientos");
  await access(other, "planificador-b", "USER_B", { open: "requerimientos" });
  const changed = page.waitForResponse(r => r.url().endsWith("/protocol/openid-connect/token"), { timeout: 10_000 });
  await page.bringToFront();
  await page.clock.fastForward(95_000);
  const status = (await changed).status();
  expect(status).toBe(400);
  await expect(page.getByRole("heading", { name: "No se pudo renovar la sesión" })).toBeVisible();
  await expect(page.locator("header")).toContainText("Institución A");
  await expect(prompt(page)).toHaveValue(name);
  await page.clock.fastForward(60_000);
  await expect(expired(page)).toBeVisible();
  await expect(page.locator("header")).toHaveCount(0);
  await expect(other.locator("header")).toContainText("Institución B");
});

test("si la respuesta del guardado sigue pendiente al vencer, la escritura no se repite", async ({ page }) => {
  await draft(page);
  let writes = 0;
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/v1/organizacion", async route => {
    if (route.request().method() !== "POST") return route.continue();
    writes++;
    const saved = await route.fetch();
    expect(saved.ok()).toBe(true);
    await wait;
    await route.fulfill({ response: saved }).catch(() => {});
  });
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect.poll(() => writes).toBe(1);
  await page.route("**/protocol/openid-connect/token", route => route.abort(), { times: 1 });
  await page.clock.fastForward(185_000);
  await expect(page.getByRole("dialog")).toContainText("historial");
  await page.clock.fastForward(60_000);
  await expect(expired(page)).toBeVisible();
  release();
  await access(page, "admin-a", "ADMIN_A", { open: "organizacion" });
  await expect(page.getByRole("heading", { name: "Organigrama" })).toBeVisible();
  expect(writes).toBe(1);
});

test("una respuesta de renovación tardía no reabre la sesión cerrada", async ({ page }) => {
  await page.clock.install();
  await page.goto("/#inicio");
  await access(page, "admin-a", "ADMIN_A");
  await settings(page);
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  let ready = false;
  await page.route("**/protocol/openid-connect/token", async route => {
    const result = await route.fetch();
    expect(result.ok()).toBe(true);
    ready = true;
    await wait;
    await route.fulfill({ response: result }).catch(() => {});
  }, { times: 1 });
  await page.clock.fastForward(185_000);
  await expect.poll(() => ready).toBe(true);
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.locator("#institution")).toBeVisible();
  release();
  await page.goto("/#inicio");
  await expect(page.locator("#institution")).toBeVisible();
  await expect(page.locator("header")).toHaveCount(0);
});

test("una recarga usa la sesión del proveedor o avisa antes de perder la edición", async ({ page }) => {
  await page.clock.install();
  await page.goto("/#organizacion");
  await access(page, "admin-a", "ADMIN_A", { open: "organizacion" });
  await page.reload();
  await page.getByRole("button", { name: "Nuevo nivel", exact: true }).click();
  await prompt(page).fill(name);
  const decision = page.waitForResponse(r => r.url().includes("/protocol/openid-connect/auth?") &&
    new URL(r.url()).searchParams.get("prompt") === "none");
  await page.clock.fastForward(185_000);
  await decision;
  const warning = page.getByRole("heading", { name: "No se pudo renovar la sesión" });
  await expect.poll(() => page.evaluate(() => {
    const key = Object.keys(sessionStorage).find(k => k.startsWith("oidc.user:"));
    const expires = key && JSON.parse(sessionStorage.getItem(key)!).expires_at;
    return expires > Date.now() / 1000 + 120 || !!document.querySelector("dialog[open]");
  }), { timeout: 16_000 }).toBe(true);
  if (await warning.isVisible()) await page.getByRole("button", { name: "Volver al formulario" }).click();
  await expect(prompt(page)).toHaveValue(name);
  await expect(page.locator("header")).toContainText("Institución A");
});

test("el aviso sobre un diálogo presupuestario conserva el clasificador sin guardar", async ({ page }) => {
  await page.clock.install();
  await page.goto("/#techos");
  await access(page, "admin-a", "ADMIN_A", { open: "techos" });
  await page.locator(".budget-catalog summary").click();
  await page.getByRole("button", { name: "Gestionar clasificadores" }).click();
  const field = page.getByLabel("Nombre", { exact: true });
  await field.fill("Clasificador por terminar");
  await page.route("**/protocol/openid-connect/token", route => route.abort(), { times: 1 });
  await page.clock.fastForward(185_000);
  await page.getByRole("button", { name: "Volver al formulario" }).click();
  await expect(field).toHaveValue("Clasificador por terminar");
  await expect(page.getByRole("dialog")).toHaveCount(1);
});
