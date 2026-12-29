import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { access, answerExit, appearance } from "./support";

const header = "version_plantilla,codigo_insumo,nombre_insumo,descripcion_tecnica,codigo_unspsc,"
  + "codigo_auxiliar,codigo_unidad,precio_referencia,estado,vigente_desde\n";
const line = (code: string) => "PACC-CAT-V1," + code + ",Cartulina A3,,14111507,211101,RES,14.05,ACTIVO,2027-01-01\n";
async function inspect(page: Page, info: TestInfo, name: string) {
  await page.screenshot({ path: info.outputPath(name + ".png"), fullPage: true });
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  const report = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(report.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
}
async function open(page: Page, account = "admin-a", key = "ADMIN_A") {
  page.setDefaultTimeout(8_000);
  await page.goto("/#catalogo");
  await access(page, account, key, { open: "catalogo" });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.getByLabel("Fecha de consulta").fill("2027-01-15");
  await button("Buscar").click();
  await expect(page.getByText("Resma de papel", { exact: true })).toBeVisible();
  return button;
}

test("catálogo institucional de solo lectura en móvil", async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const button = await open(page, "planificador-b", "USER_B");
  await appearance(page, "dark");
  await expect(page.getByText("30.00 DOP")).toBeVisible();
  for (const name of ["Categoría de compra (UNSPSC)", "Auxiliares presupuestarios", "Unidades de medida"])
    await expect(button(name)).toHaveCount(0);
  await expect(button("Nuevo insumo")).toHaveCount(0);
  await expect(button("Importar archivo")).toHaveCount(0);
  await expect(button("Editar INS-0001")).toHaveCount(0);
  await inspect(page, info, "consulta");
  const query = page.getByLabel("Buscar por código o nombre");
  const save = button("Guardar filtros del catálogo para después");
  await query.fill("INS-\t0001");
  await expect(page.getByText("30.00 DOP")).toHaveCount(0);
  await save.click();
  await page.reload();
  await expect(query).toHaveValue("INS-\t0001");
  await expect(query).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("30.00 DOP")).toHaveCount(0);
  await query.fill("\tINS-0001\t");
  await save.click();
  await page.reload();
  await expect(query).toHaveValue("INS-0001");
  await expect(page.getByText("30.00 DOP")).toBeVisible();
  await page.route("**/api/v1/catalogo/insumos?*", route => route.abort(), { times: 1 });
  await page.reload();
  await expect(button("Reintentar consulta")).toBeVisible();
  await query.fill("INS-0002");
  await expect(button("Reintentar consulta")).toHaveCount(0);
  const request = page.waitForRequest(r => r.url().includes("/catalogo/insumos?"));
  await button("Buscar").click();
  expect(new URL((await request).url()).searchParams.get("texto")).toBe("INS-0002");
  await expect(query).toHaveValue("INS-0002");
  await query.fill("INS-0001");
  await button("Eliminar la copia de filtros del catálogo").click();
  await expect(query).toHaveValue("INS-0001");
});

