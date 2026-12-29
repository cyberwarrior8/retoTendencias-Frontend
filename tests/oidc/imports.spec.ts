import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { access, appearance } from "./support";

const endpoint = "**/api/v1/requerimientos/*/importaciones";
const heading = "version_plantilla,codigo_insumo,rubro,descripcion_tecnica,precio_unitario," +
  "cantidad_t1,cantidad_t2,cantidad_t3,cantidad_t4\n";
const paper = "PACC-REQ-V1,PAPEL,Oficina,Resma,10.01,0.5,1.5,0,0\n";
const csv = (text: string) => ({ name: "prueba.csv", mimeType: "text/csv", buffer: Buffer.from(text) });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const file = (page: Page) => page.locator('input[type="file"]');
const preview = (page: Page) => button(page, "Prevalidar archivo");

async function inspect(page: Page, info: TestInfo, name: string) {
  await page.screenshot({ path: info.outputPath(name + ".png"), fullPage: true });
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  const report = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(report.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
}

async function start(page: Page) {
  page.setDefaultTimeout(8000);
  await page.goto("/#requerimientos");
  await access(page, "planificador-a", "USER_A", { open: "requerimientos" });
  await button(page, "Nuevo requerimiento").click();
  await button(page, "Guardar borrador").click();
  await expect(page.getByRole("status")).toContainText("Revisión 1");
  await button(page, "Detalle trimestral").click();
  await button(page, "Importar líneas").click();
  await expect(file(page)).toHaveAccessibleDescription(/PACC-REQ-V1.*5 000 filas/);
  await expect(page.locator(".file-input bdi")).toHaveText(/PACC-REQ-V1/);
}

async function submit(page: Page) {
  await button(page, "Revisar reemplazo").click();
  await button(page, "Confirmar reemplazo").click();
}

test.describe("Importación de detalle en una base desechable", () => {
  test.skip(process.env.PACC_IMPORTACION_DEMO !== "1", "Preparar cabeceras.sql y lines.sql en una base nueva");

  test("ESC-009/010 · archivo vacío, codificación, cabecera, filas mixtas y errores de Excel", async ({ page }, info) => {
    await start(page);
    const error = page.getByRole("alert");
    await file(page).setInputFiles(csv(""));
    await expect(error).toContainText("vacío");
    await expect(preview(page)).toBeDisabled();
    for (const [data, code] of [
      [csv(heading.replaceAll(",", ";") + paper), "CABECERA_INVALIDA"],
      [{ ...csv(""), buffer: Buffer.from([0xff]) }, "ARCHIVO_INVALIDO"],
      [csv(heading + paper.replace("V1", "V0")), "PLANTILLA_VERSION_NO_SOPORTADA"],
    ] as const) {
      await file(page).setInputFiles(data);
      await preview(page).click();
      await expect(error).toContainText("Archivo rechazado");
      await expect(page.getByRole("article")).toContainText(code);
    }
    await page.setViewportSize({ width: 320, height: 760 });
    await appearance(page, "dark");
    await file(page).setInputFiles(csv(heading + paper + paper.replace("PAPEL", "DESCONOCIDO") + paper.replace("1.5", '"1,5"')));
    await preview(page).click();
    await expect(error).toContainText("Filas con errores");
    await expect(page.locator(".import-editor .inline-facts")).toHaveText("Filas validadas 1 Aplicadas 0 Errores 2");
    await page.getByText("Filas válidas sin aplicar").click();
    await expect(page.getByText("2", { exact: true })).toBeVisible();
    await expect(page.getByRole("article").first()).toContainText("Fila 3 codigo_insumo");
    await expect(page.getByRole("article").last()).toContainText("Fila 4 cantidad_t2");
    await expect(button(page, "Revisar reemplazo")).toHaveCount(0);
    await inspect(page, info, "mixta");
    await page.getByRole("combobox", { name: "Formato", exact: true }).selectOption("xlsx");
    await file(page).setInputFiles("tests/fixtures/errores.xlsx");
    await button(page, "Guardar para después").click();
    await button(page, "Importar líneas").click();
    await expect(page.getByRole("combobox", { name: "Formato", exact: true })).toHaveValue("xlsx");
    await expect(file(page)).toHaveValue("");
    await expect(preview(page)).toBeDisabled();
    await file(page).setInputFiles("tests/fixtures/errores.xlsx");
    await preview(page).click();
    await expect(page.getByRole("article")).toHaveCount(3);
    await expect(page.locator(".import-row code")).toHaveText(["#VALUE!", "#REF!", "=1+2"]);
    await expect(page.getByRole("article").last()).toContainText("FORMULA_NO_PERMITIDA");
    for (const [sample, field] of [["exponente", "precio_unitario"], ["cantidad", "cantidad_t1"]]) {
      await file(page).setInputFiles("tests/fixtures/" + sample + ".xlsx");
      await preview(page).click();
      await expect(page.getByRole("article")).toContainText("Fila 2 " + field);
      await expect(page.locator(".import-row code")).toHaveText("1e-400");
    }
    page.once("dialog", prompt => prompt.accept());
    await button(page, "Volver al detalle").click();
    await expect(page.getByText("El detalle está vacío.")).toBeVisible();
    await page.reload();
    await button(page, "Detalle trimestral").first().click();
    await expect(page.getByText("El detalle está vacío.")).toBeVisible();
  });

  test("ESC-011 · respuesta tardía, reemplazo con duplicados, recuperación por UUID y revisión histórica", async ({ page }, info) => {
    await start(page);
    await file(page).setInputFiles(csv(heading + paper + paper));
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route(endpoint + "/prevalidar?*", async route => {
      const response = await route.fetch();
      await gate;
      await route.fulfill({ response });
    }, { times: 1 });
    await preview(page).click();
    await expect(page.getByRole("status")).toContainText("Prevalidando");
    await expect(preview(page)).toBeDisabled();
    await expect(file(page)).toBeDisabled();
    release();
    await expect(page.getByRole("status")).toContainText("Prevalidación completa");
    await expect(page.locator(".line-total")).toContainText("40.06 DOP");
    await expect(page.getByRole("article")).toHaveCount(2);
    await inspect(page, info, "prevalidacion");
    await button(page, "Revisar reemplazo").click();
    await button(page, "Cancelar").click();
    await expect(button(page, "Revisar reemplazo")).toBeEnabled();

    const sent: string[] = [];
    await page.route(endpoint + "?*", async route => {
      const request = route.request();
      if (request.method() !== "POST" || !new URL(request.url()).pathname.endsWith("/importaciones")) return route.continue();
      sent.push(new URL(request.url()).searchParams.get("referenciaOperacion")!);
      expect((await route.fetch()).status()).toBe(200);
      await route.abort();
    });
    await submit(page);
    await expect(page.getByRole("status")).toContainText("Lote confirmado. Revisión 2");
    expect(sent).toHaveLength(1);
    await expect(page.locator(".line-total")).toContainText("Filas validadas 2 Aplicadas 2");
    await button(page, "Ver detalle actual").click();
    await expect(page.getByLabel("Línea seleccionada").locator("option")).toHaveCount(2);
    await expect(page.locator(".line-total")).toContainText("40.06 DOP");
    await page.getByLabel("Rubro").fill("Otro rubro");
    await expect(button(page, "Importar líneas")).toBeDisabled();
    await button(page, "Guardar detalle").click();
    await expect(page.getByRole("status")).toContainText("Revisión 3");

    await page.reload();
    await button(page, "Detalle trimestral").first().click();
    await button(page, "Importar líneas").click();
    await page.getByText("Consultar un lote anterior").click();
    await page.getByLabel("Referencia de operación").fill(sent[0]);
    await button(page, "Guardar para después").click();
    await button(page, "Importar líneas").click();
    await expect(page.getByLabel("Referencia de operación")).toHaveValue(sent[0]);
    await button(page, "Eliminar copia de esta sesión").click();
    const dismiss = page.waitForEvent("dialog").then(async prompt => {
      await prompt.dismiss();
      return prompt.message();
    });
    await button(page, "Volver al detalle").click();
    expect(await dismiss).toContain("cambios de la importación");
    await expect(page.getByLabel("Referencia de operación")).toHaveValue(sent[0]);
    await button(page, "Consultar por referencia").click();
    await expect(page.getByRole("status")).toContainText("Hay una revisión posterior, la número 3");
    await button(page, "Ver detalle actual").click();
    await expect(page.getByLabel("Rubro")).toHaveValue("Otro rubro");
  });

  test("el motivo pendiente se conserva al cancelar la salida desde Importar líneas", async ({ page }) => {
    await start(page);
    await file(page).setInputFiles(csv(heading + paper));
    await preview(page).click();
    await submit(page);
    await button(page, "Ver detalle actual").click();
    await button(page, "Enviar a revisión").click();
    const reason = page.getByLabel("Motivo opcional");
    await reason.fill("Justificación pendiente de revisión");
    await button(page, "Cancelar").click();
    await button(page, "Importar líneas").click();
    await expect(file(page)).toHaveValue("");
    const cancel = page.waitForEvent("dialog").then(async prompt => {
      await prompt.dismiss();
      return prompt.message();
    });
    await page.getByRole("link", { name: "Periodos" }).click();
    expect(await cancel).toContain("cambios sin guardar del detalle");
    await expect(page).toHaveURL(/#requerimientos$/);
    await button(page, "Volver al detalle").click();
    await button(page, "Enviar a revisión").click();
    await expect(reason).toHaveValue("Justificación pendiente de revisión");
  });

  test("CSV, XLSX, Control, precisión exacta y reintento sin duplicar", async ({ page }, info) => {
    await start(page);
    const references: string[] = [];
    await page.route(endpoint + "?*", async route => {
      const url = new URL(route.request().url());
      if (!url.pathname.endsWith("/importaciones") || route.request().method() !== "POST") return route.continue();
      references.push(url.searchParams.get("referenciaOperacion")!);
      if (references.length === 1) return route.abort();
      await route.continue();
    });
    for (const [index, path] of ["public/plantillas/lineas.csv", "public/plantillas/lineas.xlsx",
      "public/plantillas/control.xlsx", "tests/fixtures/precision.xlsx"].entries()) {
      if (index) {
        await button(page, "Importar líneas").click();
        await page.getByRole("combobox", { name: "Formato", exact: true }).selectOption("xlsx");
      }
      await file(page).setInputFiles(path);
      await preview(page).click();
      await expect(page.getByRole("status")).toContainText("Prevalidación completa");
      await expect(page.locator(".line-total")).toContainText(index ? "reemplazará 1 línea" : "reemplazará 0 líneas");
      const amount = index === 3 ? "99999999999999.99" : "20.03";
      await expect(page.locator(".line-total")).toContainText(amount + " DOP");
      await submit(page);
      if (!index) {
        await expect(page.getByRole("alert")).toContainText("aún no aparece");
        await expect(file(page)).toHaveCount(0);
        await button(page, "Reintentar el mismo envío").click();
      }
      await expect(page.getByRole("status")).toContainText("Lote confirmado. Revisión " + (index + 2));
      await expect(page.getByText("1 línea. Total anual " + amount + " DOP", { exact: true })).toBeVisible();
      if (index === 3) {
        await page.setViewportSize({ width: 320, height: 760 });
        await inspect(page, info, "precision");
      }
      await button(page, "Ver detalle actual").click();
      await expect(page.locator(".line-total")).toContainText(amount + " DOP");
      if (index < 3) await expect(page.locator(".line-quarters strong")).toHaveText(["5.01", "15.02", "0.00", "0.00"]);
      else await expect(page.getByLabel("Precio unitario")).toHaveValue(amount);
    }
    expect(references).toHaveLength(5);
    expect(references[0]).toBe(references[1]);
    expect(new Set(references).size).toBe(4);
  });

  test("al rechazar un reintento el selector y la prevalidación conservan el mismo archivo", async ({ page }) => {
    await start(page);
    const original = csv(heading + paper);
    await file(page).setInputFiles(original);
    await preview(page).click();
    await expect(page.getByRole("status")).toContainText("Prevalidación completa");
    let attempts = 0;
    await page.route(endpoint + "?*", route => {
      const request = route.request();
      if (request.method() !== "POST" || !new URL(request.url()).pathname.endsWith("/importaciones"))
        return route.continue();
      if (++attempts === 1) return route.abort();
      return route.fulfill({ status: 409, json: { code: "PREVALIDACION_OBSOLETA" } });
    });
    await submit(page);
    await expect(page.getByRole("alert")).toContainText("aún no aparece");
    await expect(file(page)).toHaveCount(0);
    await button(page, "Reintentar el mismo envío").click();
    await expect(page.getByRole("alert")).toContainText("Cambió el catálogo");
    await expect(file(page)).toHaveValue(/prueba\.csv$/);
    await expect(file(page)).toHaveAccessibleDescription(/prueba\.csv .*bytes.*PACC-REQ-V1/);
    expect(await file(page).evaluate(el => (el as HTMLInputElement).files?.[0]?.text())).toBe(heading + paper);
    await preview(page).click();
    await expect(page.getByRole("status")).toContainText("Prevalidación completa");
    expect(attempts).toBe(2);
    await page.getByRole("combobox", { name: "Formato", exact: true }).selectOption("xlsx");
    await expect(file(page)).toHaveValue("");
    await expect(file(page)).not.toHaveAccessibleDescription(/prueba\.csv/);
    await expect(preview(page)).toBeDisabled();
  });

  test("conserva el archivo al cambiar revisión o catálogo y vuelve a pedir confirmación", async ({ page, browser }) => {
    await start(page);
    await file(page).setInputFiles(csv(heading + paper.repeat(21)));
    await preview(page).click();
    await expect(page.getByRole("article")).toHaveCount(20);
    await button(page, "Siguiente").click();
    await expect(page.getByRole("article")).toContainText("Fila 22");
    const other = await browser.newContext();
    try {
      const second = await other.newPage();
      await second.goto(new URL("/#requerimientos", page.url()).href);
      await access(second, "planificador-a", "USER_A", { open: "requerimientos" });
      await button(second, "Abrir borrador").first().click();
      await button(second, "Guardar borrador").click();
      await expect(second.getByRole("status")).toContainText("Revisión 2");
      await submit(page);
      await expect(page.getByRole("alert")).toContainText("El borrador cambió");
      await expect(preview(page)).toBeDisabled();
      await button(page, "Actualizar borrador").click();
      await expect(file(page)).toHaveValue(/prueba.csv/);
      await preview(page).click();
      await expect(page.getByRole("article")).toHaveCount(20);
    } finally { await other.close(); }

    const reviewer = await browser.newContext();
    try {
      const admin = await reviewer.newPage();
      await admin.goto(new URL("/#catalogo", page.url()).href);
      await access(admin, "admin-a", "ADMIN_A", { open: "catalogo" });
      await button(admin, "Editar PAPEL").click();
      await admin.getByLabel("Precio de referencia").fill("14.70");
      await admin.getByLabel("Vigente desde").fill("2000-01-02");
      await button(admin, "Guardar insumo").click();
      await expect(admin.getByText(/Revisión 2 ACTIVO/)).toBeVisible();
      await submit(page);
      await expect(page.getByRole("alert")).toContainText("Cambió el catálogo");
      await expect(file(page)).toHaveValue(/prueba.csv/);
      await expect(button(page, "Revisar reemplazo")).toHaveCount(0);
      await preview(page).click();
      await expect(page.getByRole("article").first()).toContainText("Revisión 2");
      await submit(page);
      await expect(page.getByRole("status").first()).toContainText("Lote confirmado. Revisión 3");
      await button(page, "Ver detalle actual").click();
      await expect(page.getByLabel("Línea seleccionada").locator("option")).toHaveCount(21);
      await expect(page.locator(".line-total")).toContainText("420.63 DOP");
    } finally { await reviewer.close(); }
  });
});
