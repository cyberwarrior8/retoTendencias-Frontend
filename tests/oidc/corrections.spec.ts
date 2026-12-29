import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { access, appearance } from "./support";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const endpoint = "**/api/v1/requerimientos/*/";
const card = (page: Page, key: string) => page.getByRole("article").filter({ hasText: process.env["PACC_CASE_" + key]! });
const reason = (page: Page) => page.getByLabel("Respuesta a la observación");
const timeline = (page: Page) => page.locator(".review-history");

async function inspect(page: Page, info: TestInfo, name: string) {
  await page.screenshot({ path: info.outputPath(name + ".png"), fullPage: true });
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(result.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
}

async function open(page: Page, key?: string, foreign = false) {
  page.setDefaultTimeout(8000);
  await page.goto("/#requerimientos");
  await access(page, foreign ? "planificador-b" : "planificador-a", foreign ? "USER_B" : "USER_A", { open: "requerimientos" });
  await page.getByRole("link", { name: "Correcciones" }).click();
  if (!key) return;
  await card(page, key).getByRole("button", { name: "Ver expediente" }).click();
  await expect(timeline(page)).toBeVisible();
}

test.describe("Correcciones en una base desechable", () => {
  test.skip(process.env.PACC_CORRECCIONES_DEMO !== "1", "Usar tests/fixtures/corrections.py");

  test("ESC-025/048 · motivo, recuperación del UUID, reenvío e historial tras recargar", async ({ page }, info) => {
    await open(page, "AREA");
    await expect(page.locator(".review-note")).toContainText("Aclarar las cantidades por trimestre");
    await expect(page.locator(".review-note time")).toHaveAttribute("datetime", /T/);
    await expect(page.locator(".review-note small")).toContainText(["Autor", "Santo Domingo"]);
    await expect(button(page, "Reenviar a revisión")).toHaveCount(0);
    await inspect(page, info, "observacion");
    await page.setViewportSize({ width: 320, height: 780 });
    await appearance(page, "dark");
    await button(page, "Guardar corrección").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("alert")).toContainText("Explica la corrección");
    await expect(reason(page)).toBeFocused();
    await inspect(page, info, "motivo");
    await reason(page).fill("📋".repeat(1001));
    await button(page, "Guardar corrección").click();
    await expect(reason(page)).toBeFocused();
    await expect(page.getByRole("alert")).toContainText("1 000");
    await reason(page).fill("El lote cubre las necesidades de los dos trimestres");
    await button(page, "Guardar para después").click();
    await card(page, "AREA").getByRole("button", { name: "Ver expediente" }).click();
    await expect(reason(page)).toHaveValue("El lote cubre las necesidades de los dos trimestres");
    let phase = "suspendido";
    await page.route("**/api/v1/requerimientos/correcciones", async route => {
      const response = await route.fetch();
      const rows = await response.json();
      await route.fulfill({ response, json: rows.map((row: object) => ({ ...row, estadoPeriodo: phase })) });
    });
    const foreground = () => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await foreground();
    await expect(button(page, "Guardar corrección")).toBeDisabled();
    await expect(button(page, "Editar líneas")).toBeDisabled();
    await expect(reason(page)).toHaveValue("El lote cubre las necesidades de los dos trimestres");
    phase = "abierto";
    await foreground();
    await expect(button(page, "Guardar corrección")).toBeEnabled();
    const operations: string[] = [];
    await page.route(endpoint + "acciones", async route => {
      const data = route.request().postDataJSON();
      operations.push(data.referenciaOperacion);
      if (operations.length === 1) {
        expect(data.revisionEsperada).toBe("4");
        expect((await route.fetch()).status()).toBe(200);
        return route.abort();
      }
      if (operations.length === 2) return route.abort();
      return route.continue();
    });
    await button(page, "Guardar corrección").click();
    await expect(page.getByRole("status")).toContainText("Corrección guardada. Revisión 5");
    await expect(timeline(page)).toContainText("El lote cubre las necesidades");
    expect(operations).toHaveLength(1);
    await page.getByLabel("Comentario de reenvío").fill("Revisar la respuesta");
    await button(page, "Reenviar a revisión").click();
    phase = "cerrado";
    await foreground();
    await expect(button(page, "Confirmar reenvío")).toBeDisabled();
    await expect(page.getByLabel("Comentario de reenvío")).toHaveValue("Revisar la respuesta");
    phase = "abierto";
    await foreground();
    await expect(button(page, "Confirmar reenvío")).toBeEnabled();
    await button(page, "Confirmar reenvío").click();
    await expect(page.getByRole("alert")).toContainText("aún no aparece");
    await button(page, "Reintentar el mismo envío").click();
    await expect(page.getByRole("status")).toContainText("Reenvío confirmado. Revisión 6");
    expect(operations).toHaveLength(3);
    expect(operations[1]).not.toBe(operations[0]);
    expect(operations[1]).toBe(operations[2]);
    await expect(button(page, "Editar líneas")).toHaveCount(0);
    await page.reload();
    await page.getByRole("link", { name: "Mis requerimientos" }).click();
    await button(page, "En revisión").click();
    const search = page.getByRole("searchbox", { name: "Buscar envíos en revisión" });
    const id = process.env.PACC_CASE_AREA!;
    await search.fill(id + "-inexistente");
    await expect(page.getByRole("article")).toHaveCount(0);
    await button(page, "Limpiar búsqueda").click();
    await expect(search).toBeFocused();
    await search.fill(id);
    await card(page, "AREA").getByRole("button", { name: "Ver solicitud" }).click();
    await expect(page.getByRole("heading", { name: "Historial de revisiones" })).toBeVisible();
    await expect(timeline(page).getByRole("listitem")).toHaveCount(6);
    for (const text of ["Aclarar las cantidades", "El lote cubre las necesidades", "Revisar la respuesta"])
      await expect(timeline(page)).toContainText(text);
    await button(page, "Volver a envíos en revisión").click();
    await expect(search).toHaveValue(id);
    await expect(button(page, "En revisión")).toHaveAttribute("aria-pressed", "true");
    await expect(card(page, "AREA")).toHaveCount(1);
    await button(page, "Borradores").click();
    await button(page, "En revisión").click();
    await expect(search).toHaveValue(id);
    await expect(card(page, "AREA")).toHaveCount(1);
  });

  test("observación de Presupuesto, edición de líneas y cabecera tras corregir", async ({ page }, info) => {
    await open(page, "BUDGET");
    await expect(timeline(page)).toContainText("Revisado por el área");
    await expect(page.locator(".review-note")).toContainText("Justificar el precio de referencia");
    await reason(page).fill("Comentario temporal");
    await button(page, "Guardar para después").click();
    await card(page, "BUDGET").getByRole("button", { name: "Ver expediente" }).click();
    await expect(reason(page)).toHaveValue("Comentario temporal");
    await reason(page).fill("Se ajustó el precio unitario");
    await button(page, "Editar líneas").click();
    await page.getByLabel("Descartar esas copias al confirmar la operación").check();
    await expect(button(page, "Enviar a revisión")).toHaveCount(0);
    await expect(button(page, "Importar líneas")).toHaveCount(0);
    const price = page.getByLabel("Precio unitario");
    await price.fill("8.001");
    await button(page, "Guardar detalle").click();
    await expect(price).toBeFocused();
    await price.fill("8.00");
    await button(page, "Guardar detalle").click();
    await expect(page.getByRole("status")).toContainText("Revisión 6");
    await button(page, "Volver al expediente").click();
    await expect(reason(page)).toHaveValue("Se ajustó el precio unitario");
    await expect(page.locator(".metric")).toContainText("16.00 DOP");
    await button(page, "Guardar corrección").click();
    await expect(page.getByRole("status")).toContainText("Corrección guardada. Revisión 7");
    await inspect(page, info, "corregido");
    await page.getByLabel("Comentario de reenvío").fill("No conservar al cambiar la revisión");
    await button(page, "Guardar para después").click();
    await card(page, "BUDGET").getByRole("button", { name: "Ver expediente" }).click();
    await expect(page.getByLabel("Comentario de reenvío")).toHaveValue("No conservar al cambiar la revisión");
    await button(page, "Editar líneas").click();
    await page.getByLabel("Cantidad T1").fill("7");
    await button(page, "Guardar para después").click();
    await expect(page.locator(".related-copies")).toContainText("detalle trimestral");
    await expect(button(page, "Reenviar a revisión")).toBeDisabled();
    await button(page, "Editar cabecera").click();
    await expect(button(page, "Guardar cabecera")).toBeDisabled();
    await button(page, "Volver al expediente").click();
    await button(page, "Editar líneas").click();
    await expect(page.getByLabel("Cantidad T1")).toHaveValue("7");
    await button(page, "Volver al expediente").click();
    await button(page, "Editar cabecera").click();
    await page.getByLabel("Descartar esas copias al confirmar la operación").check();
    await button(page, "Guardar cabecera").click();
    await expect(page.getByRole("status")).toContainText("Revisión 8");
    await button(page, "Volver al expediente").click();
    await expect(button(page, "Reenviar a revisión")).toHaveCount(0);
    await expect(page.locator(".metric")).toContainText("Observado. Revisión 8");
    await expect(page.locator(".review-preserved")).toHaveCount(0);
    await expect(reason(page)).toHaveValue("");
    await expect(page.locator(".related-copies")).toHaveCount(0);
    expect(await page.evaluate(() => sessionStorage.getItem("pacc.formularios.v1") ?? "")).not.toContain("cantidadT1");
    await button(page, "Guardar corrección").click();
    await expect(page.getByRole("status")).toContainText("Corrección guardada. Revisión 9");
    await button(page, "Volver a correcciones").click();
    await page.getByLabel("Estado de la solicitud").selectOption("corregido");
    await expect(card(page, "BUDGET")).toContainText("Corregido. Revisión 9");
  });

  test("rechazado solo permite consultar, otra institución no recibe solicitudes", async ({ page, browser, baseURL }) => {
    await open(page, "REJECTED");
    await expect(page.getByText(/El rechazo cierra/)).toBeVisible();
    await expect(page.locator(".review-note")).toContainText("Compra fuera del plan");
    await expect(page.getByRole("button", { name: /Guardar|Editar|Reenviar/ })).toHaveCount(0);
    const foreign = await browser.newPage({ baseURL });
    try {
      await open(foreign, undefined, true);
      await expect(foreign.getByRole("status")).toContainText("No hay solicitudes");
      await expect(foreign.getByRole("article")).toHaveCount(0);
      await foreign.getByRole("link", { name: "Mis requerimientos" }).click();
      await button(foreign, "En revisión").click();
      await expect(foreign.getByText("No hay envíos en revisión en tu ámbito.")).toBeVisible();
      await expect(card(foreign, "AREA")).toHaveCount(0);
    } finally { await foreign.close(); }
  });

  test("dos sesiones, la obsoleta conserva la explicación y consulta la revisión vigente", async ({ page, browser, baseURL }) => {
    await open(page, "CONFLICT");
    await reason(page).fill("Conservar mi propuesta tras el conflicto");
    const second = await browser.newPage({ baseURL });
    try {
      await open(second, "CONFLICT");
      await button(second, "Editar líneas").click();
      await second.getByLabel("Descripción técnica").fill("Papel blanco de uso interno");
      await button(second, "Guardar detalle").click();
      await expect(second.getByRole("status")).toContainText("Revisión 5");
    } finally { await second.close(); }
    await button(page, "Guardar corrección").click();
    await expect(page.getByRole("alert")).toContainText("Otra sesión");
    await expect(reason(page)).toHaveValue("Conservar mi propuesta tras el conflicto");
    await expect(page.locator(".review-lines")).toContainText("Papel blanco de uso interno");
    const cancel = page.waitForEvent("dialog").then(d => d.dismiss());
    await page.getByRole("link", { name: "Periodos" }).click();
    await cancel;
    await expect(reason(page)).toHaveValue("Conservar mi propuesta tras el conflicto");
    await page.route(endpoint + "cronologia", route => route.abort(), { times: 1 });
    await button(page, "Guardar corrección").click();
    await expect(page.getByRole("alert")).toContainText("Operación confirmada");
    await button(page, "Consultar versión actual").click();
    await expect(page.getByRole("status")).toContainText("Corrección guardada. Revisión 6");
    await expect(timeline(page)).toContainText("Conservar mi propuesta tras el conflicto");
  });

  test("consulta sin edición y recuperación de una lectura fallida", async ({ page }) => {
    await page.goto("/#correcciones");
    await access(page, "otro-director-a", "READER", { open: "correcciones" });
    await card(page, "READ").getByRole("button", { name: "Ver expediente" }).click();
    await expect(timeline(page)).toBeVisible();
    await expect(page.getByRole("button", { name: /Guardar|Editar|Reenviar/ })).toHaveCount(0);
    await page.route(endpoint + "detalle-revision", route => route.abort(), { times: 1 });
    await button(page, "Actualizar expediente").click();
    await expect(page.getByRole("alert")).toBeFocused();
    await button(page, "Actualizar expediente").click();
    await expect(timeline(page)).toContainText("Verificar la fuente");
    await expect(page.getByRole("status")).toContainText("Expediente actualizado");

    let release!: () => void;
    const wait = new Promise<void>(done => { release = done; });
    await page.route(endpoint + "detalle-revision", async route => {
      await wait;
      await route.continue();
    }, { times: 1 });
    try {
      const reading = page.waitForRequest(endpoint + "detalle-revision");
      await button(page, "Actualizar expediente").click();
      await reading;
      await page.getByRole("link", { name: "Configuración", exact: true }).click();
      await expect(page.locator("h1")).toHaveText("Configuración");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    } finally { release(); }
  });
});
