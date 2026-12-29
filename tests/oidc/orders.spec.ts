import { expect, test, type Page, type TestInfo } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { access, appearance } from "./support";

test.skip(process.env.PACC_REPORTES_DEMO !== "1", "Ejecutar tests/fixtures/reportes.py");
const output = process.env.PACC_DOWNLOADS!;
const filters = {
  periodoId: process.env.PACC_ORDER_PERIOD!, moneda: "DOP", trimestre: "1", departamentoId: "11",
  proyectoId: process.env.PACC_ORDER_PROJECT!, partidaId: process.env.PACC_ORDER_ACCOUNT!, proveedor: '="Oficina, Norte"',
};
const orders = "**/api/v1/reportes/compras?*";
const files = "**/api/v1/reportes/compras/exportar?*";
const action = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const field = (p: Page, name: string) => p.getByRole("combobox", { name, exact: true });
const totals = (p: Page) => p.locator("dl dd");
const result = (p: Page) => p.getByRole("heading", { name: "Resultados de compras" });
const download = (p: Page, name: string) => action(p, "Descargar " + name);
const selected = ["4.00 DOP", "4.00 DOP", "4.00 DOP", "2.00 DOP", "1.00 DOP"];

async function enter(page: Page, user = "otro-director-a") {
  await page.goto("/#reportes");
  await access(page, user, user, { open: "reportes" });
  await expect(result(page)).toBeVisible();
}

