import { expect, test, type Page, type TestInfo } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import { access, appearance } from "./support";

test.skip(!process.env.DOCUMENT_STEP, "Ejecutar tests/fixtures/documentos.py con un almacén temporal");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const item = (page: Page, name: string) => page.getByRole("article", { name, exact: true });
const first = "Acta 1.txt Versión 1";
const second = "Acta 2.pdf Versión 2";
const original = Buffer.from("Primera version\n");
const updated = Buffer.from("%PDF-1.7\n% Ensayo\n%%EOF\n");
const path = "**/api/v1/expedientes/*/cargas/*/contenido";

async function login(page: Page, read = false) {
  await page.goto("/#compras");
  await access(page, read ? "segundo-compras-a" : "compras-a", read ? "READER" : "WRITER", { open: "compras" });
  await button(page, "Ver expediente " + process.env.DOCUMENT_FOLDER).click();
  await button(page, "Ver documentos").click();
  await expect(page.getByRole("heading", { name: "Historial documental" })).toBeVisible();
}
async function choose(page: Page, name: string, buffer: Buffer) {
  await page.locator("input[type=file]").setInputFiles({ name, buffer, mimeType: "application/octet-stream" });
}
async function download(page: Page, name: string, bytes: Buffer) {
  const result = page.waitForEvent("download");
  await item(page, name).getByRole("button", { name: /Descargar versión/ }).click();
  const file = await result;
  expect(file.suggestedFilename()).toBe(name.replace(/ Versión \d+$/, ""));
  expect(await readFile(await file.path())).toEqual(bytes);
}
async function capture(page: Page, info: TestInfo, name: string) {
  await page.screenshot({ path: info.outputPath(name + ".png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(result.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
}

test("paso 1 · confirmar sin repetir el PUT y recuperar dos versiones", async ({ page }, info) => {
  await login(page);
  const transfers: string[] = [];
  await page.route(path, async route => {
    transfers.push(route.request().url());
    expect(route.request().postDataBuffer()).toEqual(transfers.length <= 2 ? original : updated);
    if (transfers.length === 1) return route.abort();
    if (transfers.length === 2) {
      expect((await route.fetch()).status()).toBe(200);
      return route.abort();
    }
    return route.continue();
  });
  const pending = item(page, "Recibo.txt Sin confirmar");
  await expect(pending).toContainText("Falta confirmar");
  await expect(pending.getByRole("button", { name: /Descargar/ })).toHaveCount(0);
  await button(page, "Confirmar versión").click();
  await button(page, "Confirmar versión").click();
  await expect(item(page, "Recibo.txt Versión 1").locator('[data-tone="positive"]')).toHaveText("Disponible");
  expect(transfers).toHaveLength(0);

  await button(page, "Adjuntar documento").click();
  await choose(page, "Nota.txt", Buffer.from("a"));
  await expect(page.locator(".file-input bdi")).toHaveText("Nota.txt (1 byte)");
  await choose(page, "Acta 1.pdf", original);
  await button(page, "Subir archivo").click();
  await expect(page.getByRole("alert")).toContainText("PDF");
  await choose(page, "Acta 1.txt", original);
  await page.getByLabel("Vigente desde").fill("2001-01-01");
  await page.getByLabel("Vigente hasta").fill("2000-12-31");
  await button(page, "Guardar para después").click();
  const copy = await page.evaluate(() => sessionStorage.getItem("pacc.formularios.v1"));
  expect(copy).toContain("2000-12-31");
  expect(copy).not.toContain("Acta 1.txt");
  await button(page, "Adjuntar documento").click();
  await expect(page.getByLabel("Vigente desde")).toHaveValue("2001-01-01");
  await expect(page.getByLabel("Vigente hasta")).toHaveValue("2000-12-31");
  await expect(page.locator('input[type="file"]')).toHaveValue("");
  await choose(page, "Acta 1.txt", original);
  await button(page, "Subir archivo").click();
  await expect(page.getByRole("alert")).toContainText("vigencia");
  await page.getByLabel("Vigente hasta").fill("2001-12-31");
  await page.route("**/api/v1/expedientes/*/cargas/*", route => route.abort(), { times: 1 });
  await button(page, "Subir archivo").click();
  await expect(page.getByRole("alert")).toContainText("No se pudo verificar el resultado");
  expect(await page.evaluate(() => sessionStorage.getItem("pacc.formularios.v1") ?? "")).not.toContain("2000-12-31");
  await button(page, "Consultar intento").click();
  await expect(page.getByRole("alert")).toContainText("Carga pendiente");
  await expect(page.getByText(/Se conserva /)).toContainText("Acta 1.txt");
  await expect(page.locator("input[type=file]")).toHaveCount(0);
  page.once("dialog", async dialog => { expect(dialog.message()).toContain("referencia"); await dialog.dismiss(); });
  await page.getByRole("link", { name: "Mi acceso" }).click();
  await expect(page).toHaveURL(/#compras$/);
  await capture(page, info, "pendiente");
  await button(page, "Reintentar transferencia").click();
  await expect(item(page, first)).toContainText("Vencida desde 2001-01-01");
  expect(transfers).toEqual([transfers[0], transfers[0]]);
  await download(page, first, original);

  await item(page, first).getByRole("button", { name: "Nueva versión" }).click();
  await choose(page, "Acta 2.pdf", updated);
  await button(page, "Subir archivo").click();
  await expect(item(page, second)).toContainText("Vigente");
  await expect(item(page, first)).toContainText("Histórica");
  await expect(item(page, first).getByRole("button", { name: "Nueva versión" })).toHaveCount(0);
  expect(transfers).toHaveLength(3);
  await download(page, second, updated);
  await download(page, first, original);
  await capture(page, info, "historial");
  await button(page, "Volver a compras").click();
  await expect(button(page, "Ver documentos")).toBeVisible();
  await access(page, "segundo-compras-a", "READER", { change: true, open: "compras" });
  await button(page, "Ver expediente " + process.env.DOCUMENT_FOLDER).click();
  await button(page, "Ver documentos").click();
  await expect(page.getByText("Solo consulta de documentos.")).toBeVisible();
  await expect(button(page, "Adjuntar documento")).toHaveCount(0);
  await expect(button(page, "Nueva versión")).toHaveCount(0);
  await download(page, first, original);
  await access(page, "planificador-b", "USER_B", { change: true, open: "compras" });
  await expect(page.getByText("Aún no hay líneas publicadas.")).toBeVisible();
  await expect(button(page, "Expedientes (0)")).toBeVisible();
  await expect(page.getByText(/Acta 1|Acta 2|Recibo.txt/)).toHaveCount(0);
});

test("paso 2 · ausencia de la versión histórica y acceso denegado", async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await login(page, true);
  await appearance(page, "dark");
  await expect(item(page, first).locator('[data-tone="blocked"]')).toHaveText("Objeto ausente");
  await expect(item(page, first).getByRole("button")).toHaveCount(0);
  await download(page, second, updated);
  await capture(page, info, "ausente");
  await page.route("**/api/v1/expedientes/*/documentos/*/versiones/*/contenido", route =>
    route.fulfill({ status: 403, json: { code: "DENEGADO" } }));
  await button(page, "Descargar versión 2").click();
  await expect(page.getByRole("article")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Usar otra cuenta" })).toBeVisible();
});

test("paso 3 · caída del almacén, paginación y selección conservada", async ({ page }, info) => {
  await login(page);
  await button(page, "Siguiente").click();
  await expect(page.getByText("Página 2")).toBeVisible();
  await expect(item(page, "Recibo.txt Versión 1")).toContainText("Almacén no disponible");
  await expect(page.getByRole("button", { name: /Descargar/ })).toHaveCount(0);
  await button(page, "Anterior").click();
  await expect(page.getByText("Página 1")).toBeVisible();
  await button(page, "Adjuntar documento").click();
  await choose(page, "Sin recibo.txt", original);
  await button(page, "Subir archivo").click();
  await expect(page.getByRole("alert")).toContainText("Transferencia fallida", { timeout: 25_000 });
  await expect(page.getByText(/Se conserva /)).toContainText("Sin recibo.txt");
  await expect(button(page, "Reiniciar con otra referencia")).toBeEnabled();
  await capture(page, info, "fallida");
  page.once("dialog", dialog => dialog.accept());
  await button(page, "Volver al historial").click();
  const failed = item(page, "Sin recibo.txt Sin confirmar");
  await expect(failed).toContainText("Transferencia fallida");
  await expect(failed.getByRole("button", { name: /Descargar/ })).toHaveCount(0);
});
