import { expect, test, type Page, type TestInfo } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { access, appearance } from "./support";

test.skip(process.env.PACC_COMPRAS_DEMO !== "1", "Utilizar tests/fixtures/compras.py");

const open = "**/api/v1/compras/procesos";
const submit = open + "/*/solicitud";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const line = (page: Page, group = process.env.PACC_FREE) => page.getByRole("article", {
  name: "Versión " + process.env.PACC_VERSION + " Grupo " + group, exact: true,
});
const file = (page: Page) => page.getByRole("region", { name: /^Expediente / });

async function login(page: Page, name: string, secret: string) {
  await page.goto("/#compras");
  await access(page, name, secret, { open: "compras" });
  await expect(page.getByRole("heading", { name: "Plan publicado" })).toBeVisible();
}
async function choose(page: Page, method: string) {
  await line(page).getByRole("button", { name: "Crear expediente", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Crear expediente", exact: true });
  await expect(dialog).toContainText(/Departamento A\d, \d\d\/\d\d\/\d{4}/);
  await expect(dialog).toContainText("todos los orígenes de esta línea");
  await expect(dialog).toContainText("La solicitud se genera por separado");
  const selector = dialog.getByRole("combobox", { name: "Modalidad de contratación" });
  await button(page, "Confirmar creación").click();
  await expect(selector).toBeFocused();
  await expect(selector).toHaveAccessibleDescription("Selecciona una modalidad vigente.");
  await expect(selector.locator("option")).toHaveText([
    "Selecciona una modalidad",
    "CD - Contratación Directa",
    "CM - Compra Menor",
    "CP - Comparación de Precios",
    "EX - Procesos por Excepción",
    "LPI - Licitación Pública Internacional",
    "LPN - Licitación Pública Nacional",
    "SO - Sorteo de Obras",
  ]);
  await selector.selectOption(method);
}
async function check(page: Page, info: TestInfo, name: string) {
  await page.screenshot({ path: info.outputPath(name + ".png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const report = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(report.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
}

test.describe("FE-06-01 · CU-050", () => {
  test.describe.configure({ mode: "serial" });

  test("UX-20 · cancelar la creación y ver un expediente no escribe datos", async ({ page }) => {
    await login(page, "compras-a", "BUYER");
    await expect(line(page).getByRole("button", { name: "Crear expediente", exact: true })).toBeEnabled();
    const writes: string[] = [];
    page.on("request", request => {
      if (!["GET", "OPTIONS", "HEAD"].includes(request.method()) &&
        /\/api\/v1\/(compras|expedientes)\//.test(request.url())) writes.push(request.url());
    });
    const search = page.getByRole("searchbox");
    const free = line(page);
    await expect(free.locator("strong").first()).toContainText(/D\d - Departamento A\d/);
    await search.fill("Departamento no registrado");
    await expect(page.getByText("Sin coincidencias.")).toBeVisible();
    const viewport = page.viewportSize()!;
    await page.setViewportSize({ width: 320, height: 720 });
    await page.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === "pacc.formularios.v1" && this === sessionStorage) {
          Storage.prototype.setItem = write;
          throw new DOMException("Sin espacio", "QuotaExceededError");
        }
        write.call(this, key, value);
      };
    });
    const save = button(page, "Guardar búsqueda de líneas publicadas para después");
    const width = await search.evaluate(input => input.clientWidth);
    await save.press("Enter");
    await expect(page.getByRole("alert")).toContainText("No se pudo actualizar la copia");
    expect(await search.evaluate(input => input.clientWidth)).toBe(width);
    await save.press("Enter");
    await button(page, "Eliminar la copia de búsqueda de líneas publicadas").press("Enter");
    await page.setViewportSize(viewport);
    await search.fill("  departamento    A ");
    await expect(free).toBeVisible();
    await free.locator(".support-refs summary").press("Enter");
    await expect(free.getByRole("button", { name: "Copiar Grupo" })).toBeVisible();
    await expect(free.locator(".reference bdi").last()).toHaveText(process.env.PACC_FREE!);
    await search.fill(process.env.PACC_FREE!);
    await expect(free).toBeVisible();
    await search.clear();
    await choose(page, "CM");
    await button(page, "Guardar para después").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await free.getByRole("button", { name: "Crear expediente", exact: true }).click();
    await expect(page.getByLabel("Modalidad de contratación")).toHaveValue("CM");
    await button(page, "Cancelar").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.route("**/api/v1/compras/modalidades", async route => {
      const response = await route.fetch();
      const methods = (await response.json()) as { codigo: string }[];
      await route.fulfill({ response, json: methods.filter(method => method.codigo !== "CM") });
    }, { times: 1 });
    await button(page, "Actualizar compras").click();
    await free.getByRole("button", { name: "Crear expediente", exact: true }).click();
    const savedMethod = page.getByLabel("Modalidad de contratación");
    await expect(savedMethod.locator("option:checked")).toHaveText("CM - No disponible");
    await expect(savedMethod.locator("option:checked")).toBeDisabled();
    await button(page, "Confirmar creación").click();
    await expect(savedMethod).toHaveAccessibleDescription("Selecciona una modalidad vigente.");
    await button(page, "Cancelar").click();
    await expect(line(page)).toContainText("Disponible");
    await expect(line(page).getByRole("button", { name: "Crear expediente", exact: true })).toBeEnabled();
    await button(page, "Expedientes (1)").click();
    await button(page, "Ver expediente " + process.env.PACC_FILE).click();
    await expect(file(page)).toContainText("Pendiente de solicitud");
    await expect(file(page)).toContainText("15.02 DOP");
    await expect(button(page, "Generar solicitud")).toBeEnabled();
    expect(writes).toEqual([]);
  });

  test("ESC-031 · dos compradores conservan un único expediente con LPI", async ({ page, browser, baseURL }, info) => {
    const context = await browser.newContext({ baseURL });
    const other = await context.newPage();
    try {
      await login(page, "compras-a", "BUYER");
      await login(other, "segundo-compras-a", "SECOND");
      await expect(line(page)).toContainText("12.52 DOP");
      await expect(line(page)).toContainText("3 orígenes");
      await check(page, info, "lineas");
      await choose(other, "CP");
      await choose(page, "LPI");
      const bodies: string[] = [];
      await page.route(open, async route => {
        if (route.request().method() !== "POST") return route.continue();
        bodies.push(route.request().postData()!);
        if (bodies.length === 1) return route.abort();
        expect((await route.fetch()).status()).toBe(200);
        await route.abort();
      });
      await button(page, "Confirmar creación").click();
      await expect(page.getByRole("alert")).toContainText("Aún no consta");
      await expect(page.getByRole("heading", { name: "Creación de expediente por verificar" })).toBeVisible();
      await expect(button(page, "Actualizar compras")).toBeDisabled();
      page.once("dialog", async dialog => { expect(dialog.message()).toContain("sin verificar"); await dialog.dismiss(); });
      await page.getByRole("link", { name: "Mi acceso" }).click();
      await expect(page).toHaveURL(/#compras$/);
      const lookup = page.waitForResponse(r => r.url().endsWith("/operaciones/" + JSON.parse(bodies[0]).referenciaOperacion));
      await button(page, "Reintentar la misma operación").click();
      expect((await lookup).status()).toBe(200);
      await expect(file(page)).toContainText("Pendiente de solicitud");
      expect(bodies).toEqual([bodies[0], bodies[0]]);
      await expect(line(page)).toContainText("Proceso activo");
      const conflict = other.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/procesos"));
      await button(other, "Confirmar creación").click();
      expect((await conflict).status()).toBe(409);
      await expect(other.getByRole("alert")).toContainText("Otro proceso");
      await expect(file(other)).toContainText("Modalidad LPI - Licitación Pública Internacional");
      await expect(file(other)).toContainText(JSON.parse(bodies[0]).referenciaOperacion);
      await check(other, info, "conflicto");

      await button(page, "Generar solicitud").click();
      await button(other, "Generar solicitud").click();
      let posts = 0;
      await page.route(submit, async route => {
        posts++;
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        await route.abort();
      });
      await button(page, "Confirmar solicitud").click();
      await expect(file(page)).toContainText("Solicitud generada");
      expect(posts).toBe(1);
      const collision = other.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/solicitud"));
      await button(other, "Confirmar solicitud").click();
      expect((await collision).status()).toBe(409);
      await expect(other.getByRole("alert")).toContainText("ya tiene una solicitud");
      const number = await file(page).getByRole("button", { name: /^Consultar SC-/ }).innerText();
      await expect(button(other, number)).toBeVisible();
      await expect(button(other, "Generar solicitud")).toHaveCount(0);
      await page.reload();
      await line(page).getByRole("button", { name: /^Ver expediente/ }).click();
      await expect(file(page)).toContainText("Modalidad LPI - Licitación Pública Internacional");
      await button(page, number).click();
      await expect(page.getByRole("status")).toContainText("verificada en el expediente");
      await expect(file(page)).toContainText("12.52 DOP");
    } finally { await context.close(); }
  });

  test("ESC-033 · continuar el expediente original tras interrupción y nueva publicación", async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 760 });
    await login(page, "compras-a", "BUYER");
    await appearance(page, "dark");
    const blocked = line(page, process.env.PACC_BLOCKED);
    await expect(blocked).toContainText("30.04 DOP");
    await expect(blocked).toContainText("Origen compartido con la versión " + process.env.PACC_PREVIOUS);
    await expect(blocked.getByRole("button", { name: "Crear expediente", exact: true })).toHaveCount(0);
    await button(page, "Expedientes (2)").click();
    await page.getByRole("searchbox").fill("pendiente");
    await button(page, "Ver expediente " + process.env.PACC_FILE).click();
    await expect(file(page)).toContainText("15.02 DOP");
    await expect(file(page)).toContainText("Versión de origen " + process.env.PACC_PREVIOUS);
    const bodies: string[] = [];
    await page.route(submit, async route => {
      bodies.push(route.request().postData()!);
      return bodies.length === 1 ? route.abort() : route.continue();
    });
    await button(page, "Generar solicitud").click();
    await button(page, "Confirmar solicitud").click();
    await expect(page.getByRole("alert")).toContainText("Aún no consta");
    await expect(button(page, "Generar solicitud")).toBeDisabled();
    await button(page, "Reintentar la misma operación").click();
    await expect(file(page)).toContainText("Solicitud generada");
    expect(bodies).toEqual([bodies[0], bodies[0]]);
    await expect(file(page)).toContainText(JSON.parse(bodies[0]).referenciaOperacion);
    await check(page, info, "solicitud");
  });

  test("acceso de consulta, otra institución y administrador sin acceso a Compras", async ({ page }) => {
    await login(page, "presupuesto-a", "READER");
    await expect(page.getByText(/Solo consulta de líneas/)).toBeVisible();
    await expect(button(page, "Crear expediente")).toHaveCount(0);
    await line(page).getByRole("button", { name: /^Ver expediente/ }).click();
    await expect(file(page)).toContainText("Solicitud generada");
    await expect(button(page, "Generar solicitud")).toHaveCount(0);
    await access(page, "planificador-b", "USER_B", { change: true, open: "compras" });
    await expect(page.getByText("Aún no hay líneas publicadas.")).toBeVisible();
    await expect(file(page)).toHaveCount(0);
    await button(page, "Expedientes (0)").click();
    await expect(page.getByText("Aún no hay expedientes.")).toBeVisible();
    await access(page, "admin-a", "ADMIN_A", { change: true, open: "compras" });
    await expect(page.getByRole("heading", { name: "Acceso denegado" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Solicitudes de compra" })).toHaveCount(0);
    await page.getByRole("link", { name: "Usuarios y roles" }).click();
    await page.getByRole("article", { name: "Z compras-a", exact: true }).getByRole("button").click();
    await button(page, "Asignar rol y permisos").click();
    await expect(page.getByRole("combobox", { name: "Rol", exact: true })).toHaveValue("compras");
    const read = page.getByRole("checkbox", { name: "Consultar compras" });
    const write = page.getByRole("checkbox", { name: "Iniciar compras" });
    await expect(write).toBeChecked();
    await read.uncheck();
    await expect(write).not.toBeChecked();
    await write.check();
    await expect(read).toBeChecked();
    await button(page, "Cancelar").click();
  });
});