async function inspect(page: Page, info: TestInfo, name: string) {
  await page.screenshot({ path: info.outputPath(name + ".png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(audit.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
}

test.describe("FE-07-02 · ESC-044", () => {
  test("cinco filtros, recarga de página dos, teclado, descargas y resumen vacío", async ({ page }, info) => {
    await enter(page);
    await expect(totals(page)).toHaveText(["27.54 DOP", "4.00 DOP", "12.51 DOP", "11.00 DOP", "6.00 DOP"]);
    const corte = await page.locator("time").innerText();
    const params = { ...filters, corte };
    await field(page, "Departamento").selectOption("11");
    await field(page, "Trimestre").selectOption("1");
    await field(page, "Proyecto").selectOption(filters.proyectoId);
    await field(page, "Proveedor").selectOption(filters.proveedor);
    await field(page, "Partida").selectOption(filters.partidaId);
    await action(page, "Guardar filtros del reporte de compras para después").click();
    await page.route(orders, route => route.abort(), { times: 1 });
    await page.reload();
    await action(page, "Reintentar consulta").click();
    await expect(field(page, "Partida")).toHaveValue(filters.partidaId);
    await expect(field(page, "Proveedor")).toHaveValue(filters.proveedor);
    await expect(field(page, "Proyecto")).toHaveValue(filters.proyectoId);
    await expect(field(page, "Departamento")).toHaveValue(filters.departamentoId);
    await expect(field(page, "Trimestre")).toHaveValue("1");
    await expect(page.getByLabel("Corte con zona horaria (opcional)")).toHaveValue(corte);
    await expect(download(page, "CSV")).toHaveCount(0);
    await field(page, "Partida").focus();
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Corte con zona horaria (opcional)")).toBeFocused();
    const status = page.locator(".report-panel > [role=status]");
    await expect(status).toHaveAttribute("aria-atomic", "true");
    await expect(status).toContainText("Filtros modificados");
    const liveRegion = await status.elementHandle();
    let release!: () => void;
    const ready = new Promise<void>(resolve => { release = resolve; });
    await page.route(orders, async route => {
      await ready;
      await route.continue();
    }, { times: 1 });
    const consulta = page.waitForRequest(orders);
    try {
      await page.keyboard.press("Enter");
      expect(Object.fromEntries(new URL((await consulta).url()).searchParams)).toEqual({ ...params, pagina: "1", limite: "5" });
      await expect(status).toHaveText("Consultando documentos y totales…");
      expect(await liveRegion?.evaluate(node => node.isConnected)).toBe(true);
      await expect(action(page, "Consultar compras")).toBeDisabled();
      await expect(download(page, "CSV")).toHaveCount(0);
    } finally {
      release();
    }
    await expect(result(page)).toBeFocused();
    await expect(page.locator(".order-rows li")).toHaveCount(5);
    await expect(totals(page)).toHaveText(selected);
    await action(page, "Siguiente").click();
    await expect(page.getByText("2 de 2")).toBeVisible();
    const reload = page.waitForRequest(orders);
    await page.reload();
    expect(Object.fromEntries(new URL((await reload).url()).searchParams)).toEqual({ ...params, pagina: "2", limite: "5" });
    await expect(page.locator(".order-rows li")).toHaveCount(1);
    await expect(page.locator(".order-rows")).toContainText("Pago P-1");
    await expect(field(page, "Proveedor")).toHaveValue(filters.proveedor);
    await expect(page.locator("time")).toHaveText(corte);
    await inspect(page, info, "segunda-pagina");

    const downloadStatus = page.getByRole("region", { name: "Descargas" }).getByRole("status");
    await expect(downloadStatus).toHaveAttribute("aria-atomic", "true");
    const downloadRegion = await downloadStatus.elementHandle();
    const downloadAlert = page.getByRole("region", { name: "Descargas" }).getByRole("alert");
    await expect(downloadAlert).toHaveAttribute("aria-live", "assertive");
    await expect(downloadAlert).toHaveAttribute("aria-atomic", "true");
    await expect(downloadAlert).toBeEmpty();
    const alertRegion = await downloadAlert.elementHandle();
    await page.route(files, route => route.abort(), { times: 2 });
    await download(page, "Excel").focus();
    await page.keyboard.press("Enter");
    await expect(downloadAlert).toContainText("No se pudo descargar Excel. Revisa la conexión");
    await expect(download(page, "Excel")).toBeFocused();
    const retry = action(page, "Reintentar descarga original");
    await retry.focus();
    await page.keyboard.press("Enter");
    await expect(downloadAlert).toContainText("No se pudo descargar Excel. Reintento 1.");
    await expect(retry).toBeFocused();
    await expect(page.locator('main [role="alert"]:not(.order-export > .order-status:empty)')).toHaveCount(1);
    await expect(downloadAlert).toContainText(filters.proveedor);
    expect(await alertRegion?.evaluate(node => node.isConnected)).toBe(true);
    await inspect(page, info, "reintento-descarga");
    for (const [label, formato] of [["Excel", "xlsx"], ["PDF", "pdf"], ["DIGECOG de ensayo", "digecog"], ["CSV", "csv"]]) {
      let resume!: () => void;
      const hold = new Promise<void>(resolve => { resume = resolve; });
      if (formato === "csv") await page.route(files, async route => {
        const response = await route.fetch();
        await hold;
        await route.fulfill({ response });
      }, { times: 1 });
      const request = page.waitForRequest(files);
      const receive = page.waitForEvent("download");
      if (formato === "xlsx") await expect(retry).toBeFocused();
      else await download(page, label).focus();
      await page.keyboard.press("Enter");
      expect(Object.fromEntries(new URL((await request).url()).searchParams)).toEqual({ ...params, formato,
        ...(formato === "digecog" ? { versionPlantilla: "DIGECOG-DEMO-1" } : {}) });
      if (formato === "csv") {
        await expect(downloadStatus).toContainText("Preparando CSV. Selección original");
        await expect(download(page, "CSV")).toBeDisabled();
        await expect(download(page, "CSV")).toBeFocused();
        await expect(downloadAlert).toBeEmpty();
        expect(await downloadRegion?.evaluate(node => node.isConnected)).toBe(true);
        await field(page, "Periodo y moneda").selectOption(process.env.PACC_ORDER_USD!);
        await action(page, "Consultar compras").click();
        await expect(totals(page)).toHaveText(Array(5).fill("0.00 USD"));
        resume();
      }
      const attachment = await receive;
      expect(attachment.suggestedFilename()).toContain("-DOP-");
      await attachment.saveAs(join(output, "compras." + formato));
      await expect(downloadStatus).toContainText("Descarga iniciada de " + attachment.suggestedFilename() + ".");
      await expect(downloadStatus).toContainText(formato === "xlsx"
        ? "Reintento 2. Selección original" : attachment.suggestedFilename() + ". Selección original");
      await expect(downloadAlert).toBeEmpty();
      expect(await alertRegion?.evaluate(node => node.isConnected)).toBe(true);
      if (formato === "xlsx") await expect(download(page, "Excel")).toBeFocused();
      if (formato === "csv") await expect(result(page)).toBeFocused();
      if (formato !== "csv") await expect(totals(page)).toHaveText(selected);
    }
    await expect(page.getByText(/Selección original/)).toContainText(filters.proveedor);
    await expect(page.getByText(/Sin movimientos para esta selección/)).toBeVisible();
    const vacio = await page.locator("time").innerText();
    const empty = page.waitForEvent("download");
    await download(page, "CSV").click();
    await (await empty).saveAs(join(output, "vacio.csv"));
    await writeFile(join(output, "seleccion.json"), JSON.stringify({ corte, vacio }));
  });

  test("el reintento conserva el corte y el foco al modificar el periodo sin consultar", async ({ page }) => {
    await enter(page);
    const region = page.getByRole("region", { name: "Descargas" });
    const cutoff = await page.locator("time").innerText();
    await page.route(files, route => route.abort(), { times: 1 });
    await download(page, "Excel").press("Enter");
    await expect(region.getByRole("alert")).toContainText("No se pudo descargar Excel");
    await field(page, "Periodo y moneda").selectOption(process.env.PACC_ORDER_USD!);
    await expect(download(page, "Excel")).toHaveCount(0);

    const pending = page.waitForRequest(files);
    const receive = page.waitForEvent("download");
    await action(page, "Reintentar descarga original").focus();
    await page.keyboard.press("Enter");
    const params = new URL((await pending).url()).searchParams;
    expect(params.get("corte")).toBe(cutoff);
    expect(params.get("moneda")).toBe("DOP");
    expect((await receive).suggestedFilename()).toContain("-DOP-");
    await expect(region.getByRole("status")).toContainText("Reintento 1. Selección original");
    await expect(region.getByRole("alert")).toBeEmpty();
    await expect(region).toBeFocused();
    await expect(field(page, "Periodo y moneda")).toHaveValue(process.env.PACC_ORDER_USD!);
  });

  test("un corte anterior a la primera orden conserva el proveedor al recargar y exportar", async ({ page }) => {
    await enter(page);
    const supplier = field(page, "Proveedor");
    await supplier.selectOption(filters.proveedor);
    await page.getByLabel("Corte con zona horaria (opcional)").fill("2000-01-01T00:00:00Z");
    await action(page, "Consultar compras").click();
    await expect(page.getByText(/Sin movimientos para esta selección/)).toBeVisible();
    await expect(supplier).toHaveValue(filters.proveedor);
    const corte = await page.locator("time").innerText();
    expect(Date.parse(corte)).toBe(Date.UTC(2000, 0, 1));
    await page.reload();
    await expect(totals(page)).toHaveText(Array(5).fill("0.00 DOP"));
    await expect(supplier).toHaveValue(filters.proveedor);
    await expect(supplier.locator("option:checked")).toHaveText(filters.proveedor + " (sin órdenes al corte)");
    const request = page.waitForRequest(files);
    const receive = page.waitForEvent("download");
    await download(page, "CSV").click();
    expect(Object.fromEntries(new URL((await request).url()).searchParams)).toEqual({
      periodoId: filters.periodoId, proveedor: filters.proveedor, moneda: "DOP", formato: "csv", corte,
    });
    await (await receive).saveAs(join(output, "anterior.csv"));
    await action(page, "Quitar corte").click();
    await action(page, "Consultar compras").click();
    await expect(supplier).toHaveValue(filters.proveedor);
    await expect(supplier.locator("option:checked")).toHaveText(filters.proveedor);
    await expect(totals(page)).toHaveText(["4.00 DOP", "4.00 DOP", "4.00 DOP", "4.00 DOP", "3.00 DOP"]);
  });

  test("error al consultar, recuperación, consultor móvil y cambio de institución", async ({ page }, info) => {
    await enter(page, "consultor-reportes");
    await expect(field(page, "Departamento")).toBeDisabled();
    await expect(field(page, "Departamento")).toHaveValue("11");
    await expect(field(page, "Proveedor").locator("option")).toHaveCount(3);
    await expect(totals(page)).toHaveText(["7.51 DOP", "4.00 DOP", "7.50 DOP", "7.00 DOP", "5.00 DOP"]);
    const stamp = await page.locator("time").innerText();
    await page.route(orders, route => route.abort(), { times: 1 });
    await action(page, "Siguiente").click();
    await expect(page.getByRole("alert")).toBeFocused();
    await expect(result(page)).toHaveCount(0);
    await action(page, "Reintentar consulta").click();
    await expect(page.getByText("2 de 3")).toBeVisible();
    await expect(page.locator("time")).toHaveText(stamp);
    await page.setViewportSize({ width: 320, height: 740 });
    await appearance(page, "dark");
    await page.locator(".order-rows summary").first().focus();
    await page.keyboard.press("Enter");
    await inspect(page, info, "consultor-movil");
    await access(page, "autoridad-b", "autoridad-b", { change: true, open: "reportes" });
    await expect(field(page, "Proveedor").locator("option")).toHaveText(["Todos los proveedores", "Solo B"]);
    await expect(totals(page)).toHaveText(["2.50 DOP", "0.00 DOP", "2.50 DOP", "2.50 DOP", "2.50 DOP"]);
    await access(page, "admin-a", "ADMIN_A", { change: true, open: "reportes" });
    await expect(page.locator("h1")).toHaveText("Acceso denegado");
    await expect(page.getByRole("link", { name: "Reporte de compras" })).toHaveCount(0);
    expect(await page.evaluate(() => sessionStorage.getItem("pacc.reportes.seleccion"))).toBeNull();
  });

  test("revocación durante una descarga descarta el adjunto ya generado", async ({ page, browser, baseURL }) => {
    await enter(page, "auditor-reportes");
    const admin = await browser.newPage({ baseURL });
    const downloads: string[] = [];
    page.on("download", d => downloads.push(d.suggestedFilename()));
    try {
      await admin.goto("/#usuarios");
      await access(admin, "admin-a", "ADMIN_A", { open: "usuarios" });
      await admin.getByRole("article", { name: "Z auditor-reportes" }).getByRole("button").click();
      await action(admin, "Asignar rol y permisos").click();
      await admin.getByRole("checkbox", { name: "Consultar reportes" }).uncheck();
      await page.route(files, async route => {
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        const saved = admin.waitForResponse(r => r.request().method() === "PUT" && r.url().endsWith("/permisos"));
        await action(admin, "Guardar permisos").click();
        expect((await saved).status()).toBe(200);
        await route.fulfill({ response });
      });
      await download(page, "PDF").click();
      await expect(page.locator("h1")).toHaveText("Acceso denegado");
      await expect(result(page)).toHaveCount(0);
      expect(downloads).toEqual([]);
      expect(await page.evaluate(() => sessionStorage.getItem("pacc.reportes.seleccion"))).toBeNull();
    } finally { await admin.close(); }
  });

  test("orden con proveedor y partida del ejercicio, recuperación por referencia", async ({ page }) => {
    await page.goto("/#compras");
    await access(page, "compras-a", "BUYER", { open: "compras" });
    await page.getByRole("button", { name: /^Expedientes \(/ }).click();
    await action(page, "Ver expediente " + process.env.PACC_ORDER_FILE).click();
    await action(page, "Ver ejecución").click();
    await action(page, "Registrar orden").click();
    await page.getByLabel("Número del documento").fill("OC-5");
    await page.getByLabel("Fecha del documento").fill(process.env.PACC_ORDER_YEAR + "-03-04");
    await page.getByLabel("Importe en DOP").fill("0.25");
    await page.getByLabel("Cantidad en RES").fill("0.1");
    const supplier = page.getByLabel("Proveedor (opcional)");
    await supplier.fill(" Norte");
    await action(page, "Confirmar registro").click();
    await expect(supplier).toBeFocused();
    await supplier.fill("Norte & Este");
    await field(page, "Partida (opcional)").selectOption(filters.partidaId);
    await page.route("**/api/v1/compras/solicitudes/*/ejecucion", async route => {
      if (route.request().method() !== "POST") return route.continue();
      const saved = await route.fetch();
      expect(saved.status()).toBe(200);
      return route.abort();
    });
    await action(page, "Confirmar registro").click();
    await expect(page.getByRole("listitem", { name: "Orden OC-5" })).toContainText("Proveedor Norte & Este Partida PT-11");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});