test.describe("Cambios de catálogo en base desechable", () => {
  test.skip(process.env.PACC_CATALOGO_DEMO !== "1", "Requiere un catálogo sintético nuevo");

  test("alta, revisión futura, vigencia e historial", async ({ page }, info) => {
    const button = await open(page);
    await expect(page.getByText("12.50 DOP")).toBeVisible();
    await inspect(page, info, "lista");
    await button("Nuevo insumo").click();
    await page.getByLabel("Código del insumo").fill("PAPEL-DEMO");
    const name = page.getByLabel("Nombre del insumo");
    const height = () => name.evaluate(el => el.getBoundingClientRect().height);
    const codeHeight = () => page.getByLabel("Código del insumo").evaluate(el => el.getBoundingClientRect().height);
    const base = await codeHeight();
    expect(base).toBe(44);
    expect(await height()).toBe(base);
    await name.fill("Papel");
    expect(await height()).toBe(base);
    await name.focus();
    await name.press("ControlOrMeta+a");
    const long = "Papel reciclado para impresión de documentos y comunicaciones institucionales. ".repeat(2);
    await page.keyboard.insertText(long);
    await expect(name).toHaveValue(long);
    await expect(name).toHaveCSS("resize", "vertical");
    if (await page.evaluate(() => CSS.supports("field-sizing", "content"))) {
      expect(await height()).toBeGreaterThan(base);
      expect(await codeHeight()).toBe(base);
      await expect(name).toBeFocused();
    }
    await page.setViewportSize({ width: 320, height: 740 });
    await inspect(page, info, "nombre-largo");
    await page.setViewportSize({ width: 1280, height: 720 });
    await name.fill("Hojas · A4 / B5");
    expect(await height()).toBe(base);
    await answerExit(page, () => button("Cancelar").click());
    const home = page.locator('nav a[href="#inicio"]');
    await answerExit(page, () => home.click());
    await expect(page).toHaveURL(/#catalogo$/);
    await expect(name).toHaveValue("Hojas · A4 / B5");
    await expect(page.getByLabel("Descripción técnica")).toHaveCSS("min-height", "100px");
    await page.getByRole("combobox", { name: "Categoría de compra (UNSPSC)", exact: true }).selectOption("14111507");
    await page.getByLabel("Auxiliar presupuestario").selectOption("211101");
    await page.getByLabel("Unidad de medida").selectOption("RES");
    await page.getByLabel("Precio de referencia").fill("9999999999999999.99");
    await button("Guardar para después").click();
    await button("Nuevo insumo").click();
    await expect(page.getByLabel("Unidad de medida")).toHaveValue("RES");
    await button("Eliminar copia de esta sesión").press("Enter");
    await page.getByRole("link", { name: "Configuración", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveAccessibleName("Tienes cambios sin guardar");
    await button("Seguir editando").click();
    await expect(name).toHaveValue("Hojas · A4 / B5");
    await expect(page.getByLabel("Precio de referencia")).toHaveValue("9999999999999999.99");
    await expect(page.getByLabel("Unidad de medida")).toHaveValue("RES");
    await expect(page.getByRole("combobox", { name: "Categoría de compra (UNSPSC)", exact: true })).toHaveValue("14111507");
    await inspect(page, info, "alta");
    await button("Guardar insumo").click();
    await expect(page.getByText("9999999999999999.99 DOP")).toBeVisible();
    await expect(page.getByText("Hojas · A4 / B5", { exact: true })).toBeVisible();
    await button("Editar PAPEL-DEMO").click();
    await expect(name).toHaveValue("Hojas · A4 / B5");
    await page.getByRole("combobox", { name: "Estado del insumo", exact: true }).selectOption("INACTIVO");
    await page.getByLabel("Vigente desde").fill("2027-02-01");
    await button("Guardar insumo").click();
    await expect(page.getByRole("article")).toHaveCount(2);
    await expect(page.getByText(/Revisión 2 INACTIVO/)).toBeVisible();
    await expect(button("Editar PAPEL-DEMO")).toHaveCount(1);
    await page.getByLabel("Vista").selectOption("vigentes");
    await page.getByLabel("Fecha de consulta").fill("2027-01-31");
    await button("Buscar").click();
    await expect(page.getByRole("article")).toHaveCount(1);
    await page.getByLabel("Fecha de consulta").fill("2027-02-01");
    await button("Buscar").click();
    await expect(page.getByText(/No hay insumos/)).toBeVisible();
  });

  test("editar solo el precio mantiene el nombre y la descripción multilínea", async ({ page }) => {
    const button = await open(page);
    await button("Importar archivo").click();
    const content = header + line("MULTI").replace("Cartulina A3,,", '"Papel\r\nA4","Blanco\r\nreciclado",');
    await page.getByLabel("Archivo CSV o XLSX").setInputFiles({
      name: "multilinea.csv", mimeType: "text/csv", buffer: Buffer.from(content),
    });
    await answerExit(page, () => button("Cancelar").click());
    await expect(page.getByLabel("Archivo CSV o XLSX")).toHaveValue(/multilinea\.csv$/);
    const response = page.waitForResponse(r => r.url().includes("/catalogo/insumos?"));
    await button("Validar e importar").click();
    const before = (await (await response).json()).items[0];
    expect(before.nombre).toMatch(/Papel\r?\nA4/);
    await button("Editar MULTI").click();
    await expect(page.getByLabel("Nombre del insumo")).toHaveValue("Papel\nA4");
    await expect(page.getByLabel("Descripción técnica")).toHaveValue("Blanco\nreciclado");
    const unit = page.getByLabel("Unidad de medida");
    await expect(unit).toBeEnabled();
    const originalUnit = await unit.inputValue();
    await unit.selectOption("");
    await button("Guardar para después").click();
    await expect(button("Editar MULTI")).toBeEnabled();
    await page.route("**/catalogo/referencias", route => route.abort(), { times: 1 });
    await button("Editar MULTI").click();
    await expect(page.getByRole("alert")).toContainText("No se pudieron comprobar");
    await button("Eliminar copia de esta sesión").click();
    await page.getByRole("link", { name: "Configuración", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveAccessibleName("Tienes cambios sin guardar");
    await button("Seguir editando").click();
    await button("Reintentar consulta de referencias").click();
    await expect(unit).toBeEnabled();
    await expect(unit).toHaveValue("");
    await unit.selectOption(originalUnit);
    await page.getByLabel("Precio de referencia").fill("10.50");
    const reload = page.waitForResponse(r => r.url().includes("/catalogo/insumos?"));
    await button("Guardar insumo").click();
    expect((await (await reload).json()).items[0]).toMatchObject({
      precioReferencia: "10.50", nombre: before.nombre, descripcionTecnica: before.descripcionTecnica, revision: 2,
    });
  });

  test("archivo inválido, código duplicado, carga atómica y recuperación tras perder la respuesta", async ({ page }, info) => {
    const button = await open(page);
    await button("Importar archivo").click();
    const submit = async (content: string) => {
      await page.getByLabel("Archivo CSV o XLSX").setInputFiles({
        name: "catalogo.csv", mimeType: "text/csv", buffer: Buffer.from(content),
      });
      await button("Validar e importar").click();
    };
    await submit("codigo\nX");
    await expect(page.getByRole("alert")).toContainText("Archivo rechazado");
    await submit(header + line("CAT-DEMO-A") + line("CAT-DEMO-A"));
    await expect(page.getByRole("alert")).toContainText("CODIGO_INSUMO_DUPLICADO");
    await page.setViewportSize({ width: 320, height: 720 });
    await inspect(page, info, "errores");
    await page.route("**/catalogo/importaciones?formato=*", async route => {
      const received = await route.fetch();
      expect(received.status()).toBe(200);
      await route.abort();
    }, { times: 1 });
    await submit(header + line("CAT-DEMO-A") + line("CAT-DEMO-B"));
    await button("Consultar confirmación").click();
    await expect(page.getByText(/2 filas aplicadas/)).toBeVisible();
    await page.getByText("Ver comprobante").click();
    await expect(page.getByText("Fila 2 con código CAT-DEMO-A. Revisión 1")).toBeVisible();
    await expect(page.getByRole("article").filter({ hasText: "CAT-DEMO" })).toHaveCount(2);
    await inspect(page, info, "confirmacion");
  });
});

test("una revisión obsoleta conserva la edición sin reenviar", async ({ page }) => {
  const button = await open(page);
  await button("Editar INS-0001").click();
  await page.getByLabel("Nombre del insumo").fill("Nueva propuesta");
  await page.route("**/catalogo/insumos/INS-0001", route => route.fulfill({
    status: 409, json: { code: "REVISION_OBSOLETA" },
  }));
  await button("Guardar insumo").click();
  await expect(page.getByRole("alert")).toContainText("conflicto");
  await expect(page.getByLabel("Nombre del insumo")).toHaveValue("Nueva propuesta");
  await button("Actualizar lista y descartar cambios").click();
  await expect(page.getByText("Resma de papel", { exact: true })).toBeVisible();
});

test("GAP-03 · alta, selección, baja e historial de referencias", async ({ page, browser }, info) => {
  test.skip(!process.env.PACC_REFERENCIAS, "Usar tests/fixtures/referencias.py");
  const button = await open(page);
  await expect(page.getByRole("combobox", { name: "Filtrar por estado", exact: true })).toHaveValue("");
  await page.setViewportSize({ width: 320, height: 740 });
  await inspect(page, info, "accesos");
  for (const [family, code, name] of [["unspsc", "10101010", "Categoría de compra (UNSPSC)"],
    ["auxiliares", "A.10", "Auxiliares presupuestarios"], ["unidades", "UND", "Unidades de medida"]]) {
    await button(name).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name, exact: true })).toBeFocused();
    await expect(page.getByLabel("Tipo de referencia")).toHaveValue(family);
    if (family === "unspsc") {
      await page.locator(".category-help summary").press("Enter");
      await expect(page.getByText("UNSPSC es un estándar para clasificar productos y servicios.")).toBeVisible();
    }
    await expect(page.getByLabel("Código de referencia")).toHaveAttribute("placeholder", /^Ej\. /);
    await page.getByLabel("Código de referencia").fill(code);
    await page.getByLabel("Nombre de referencia").fill("Referencia " + code);
    await button("Guardar para después").click();
    await button(name).click();
    await button("Eliminar copia de esta sesión").press("Enter");
    await expect(page.getByLabel("Código de referencia")).toHaveValue(code);
    await expect(page.getByLabel("Nombre de referencia")).toHaveValue("Referencia " + code);
    await button("Guardar referencia").click();
    await expect(button("Editar referencia " + code)).toBeEnabled();
    if (family === "unidades") await inspect(page, info, "referencias");
    await button("Volver a insumos").click();
  }
  await button("Nuevo insumo").click();
  await page.getByLabel("Código del insumo").fill("PRUEBA-GAP");
  await page.getByLabel("Nombre del insumo").fill("Insumo de ensayo");
  await page.getByRole("combobox", { name: "Categoría de compra (UNSPSC)", exact: true }).selectOption("10101010");
  await page.getByLabel("Auxiliar presupuestario").selectOption("A.10");
  await page.getByLabel("Unidad de medida").selectOption("UND");
  await page.getByLabel("Precio de referencia").fill("1.00");
  await button("Guardar insumo").click();
  await expect(button("Editar PRUEBA-GAP")).toBeEnabled();
  const other = await browser.newPage({ baseURL: new URL(page.url()).origin });
  const second = await open(other);
  await second("Nuevo insumo").click();
  await other.getByLabel("Nombre del insumo").fill("Borrador de la segunda sesión");
  await other.getByLabel("Unidad de medida").selectOption("UND");
  await button("Categoría de compra (UNSPSC)").click();
  await page.getByLabel("Tipo de referencia").selectOption("unidades");
  await expect(page.getByRole("heading", { name: "Unidades de medida" })).toBeVisible();
  await button("Editar referencia UND").click();
  await expect(page.getByLabel("Nombre de referencia")).toBeFocused();
  await expect(page.getByLabel("Código de referencia")).toHaveAttribute("readonly");
  const nameInput = page.getByLabel("Nombre de referencia");
  await nameInput.clear();
  await page.getByLabel("Estado de la referencia").selectOption("no");
  await button("Guardar para después").click();
  await button("Unidades de medida").click();
  await button("Editar referencia UND").click();
  await expect(nameInput).toHaveValue("");
  await button("Eliminar copia de esta sesión").press("Enter");
  await expect(nameInput).toHaveValue("");
  await page.getByRole("link", { name: "Configuración", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveAccessibleName("Tienes cambios sin guardar");
  await button("Seguir editando").click();
  await expect(page.getByLabel("Estado de la referencia")).toHaveValue("no");
  await nameInput.fill("   ");
  await button("Guardar referencia").click();
  await expect(page.getByRole("alert")).toHaveText("Indica un nombre.");
  await button("Cancelar").click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(button("Editar referencia UND")).toBeFocused();
  await button("Editar referencia UND").click();
  await page.getByRole("combobox", { name: "Estado de la referencia", exact: true }).selectOption("no");
  await button("Guardar referencia").click();
  await expect(page.getByText("Inactiva. Revisión 2")).toBeVisible();
  const renewed = other.waitForResponse(r => r.url().endsWith("/catalogo/referencias"));
  await other.evaluate(() => window.dispatchEvent(new Event("focus")));
  await renewed;
  const unit = other.getByLabel("Unidad de medida");
  await expect(unit.locator('option[value="UND"]')).toHaveCount(0);
  await expect(unit).toHaveValue("");
  await other.route("**/catalogo/referencias", route => route.abort(), { times: 1 });
  await other.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(other.getByRole("alert")).toContainText("No se pudieron comprobar");
  await expect(second("Guardar insumo")).toBeDisabled();
  await second("Reintentar consulta de referencias").click();
  await expect(unit).toBeEnabled();
  await expect(unit.locator("option:checked")).toHaveText(/UND sin vigencia/);
  await other.route("**/catalogo/referencias", route => route.abort(), { times: 1 });
  await other.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(other.getByRole("alert")).toContainText("No se pudieron comprobar");
  await expect(second("Guardar insumo")).toBeDisabled();
  await second("Guardar para después").click();
  await second("Nuevo insumo").click();
  await expect(unit.locator("option:checked")).toHaveText(/UND sin vigencia/);
  await expect(other.getByLabel("Nombre del insumo")).toHaveValue("Borrador de la segunda sesión");
  await second("Cancelar").click();
  await expect(other.getByLabel("Fecha de consulta")).toHaveValue("2027-01-15");
  const updated = other.getByRole("article").filter({ hasText: "PRUEBA-GAP" });
  await expect(other.getByLabel("Vista")).toHaveValue("vigentes");
  await expect(other.getByText("Resma de papel", { exact: true })).toBeVisible();
  await expect(updated).toHaveCount(0);
  await other.getByLabel("Vista").selectOption("historial");
  await second("Buscar").click();
  await expect(updated).toContainText("UND Sin vigencia");
  await other.close();
  await button("Volver a insumos").click();
  await expect(page.getByText("UND Sin vigencia")).toBeVisible();
  const stored = page.getByRole("article").filter({ hasText: "PRUEBA-GAP" });
  await expect(stored).toContainText("Revisión 1 ACTIVO");
  await button("Nuevo insumo").click();
  await expect(page.getByLabel("Unidad de medida")).toBeEnabled();
  await expect(page.getByLabel("Unidad de medida").locator('option[value="UND"]')).toHaveCount(0);
});
