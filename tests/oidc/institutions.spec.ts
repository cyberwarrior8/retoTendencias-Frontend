import { brand, icons } from "./brand";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { access } from "./support";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
const parameters = { region: "Norte", activo: true, lista: [1, "dos"], detalle: { limite: null } };

async function inspect(page: Page, info: TestInfo, label: string) {
  await page.screenshot({ path: info.outputPath(label + ".png"), fullPage: true });
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(audit.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
}

test("RF-001 · alta, edición, logo, conflictos y estado confirmado", async ({ page }, info) => {
  test.skip(!process.env.PLATFORM, "Requiere el operador de BE-01-02");
  const key = "PRUEBA-" + Date.now();
  const name = "Unidad de Compras de Ensayo " + key;
  const row = page.getByRole("article").filter({ hasText: key });
  const save = page.getByRole("button", { name: "Guardar cambios" });
  await page.goto("/plataforma#instituciones");
  await access(page, "plataforma", "PLATFORM");
  await page.getByRole("button", { name: "Nueva institución" }).click();
  await page.getByLabel("Código").fill(key);
  await page.getByLabel("Nombre").fill(name);
  await page.getByLabel("Dominio").fill("a.example.invalid");
  await page.getByLabel("Ejercicio fiscal").fill("2026");
  await page.getByLabel("Parámetros").fill(JSON.stringify(parameters, null, 2));
  const upload = page.getByLabel("Logo (opcional)");
  await upload.setInputFiles({ name: "prueba.png", mimeType: "image/png", buffer: png.subarray(0, 33) });
  await save.click();
  await expect(page.getByText(/Use un PNG en base64/)).toBeVisible();
  await expect(page.getByLabel("Nombre")).toHaveValue(name);
  await upload.setInputFiles({ name: "prueba.png", mimeType: "image/png", buffer: png });
  await save.click();
  await expect(page.getByText("El dominio ya está registrado.")).toBeVisible();
  await expect(page.getByLabel("Dominio")).toHaveAttribute("aria-invalid", "true");
  await inspect(page, info, "formulario");
  const domain = page.getByLabel("Dominio");
  await expect(domain).toBeFocused();
  await domain.clear();
  await domain.pressSequentially(key.toLowerCase() + ".example.invalid");
  await expect(domain).toHaveValue(key.toLowerCase() + ".example.invalid");
  await save.click();
  await expect(row).toContainText("Activa");
  await expect(row.locator("img")).toHaveCount(1);
  await expect(row.locator("img")).toHaveAttribute("src", /^data:image\/png;base64,/);
  await brand(page);
  await inspect(page, info, "registro");
  await page.reload();
  await row.getByRole("button", { name: "Editar" }).click();
  await expect(page.getByLabel("Código")).toHaveAttribute("readonly", "");
  expect(JSON.parse(await page.getByLabel("Parámetros").inputValue())).toEqual(parameters);
  await page.getByLabel("Moneda").fill("USD");
  await save.click();
  await expect(page.getByText("Conserve la moneda del ejercicio.")).toBeVisible();
  await expect(page.getByLabel("Moneda")).toHaveValue("USD");
  await page.getByLabel("Ejercicio fiscal").fill("2027");
  await page.getByLabel("Parámetros").fill(JSON.stringify({ ...parameters, region: "Sur" }));
  await save.click();
  await expect(row).toContainText("2027 USD");
  await expect(row.locator("img")).toHaveCount(1);
  await page.setViewportSize({ width: 320, height: 720 });
  await row.getByRole("button", { name: "Desactivar" }).click();
  await page.getByRole("button", { name: "Cancelar" }).click();
  await expect(row).toContainText("Activa");
  await row.getByRole("button", { name: "Desactivar" }).click();
  await page.getByRole("button", { name: "Confirmar desactivación" }).click();
  await expect(row).toContainText("Inactiva");
  await page.reload();
  await expect(row).toContainText("Inactiva");
  await inspect(page, info, "registro-movil");
  await row.getByRole("button", { name: "Ver datos" }).click();
  await expect(save).toHaveCount(0);
  expect(JSON.parse(await page.getByLabel("Parámetros").inputValue())).toEqual({ ...parameters, region: "Sur" });
  await page.getByRole("button", { name: "Volver" }).click();
  await row.getByRole("button", { name: "Activar" }).click();
  await page.getByRole("button", { name: "Confirmar activación" }).click();
  await row.getByRole("button", { name: "Editar" }).click();
  await page.getByRole("button", { name: "Quitar logo" }).click();
  await inspect(page, info, "formulario-movil");
  await save.click();
  await expect(row).toContainText("Activa");
  await page.reload();
  await expect(row).toContainText("2027 USD");
  await expect(row.locator("img")).toHaveCount(0);
  await brand(page);
});

test("QA-ACC-01 · advertir coincidencias antes de guardar o reactivar", async ({ page }) => {
  test.skip(!process.env.PLATFORM, "Requiere la cuenta de plataforma");
  const key = "CENTRO" + Date.now();
  const code = page.getByLabel("Código", { exact: true });
  const name = page.getByLabel("Nombre", { exact: true });
  const btn = (label: string) => page.getByRole("button", { name: label, exact: true });
  const first = page.getByRole("article", { name: "Centro de formación " + key, exact: true });
  const other = page.getByRole("article").filter({ hasText: "OTRA" + key });
  const save = btn("Guardar cambios");
  async function fill(identifier: string, label: string) {
    await btn("Nueva institución").click();
    await code.fill(identifier);
    await name.fill(label);
    await page.getByLabel("Dominio").fill(identifier.toLowerCase() + ".example.invalid");
    await page.getByLabel("Ejercicio fiscal").fill("2026");
  }

  await page.goto("/plataforma#instituciones");
  await access(page, "plataforma", "PLATFORM");
  await fill(key, "Centro de formación " + key);
  await save.click();
  await expect(first).toContainText("Activa");
  await fill("OTRA" + key, "  " + key.toLowerCase() + "  ");
  await expect(name).toHaveAccessibleDescription("El nombre coincide con el código permanente de otra institución.");
  await expect(save).toBeDisabled();
  await name.fill("Norte" + key);
  await save.click();
  await expect(other).toContainText("Activa");
  await fill("NORTE" + key, "Región");
  await expect(code).toHaveAccessibleDescription("El código coincide con otro acceso institucional.");
  await expect(save).toBeDisabled();
  await btn("Cancelar").click();
  await first.getByRole("button", { name: "Desactivar" }).click();
  await btn("Confirmar desactivación").click();
  await expect(first).toContainText("Inactiva");
  await other.getByRole("button", { name: "Editar", exact: true }).click();
  await name.fill(key.toLowerCase());
  await save.click();
  await expect(other.getByRole("heading")).toHaveText(key.toLowerCase());
  await first.getByRole("button", { name: "Activar", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("otro acceso institucional");
  await expect(btn("Confirmar activación")).toBeDisabled();
  await btn("Cancelar").click();
  await other.getByRole("button", { name: "Desactivar" }).click();
  await btn("Confirmar desactivación").click();
  await expect(other).toContainText("Inactiva");
  await first.getByRole("button", { name: "Activar", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Activa primero");
  await expect(btn("Confirmar activación")).toBeDisabled();
  await btn("Cancelar").click();
  await other.getByRole("button", { name: "Activar", exact: true }).click();
  await btn("Confirmar activación").click();
  await other.getByRole("button", { name: "Editar", exact: true }).click();
  await name.fill("Norte" + key);
  await save.click();
  await first.getByRole("button", { name: "Activar", exact: true }).click();
  await btn("Confirmar activación").click();
  await expect(first).toContainText("Activa");
  await other.getByRole("button", { name: "Desactivar" }).click();
  await btn("Confirmar desactivación").click();
  await expect(other).toContainText("Inactiva");
  await fill("NORTE" + key, "Región");
  await expect(code).toHaveAccessibleDescription(/reservado por una institución inactiva/);
  await expect(save).toBeDisabled();
  await btn("Cancelar").click();
  await other.getByRole("button", { name: "Activar", exact: true }).click();
  await btn("Confirmar activación").click();
  await other.getByRole("button", { name: "Editar", exact: true }).click();
  await name.fill(key);
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(save).toBeDisabled();
});

test("ESC-006 · el administrador ve su institución y conserva el borrador ante un conflicto", async ({ page }) => {
  await page.goto("/#instituciones");
  await access(page, "admin-a", "ADMIN_A");
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("Institución A");
  await expect(page.getByRole("button", { name: "Nueva institución" })).toHaveCount(0);
  await page.getByRole("button", { name: "Desactivar" }).click();
  await expect(page.getByRole("dialog")).toContainText("También perderás el acceso");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Desactivar" })).toBeFocused();
  await page.getByRole("button", { name: "Editar" }).click();
  await page.getByLabel("Nombre").fill("Borrador");
  await page.route("**/api/v1/instituciones/101", route =>
    route.fulfill({ status: 409, json: { code: "REVISION_OBSOLETA" } }), { times: 1 });
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByRole("alert")).toContainText("Otra persona cambió");
  await expect(page.getByLabel("Nombre")).toHaveValue("Borrador");
  await page.getByRole("button", { name: "Descartar y actualizar" }).click();
  await expect(page.getByRole("article")).toContainText("Institución A");
  await page.route("**/api/v1/instituciones", route => route.fulfill({ status: 403 }), { times: 1 });
  await page.getByRole("button", { name: "Actualizar" }).click();
  await expect(page.locator("h1")).toHaveText("Acceso denegado");
  await expect(page.getByRole("article")).toHaveCount(0);
});

test("permiso de consulta, error de lectura y recuperación", async ({ page }) => {
  await page.route("**/api/v1/sesion", async route => {
    const response = await route.fetch();
    const session = await response.json();
    await route.fulfill({ response, json: { ...session, permisos: ["sesion.consultar", "instituciones.consultar"] } });
  });
  await page.route("**/api/v1/instituciones", route => route.abort(), { times: 1 });
  await page.goto("/#instituciones");
  await access(page, "admin-a", "ADMIN_A");
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Desactivar" })).toHaveCount(0);
  await page.getByRole("button", { name: "Ver datos" }).click();
  await expect(page.getByLabel("Nombre")).toHaveAttribute("readonly", "");
  await expect(page.getByRole("button", { name: "Guardar cambios" })).toHaveCount(0);
});

test("RF-001 · modificar el nombre conserva las cifras de los parámetros anidados", async ({ page }) => {
  test.skip(!process.env.PLATFORM, "Requiere el operador de BE-01-02");
  const code = "CIFRAS-" + Date.now();
  const input = '{"umbral":1e400,"tasas":[1e-400],"detalle":{"precio":99999999999999.99,"id":9007199254740993}}';
  const row = page.getByRole("article").filter({ hasText: code });
  const submit = page.getByRole("button", { name: "Guardar cambios" });
  await page.goto("/plataforma#instituciones");
  await access(page, "plataforma", "PLATFORM");
  await page.getByRole("button", { name: "Nueva institución" }).click();
  await page.getByLabel("Código").fill(code);
  await page.getByLabel("Nombre").fill("Prueba de precisión " + code);
  await page.getByLabel("Dominio").fill(code.toLowerCase() + ".example.invalid");
  await page.getByLabel("Ejercicio fiscal").fill("2026");
  await page.getByLabel("Parámetros").fill(input);
  const sent = page.waitForRequest(r => r.method() === "POST" && r.url().endsWith("/instituciones"));
  await submit.click();
  expect((await sent).postData()).toContain(input);
  await expect(row).toContainText("Prueba de precisión");
  await page.reload();
  await row.getByRole("button", { name: "Editar" }).click();
  const persisted = await page.getByLabel("Parámetros").inputValue();
  // jsonb normaliza el exponente en PostgreSQL.
  for (const literal of ["1" + "0".repeat(400), "0." + "0".repeat(399) + "1", "99999999999999.99", "9007199254740993"])
    expect(persisted).toContain(literal);
  await page.getByLabel("Nombre").fill("Cambio de nombre " + code);
  const update = page.waitForRequest(r => r.method() === "PUT" && r.url().includes("/instituciones/"));
  await submit.click();
  const body = (await update).postData();
  expect(body).toContain(persisted.replace(/\s/g, ""));
  await expect(row).toContainText("Cambio de nombre");
  await page.reload();
  await row.getByRole("button", { name: "Editar" }).click();
  await expect(page.getByLabel("Parámetros")).toHaveValue(persisted);
});

test("01 · primer administrador sin departamento, reanudación y cambio obligatorio", async ({ page, browser }, info) => {
  test.skip(process.env.PACC_USERS_DEMO !== "online", "Requiere el proveedor de identidad de ensayo");
  const key = "INICIAL" + Date.now();
  const email = key.toLowerCase() + "@example.invalid";
  const row = page.getByRole("article").filter({ hasText: key });
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/plataforma#instituciones");
  await access(page, "plataforma", "PLATFORM");
  await expect(page.getByRole("article", { name: "Institución A", exact: true })
    .getByText("Crear primer administrador")).toHaveCount(0);
  await btn("Nueva institución").click();
  await page.getByLabel("Código").fill(key);
  await page.getByLabel("Nombre").fill("Unidad " + key);
  await page.getByLabel("Dominio").fill(key.toLowerCase() + ".example.invalid");
  await page.getByLabel("Ejercicio fiscal").fill("2026");
  await btn("Guardar cambios").click();
  await expect(row.getByText("Crear primer administrador")).toBeFocused();
  await btn("Más tarde").click();
  await page.reload();
  await expect(row).toContainText("Sin administrador");
  await row.getByText("Crear primer administrador").click();
  await page.setViewportSize({ width: 320, height: 780 });
  await inspect(page, info, "primer-administrador-movil");
  await page.getByLabel("Nombre completo").fill("Administración");
  await page.getByLabel("Correo electrónico").fill(email);

  async function prepare(label: string) {
    await btn("Generar contraseña temporal").click();
    const value = page.locator(".temporary code");
    await expect(value).toHaveText("••••••••••••");
    await expect(btn(label)).toBeDisabled();
    await btn("Mostrar").click();
    const secret = await value.innerText();
    expect(secret.length).toBe(24);
    await btn("Ocultar").click();
    await page.getByLabel("He guardado la contraseña temporal").check();
    await btn(label).click();
    await expect(value).toHaveCount(0);
    await expect(row).toContainText("Pendiente de activación");
    expect(await page.evaluate(s => [document.body.innerText, JSON.stringify(sessionStorage),
      JSON.stringify(localStorage)].some(text => text.includes(s)), secret)).toBe(false);
    return secret;
  }

  const previous = await prepare("Crear administrador");
  await expect(page.getByText("Usuario creado. Pendiente de cambio de contraseña.")).toBeVisible();
  await page.reload();
  await expect(row.getByText("Crear primer administrador")).toHaveCount(0);
  await row.getByText("Restablecer contraseña temporal").click();
  await expect(page.getByLabel("Correo electrónico")).toHaveCount(0);
  const current = await prepare("Confirmar restablecimiento");
  const member = await browser.newPage();
  try {
    await member.emulateMedia({ colorScheme: "light" });
    await member.addInitScript(() => localStorage.setItem("pacc.tema", "system"));
    await member.goto("/institucion");
    await member.locator("#institution").fill(key);
    await expect(member.locator("#verified")).toBeVisible();
    await member.locator("#username").fill(email);
    await member.locator("#password").fill(previous);
    await member.locator("#kc-login").click();
    await expect(member.getByRole("alert")).toBeVisible();
    await member.locator("#institution").fill(key);
    await expect(member.locator("#verified")).toBeVisible();
    await member.locator("#username").fill(email);
    await member.locator("#password").fill(current);
    await member.locator("#kc-login").click();
    await expect(member.getByRole("heading", { name: "Crea tu contraseña" })).toBeVisible();
    await brand(member, true);
    await icons(member);
    await expect(member.locator("html")).toHaveAttribute("data-theme", "light");
    await member.emulateMedia({ colorScheme: "dark" });
    await expect(member.locator("html")).toHaveAttribute("data-theme", "dark");
    const password = crypto.randomUUID() + "Az9!";
    await member.locator("#password-new").fill(password);
    await member.locator("#password-confirm").fill(password);
    await member.getByRole("button", { name: "Guardar contraseña" }).click();
    await expect(member.locator("header")).toContainText(key, { timeout: 15000 });
    await page.reload();
    await expect(row.getByText("Activo", { exact: true })).toBeVisible();
    await expect(row.getByText("Restablecer contraseña temporal")).toHaveCount(0);
  } finally {
    await member.close();
  }
});
