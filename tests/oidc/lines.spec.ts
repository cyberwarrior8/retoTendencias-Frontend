import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { access, appearance } from "./support";

const endpoint = "**/api/v1/requerimientos/*/";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
async function inspect(page: Page, info: TestInfo, name: string) {
  await page.screenshot({ path: info.outputPath(name + ".png"), fullPage: true });
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  const report = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(report.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
}

async function leave(page: Page, action: () => Promise<unknown>, accept = false) {
  const dialog = page.waitForEvent("dialog", { timeout: 5_000 }).then(async prompt => {
    const notice = { type: prompt.type(), message: prompt.message() };
    if (accept) await prompt.accept();
    else await prompt.dismiss();
    return notice;
  });
  const [notice] = await Promise.all([dialog, action()]);
  if (!accept) await expect(page).toHaveURL(/#requerimientos$/);
  return notice;
}

async function planner(page: Page) {
  page.setDefaultTimeout(8000);
  await page.goto(test.info().project.use.baseURL + "/#requerimientos");
  await access(page, "planificador-a", "USER_A", { open: "requerimientos" });
  await expect(button(page, "Actualizar lista")).toBeEnabled();
}

async function draft(page: Page, missing = false) {
  await button(page, "Nuevo requerimiento").click();
  for (const name of ["Proyecto", "Fuente", "Área", "Responsable"]) {
    await page.getByRole("combobox", { name, exact: true }).selectOption({ index: missing && name === "Proyecto" ? 2 : 1 });
  }
  await button(page, "Guardar borrador").click();
  await expect(page.getByRole("status")).toContainText("Revisión 1");
  await button(page, "Detalle trimestral").click();
}

async function emptyDetail(page: Page, info: TestInfo, width: number) {
  await page.setViewportSize({ width, height: 800 });
  const message = page.getByText("El detalle está vacío.", { exact: true });
  const addLine = button(page, "Agregar línea");
  const importLines = button(page, "Importar líneas");
  await expect(message).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Línea seleccionada" })).toHaveCount(0);
  await expect(addLine).toBeEnabled();
  await expect(importLines).toBeEnabled();
  await expect(addLine).toHaveClass(/primary/);
  await expect(importLines).not.toHaveClass(/primary/);
  const note = (await message.boundingBox())!;
  const first = (await addLine.boundingBox())!;
  const second = (await importLines.boundingBox())!;
  expect(note.y + note.height).toBeLessThan(first.y);
  if (width === 320) {
    expect(first.x).toBe(second.x);
    expect(first.width).toBe(second.width);
    expect(first.y + first.height).toBeLessThan(second.y);
  } else {
    expect(first.y).toBe(second.y);
    expect(first.x + first.width).toBeLessThan(second.x);
  }
  await inspect(page, info, "detalle-vacio-" + width);
  await addLine.focus();
  await page.keyboard.press("Tab");
  await expect(importLines).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(addLine).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(addLine).toBeFocused();
}

async function add(page: Page, code = "PAPEL") {
  await button(page, "Agregar línea").click();
  const search = page.getByRole("textbox", { name: "Nombre o código", exact: true });
  await expect(search).toHaveAccessibleDescription("Ej. papel A4 o INS-0002");
  await expect(search).toHaveAttribute("placeholder", "Ej. Papel A4");
  await expect(page.locator("#item-search-hint")).toBeHidden();
  await expect(search).toHaveValue("");
  if (code === "CAMBIO") {
    await search.fill("x".repeat(201));
    await button(page, "Buscar").click();
    await expect(search).toBeFocused();
    await expect(search).toHaveAccessibleDescription(/200 caracteres.*INS-0002/);
    await expect(search).toHaveAttribute("aria-invalid", "true");
    const picker = page.getByRole("dialog");
    const save = button(page, "Guardar búsqueda de insumos para después");
    await save.click();
    await picker.getByRole("button", { name: "Cancelar", exact: true }).click();
    await button(page, "Agregar línea").click();
    await expect(search).toHaveValue("x".repeat(201));
    await expect(search).toHaveAttribute("aria-invalid", "true");
    await expect(picker.locator(".line-choice")).toHaveCount(0);
    await search.fill(" " + "x".repeat(200));
    await save.click();
    await picker.getByRole("button", { name: "Cancelar", exact: true }).click();
    const request = page.waitForRequest(r => r.url().includes("/catalogo/insumos?"));
    await button(page, "Agregar línea").click();
    expect(new URL((await request).url()).searchParams.get("texto")).toBe("x".repeat(200));
    await button(page, "Eliminar la copia de búsqueda de insumos").click();
  }
  await search.fill(code);
  await expect(search).toHaveAttribute("aria-invalid", "false");
  await button(page, "Buscar").click();
  await page.getByRole("button", { name: new RegExp("^" + code) }).click();
  if (code === "PAPEL") {
    const category = page.getByRole("textbox", { name: "Rubro", exact: true });
    await expect(category).toHaveAccessibleDescription("Ej. Materiales de oficina");
    await expect(category).toHaveValue("");
    await expect(page.getByLabel("Descripción técnica")).toHaveAccessibleDescription(/80 g\/m², resma de 500 hojas/);
    await expect(page.getByLabel("Descripción técnica")).toHaveValue("");
    await expect(page.getByLabel("Precio unitario")).toHaveAccessibleDescription(/1250.50.*2 decimales/);
    await expect(page.getByLabel("Precio unitario")).toHaveValue("12.50");
    for (const n of [1, 2, 3, 4]) {
      const input = page.getByRole("textbox", { name: "Cantidad T" + n, exact: true });
      await expect(input).toHaveValue("0");
      await expect(input).toHaveAccessibleDescription(/12.5.*4 decimales.*Escribe 0/);
    }
  }
  await page.getByLabel("Rubro").fill("Oficina");
  await page.getByLabel("Precio unitario").fill("10.01");
  await page.getByLabel("Cantidad T1").fill("0.5");
  await page.getByLabel("Cantidad T2").fill("1.5");
}

async function send(page: Page) {
  await button(page, "Enviar a revisión").click();
  await page.getByLabel("Motivo opcional").fill("Revisar papelería");
  await button(page, "Confirmar envío").click();
}

test.describe("Detalle y envío en base desechable", () => {
  test.skip(process.env.PACC_LINEAS_DEMO !== "1", "Aplicar cabeceras.sql y lines.sql en una base sintética nueva");

  test("ESC-013/017/024 · precisión, recarga, saldo y respuesta interrumpida", async ({ page }, info) => {
    await planner(page);
    await draft(page);
    await emptyDetail(page, info, 1280);
    await add(page);
    await expect(page.getByText("El detalle está vacío.")).toHaveCount(0);
    await expect(page.getByRole("combobox", { name: "Línea seleccionada" })).toBeVisible();
    await button(page, "Eliminar línea").press("Enter");
    await button(page, "Quitar línea").press("Enter");
    await expect(page.getByText("El detalle está vacío.")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(button(page, "Agregar línea")).toBeFocused();
    await emptyDetail(page, info, 320);
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(button(page, "Guardar detalle")).toBeDisabled();
    await expect(page.getByText("Vista previa con cambios sin guardar")).toHaveCount(0);
    await add(page);
    const price = page.getByLabel("Precio unitario");
    const save = button(page, "Guardar detalle");
    const alert = page.getByRole("alert");
    await expect(page.locator("fieldset .line-codes dd")).toHaveText(["Papel (14111507)", "Resma (RES)", "Útiles (211101)", "1"]);
    await page.locator("fieldset .category-help summary").press("Enter");
    await expect(page.getByText("UNSPSC es un estándar para clasificar productos y servicios.")).toBeVisible();
    await expect(button(page, "Enviar a revisión")).toBeDisabled();
    await expect(price).toHaveAttribute("placeholder", "Ej. 1250.50");
    await expect(page.getByLabel("Cantidad T2")).toHaveAttribute("placeholder", "Ej. 12.5");
    await expect(page.locator('[id^="line-hint-"]:visible')).toHaveCount(0);
    await price.fill("10.015");
    await button(page, "Guardar para después").click();
    await expect(button(page, "Actualizar lista")).toBeEnabled();
    await page.reload();
    await button(page, "Detalle trimestral").first().click();
    await expect(price).toHaveValue("10.015");
    const first = page.getByLabel("Cantidad T1");
    const savedQuantity = await first.inputValue();
    await first.fill("12.15");
    await first.fill(savedQuantity);
    await button(page, "Volver a borradores").click();
    await expect(button(page, "Actualizar lista")).toBeEnabled();
    const draftSearch = page.getByRole("searchbox", { name: "Buscar borradores" });
    await draftSearch.fill("D1");
    await button(page, "Detalle trimestral").first().click();
    await button(page, "Volver a borradores").click();
    await expect(draftSearch).toHaveValue("D1");
    await draftSearch.clear();
    await button(page, "Detalle trimestral").first().click();
    await expect(price).toHaveValue("10.015");
    await expect(price).toHaveAttribute("aria-invalid", "true");
    await expect(price).toHaveAccessibleDescription(/dos decimales.*1250.50/);
    await save.click();
    await expect(price).toBeFocused();
    await expect(price).toHaveAccessibleDescription(/dos decimales.*1250.50/);
    await expect(price).toHaveAttribute("aria-describedby", "line-feedback line-hint-precioUnitario");
    await price.fill("10.014");
    await expect(price).toHaveAttribute("aria-describedby", "line-preview-error line-hint-precioUnitario");
    await price.fill("10.01");
    await expect(price).toHaveAttribute("aria-invalid", "false");
    await page.getByLabel("Cantidad T4").fill("0.00001");
    await expect(page.getByLabel("Cantidad T4")).toHaveAccessibleDescription(/cuatro decimales.*Escribe 0/);
    await save.click();
    await expect(page.getByLabel("Cantidad T4")).toBeFocused();
    await expect(page.getByLabel("Cantidad T4")).toHaveAccessibleDescription(/cuatro decimales.*Escribe 0/);
    await page.getByLabel("Cantidad T4").fill("0");
    await expect(page.locator(".line-total")).toContainText("20.03 DOP");
    const saved = page.waitForResponse(r => r.request().method() === "PUT" && r.url().endsWith("/lineas"));
    await save.click();
    const response = await saved;
    expect(response.status()).toBe(200);
    expect(response.request().postData()).not.toMatch(/Materiales de oficina|1250\.50|Ej\.|resma de 500|Escribe 0/);
    expect(response.request().postDataJSON().lineas[0]).not.toHaveProperty("importeAnual");
    expect(response.request().postDataJSON().lineas[0]).not.toHaveProperty("codigoUnidad");
    expect((await response.json()).lineas[0]).toMatchObject({
      importeT1: "5.01", importeT2: "15.02", importeT3: "0.00", importeT4: "0.00", importeAnual: "20.03",
    });
    await expect(page.getByRole("status")).toContainText("Detalle guardado");
    await expect(button(page, "Eliminar copia de esta sesión")).toHaveCount(0);
    await page.reload();
    await button(page, "Detalle trimestral").first().click();
    await expect(page.locator(".line-quarters strong")).toHaveText(["5.01", "15.02", "0.00", "0.00"]);
    await expect(page.locator(".line-total")).toContainText("20.03 DOP");
    await inspect(page, info, "detalle");
    await page.setViewportSize({ width: 320, height: 720 });
    await appearance(page, "dark");
    await price.fill("10.02");
    await save.click();
    await expect(page.getByRole("status")).toContainText("Revisión 3");
    await send(page);
    await expect(alert).toContainText("techo PROYECTO es insuficiente");
    await expect(price).toHaveValue("10.02");
    await expect(page.locator(".line-total")).toContainText("20.04 DOP");
    await inspect(page, info, "bloqueo");
    await price.fill("10.01");
    await save.click();
    await expect(page.getByRole("status")).toContainText("Revisión 4");
    await button(page, "Cambiar insumo").click();
    await page.getByRole("button", { name: /^PAPEL/ }).click();
    await expect(page.locator(".line-quarters strong")).toHaveText(["5.01", "15.02", "0.00", "0.00"]);
    const category = page.getByLabel("Rubro", { exact: true });
    await category.fill("Oficina nueva");
    await expect(save).toBeEnabled();
    await category.fill("Oficina");
    await expect(save).toBeDisabled();
    await expect(button(page, "Enviar a revisión")).toBeEnabled();
    let writes = 0;
    let recovered = 0;
    page.on("request", request => {
      if (request.method() === "POST" && request.url().endsWith("/acciones")) writes++;
      if (request.method() === "GET" && request.url().includes("/acciones/")) recovered++;
    });
    await page.route(endpoint + "acciones", async route => {
      expect((await route.fetch()).status()).toBe(200);
      await route.abort();
    }, { times: 1 });
    await send(page);
    await expect(page.getByRole("status")).toContainText("Envío confirmado. Revisión 5 por 20.03 DOP");
    expect([writes, recovered]).toEqual([1, 1]);
    await button(page, "Ver en revisión").click();
    await expect(page.getByRole("article")).toContainText("20.03 DOP");
    await expect(button(page, "En revisión")).toHaveAttribute("aria-pressed", "true");
    await expect(button(page, "Ver solicitud")).toBeVisible();
    await page.setViewportSize({ width: 320, height: 720 });
    await inspect(page, info, "revision");
    await button(page, "Borradores").press("Enter");
    await expect(button(page, "Borradores")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("Aún no hay borradores en tu ámbito.")).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(0);
    await button(page, "En revisión").press("Enter");
    await expect(page.getByRole("article")).toContainText("20.03 DOP");
  });

  test("el precio de catálogo en otra moneda no se copia en el requerimiento", async ({ page }) => {
    await planner(page);
    await draft(page);
    await page.route("**/api/v1/catalogo/insumos?*", async route => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...await response.json(), moneda: "USD" } });
    });
    await button(page, "Agregar línea").click();
    const picker = page.getByRole("dialog");
    await expect(picker).toContainText("Indica el precio en DOP");
    await picker.getByRole("button", { name: /^PAPEL/ }).click();
    const price = page.getByLabel("Precio unitario");
    await expect(price).toHaveValue("");
    await page.getByLabel("Rubro", { exact: true }).fill("Oficina");
    await page.getByLabel("Cantidad T1").fill("1");
    await button(page, "Guardar detalle").click();
    await expect(price).toBeFocused();
    await price.fill("10.25");
    await button(page, "Guardar detalle").click();
    await expect(page.getByRole("status")).toContainText("Detalle guardado");
    await expect(page.locator(".line-total")).toContainText("10.25 DOP");
  });

  test("otra sesión altera la cabecera, recupera el guardado y falta el techo", async ({ page, browser }, info) => {
    await planner(page);
    await page.getByRole("link", { name: "Catálogo" }).click();
    await expect(page.locator("h1")).toHaveText("Catálogo");
    await page.getByRole("link", { name: "Mis requerimientos" }).click();
    await draft(page, true);
    await add(page);
    expect((await leave(page, () => page.goBack())).message).toContain("sin guardar");
    await expect(page.getByLabel("Cantidad T1")).toHaveValue("0.5");
    expect((await leave(page, () => page.evaluate(() => location.reload()))).type).toBe("beforeunload");
    await expect(page.getByLabel("Precio unitario")).toHaveValue("10.01");
    const other = await browser.newContext();
    try {
      const second = await other.newPage();
      await planner(second);
      await button(second, "Abrir borrador").first().click();
      await button(second, "Guardar borrador").click();
      await expect(second.getByRole("status")).toContainText("Revisión 2");
      await button(page, "Guardar detalle").click();
      await expect(page.getByRole("alert")).toContainText("Otra sesión");
      await expect(page.getByLabel("Cantidad T1")).toHaveValue("0.5");
      await expect(button(page, "Guardar detalle")).toBeDisabled();
      await button(page, "Conservar mis cambios").click();
      const keys: string[] = [];
      await page.route(endpoint + "lineas", route => {
        if (route.request().method() !== "PUT") return route.continue();
        keys.push(route.request().postDataJSON().referenciaOperacion);
        return keys.length === 1 ? route.abort() : route.continue();
      });
      await button(page, "Guardar detalle").click();
      await expect(page.getByRole("alert")).toContainText("aún no aparece");
      await expect(page.getByLabel("Cantidad T1")).toBeDisabled();
      const reference = page.getByText("Referencia " + keys[0]);
      await expect(reference).toBeVisible();
      expect((await leave(page, () => page.getByRole("link", { name: "Periodos" }).click())).message)
        .toContain("referencia");
      await expect(reference).toBeVisible();
      expect((await leave(page, () => page.goBack())).message).toContain("referencia");
      await expect(reference).toBeVisible();
      await button(page, "Reintentar el mismo envío").click();
      await expect(page.getByRole("status")).toContainText("Revisión 3");
      expect(keys).toEqual([keys[0], keys[0]]);
      await send(page);
      await expect(page.getByRole("alert")).toContainText("Falta configurar el techo PROYECTO");
      await expect(page.getByLabel("Precio unitario")).toHaveValue("10.01");
      await inspect(page, info, "sin-techo");
      await button(second, "Detalle trimestral").click();
      await second.getByLabel("Rubro").fill("Otra propuesta");
      await page.getByLabel("Rubro").fill("Papelería");
      await button(page, "Guardar detalle").click();
      await expect(page.getByRole("status")).toContainText("Revisión 4");
      await button(second, "Guardar detalle").click();
      await expect(second.getByRole("alert")).toContainText("Otra sesión");
      await expect(second.getByLabel("Rubro")).toHaveValue("Otra propuesta");
      await expect(button(second, "Conservar mis cambios")).toHaveCount(0);
      await button(second, "Descartar propuesta y usar versión actual").click();
      await expect(second.getByLabel("Rubro")).toHaveValue("Papelería");
      await button(second, "Volver a borradores").click();
      await expect(button(second, "Actualizar lista")).toBeEnabled();
      await second.route("**/api/v1/sesion", async route => {
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...await response.json(), rol: "consultor",
          permisos: ["sesion.consultar", "requerimientos.consultar"] } });
      });
      await button(second, "Actualizar lista").click();
      await expect(second.locator("header")).toContainText("consultor");
      await button(second, "Detalle trimestral").first().click();
      await expect(second.getByLabel("Precio unitario")).toHaveAttribute("readonly");
      for (const name of ["Agregar línea", "Guardar detalle", "Importar líneas", "Enviar a revisión"])
        await expect(button(second, name)).toHaveCount(0);
    } finally { await other.close(); }
  });

  for (const status of [401, 403]) {
    test("la invalidación de acceso " + status + " retira el detalle sin pedir confirmación", async ({ page }) => {
      await planner(page);
      await draft(page);
      await add(page);
      let dialogs = 0;
      page.on("dialog", prompt => { dialogs++; void prompt.dismiss(); });
      await page.route("**/api/v1/sesion", route => route.fulfill({ status }), { times: 1 });
      await button(page, "Guardar detalle").click();
      await expect(page.locator("h1")).toHaveText(status === 401 ? "Sesión vencida" : "Acceso denegado");
      await expect(page.getByLabel("Rubro")).toHaveCount(0);
      expect(dialogs).toBe(0);
    });
  }

  test("al cambiar solo el nombre institucional conserva el detalle y guarda una sola vez", async ({ page }) => {
    await page.clock.install();
    await planner(page);
    await draft(page);
    await add(page);
    const field = page.getByLabel("Cantidad T1");
    await field.fill("7.0800");
    await expect(field).toHaveValue("7.0800");
    await field.press("Tab");
    await expect(field).toHaveValue("7.08");
    await field.fill("7");
    const label = "Institución A renovada";
    await page.route("**/api/v1/sesion", async route => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...await response.json(), institucion: label } });
    });
    let writes = 0;
    page.on("request", r => {
      if (r.method() === "PUT" && r.url().endsWith("/lineas")) writes++;
    });
    await page.clock.fastForward(241_000);
    await expect(page.locator("header")).toContainText(label);
    await expect(field).toHaveValue("7");
    expect(writes).toBe(0);
    await button(page, "Guardar detalle").click();
    await expect(page.getByRole("main").getByText(/Detalle guardado/)).toBeVisible();
    await expect(field).toHaveValue("7");
    await field.fill("8");
    await expect(button(page, "Guardar detalle")).toBeEnabled();
    await field.fill("7.0");
    await expect(field).toHaveValue("7.0");
    await expect(button(page, "Guardar detalle")).toBeDisabled();
    await field.pressSequentially("1");
    await expect(field).toHaveValue("7.01");
    await expect(button(page, "Guardar detalle")).toBeEnabled();
    await field.fill("7");
    await field.press("Tab");
    await expect(button(page, "Guardar detalle")).toBeDisabled();
    await expect(button(page, "Importar líneas")).toBeEnabled();
    await expect(button(page, "Enviar a revisión")).toBeEnabled();
    expect(writes).toBe(1);
  });

  test("ESC-012/014 · insumo inactivo al guardar y suspensión en otra sesión", async ({ page, browser }, info) => {
    await planner(page);
    await draft(page);
    await add(page, "CAMBIO");
    const context = await browser.newContext();
    try {
      const admin = await context.newPage();
      await admin.goto(test.info().project.use.baseURL + "/#catalogo");
      await access(admin, "admin-a", "ADMIN_A", { open: "catalogo" });
      await button(admin, "Editar CAMBIO").click();
      await admin.getByLabel("Estado").selectOption("INACTIVO");
      await admin.getByLabel("Vigente desde").fill("2000-01-02");
      await button(admin, "Guardar insumo").click();
      await expect(admin.getByText(/Revisión 2 INACTIVO/)).toBeVisible();
      await button(page, "Guardar detalle").click();
      await expect(page.getByRole("alert")).toContainText("Línea 1. El insumo ya no está vigente");
      await expect(page.getByLabel("Precio unitario")).toHaveValue("10.01");
      await button(page, "Cambiar insumo").click();
      await expect(page.getByRole("button", { name: /^PAPEL/ })).toBeVisible();
      await expect(page.getByRole("button", { name: /^CAMBIO/ })).toHaveCount(0);
      await inspect(page, info, "seleccion");
      await page.getByRole("button", { name: /^PAPEL/ }).click();
      await expect(page.getByLabel("Cantidad T2")).toHaveValue("1.5");
      await add(page);
      await expect(page.locator(".line-total")).toContainText("40.06 DOP");
      await button(page, "Eliminar línea").click();
      await button(page, "Quitar línea").click();
      await button(page, "Guardar detalle").click();
      await expect(page.getByRole("status")).toContainText("Revisión 2");
      await admin.goto(test.info().project.use.baseURL + "/#periodos");
      await button(admin, "Suspender").click();
      await admin.getByLabel("Motivo del cambio").fill("Verificación temporal");
      await button(admin, "Confirmar").click();
      await expect(admin.getByRole("article")).toContainText("Suspendido");
      await send(page);
      await expect(page.getByRole("alert")).toContainText("El periodo está cerrado");
      const periods = page.getByRole("link", { name: "Periodos" });
      expect((await leave(page, () => periods.click())).type).toBe("confirm");
      await expect(page.getByRole("alert")).toContainText("El periodo está cerrado");
      await button(page, "Comprobar vigencia").click();
      await expect(page.getByRole("alert")).toContainText("El periodo sigue cerrado");
      await expect(button(page, "Enviar a revisión")).toBeDisabled();
      await expect(page.locator(".line-total")).toContainText("20.03 DOP");
      await leave(page, () => periods.click(), true);
      await expect(page.locator("h1")).toHaveText("Periodos");
    } finally { await context.close(); }
  });
});
