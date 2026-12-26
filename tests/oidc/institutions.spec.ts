import { expect, test, type Page, type TestInfo } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { access, answerExit } from "./support";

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
  const name = "Unidad de Compras de Ensayo";
  const row = page.getByRole("article").filter({ hasText: key });
  const save = page.getByRole("button", { name: "Guardar cambios" });
  await page.goto("/#instituciones");
  await access(page, "plataforma", "PLATFORM");
  await page.getByRole("button", { name: "Nueva institución" }).click();
  await page.getByLabel("Código").fill(key);
  await page.getByLabel("Nombre").fill(name);
  await answerExit(page, () => page.getByRole("button", { name: "Cancelar" }).click());
  await expect(page.getByLabel("Nombre")).toHaveValue(name);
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
  await expect(row).toContainText("2027 · USD");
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
  await expect(row).toContainText("2027 · USD");
  await expect(row.locator("img")).toHaveCount(0);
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
  await page.goto("/#instituciones");
  await access(page, "plataforma", "PLATFORM");
  await page.getByRole("button", { name: "Nueva institución" }).click();
  await page.getByLabel("Código").fill(code);
  await page.getByLabel("Nombre").fill("Prueba de precisión");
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
  await page.getByLabel("Nombre").fill("Cambio de nombre");
  const update = page.waitForRequest(r => r.method() === "PUT" && r.url().includes("/instituciones/"));
  await submit.click();
  const body = (await update).postData();
  expect(body).toContain(persisted.replace(/\s/g, ""));
  await expect(row).toContainText("Cambio de nombre");
  await page.reload();
  await row.getByRole("button", { name: "Editar" }).click();
  await expect(page.getByLabel("Parámetros")).toHaveValue(persisted);
});
