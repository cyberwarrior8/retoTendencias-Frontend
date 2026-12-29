import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Dialog, type Page, type TestInfo } from "@playwright/test";
import { access, appearance } from "./support";

const endpoint = "**/api/v1/requerimientos";
const options = endpoint + "/opciones";

async function inspect(page: Page, info: TestInfo, name: string) {
  await page.screenshot({ path: info.outputPath(name + ".png"), fullPage: true });
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(result.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
}

async function open(page: Page, b = false) {
  await page.goto(test.info().project.use.baseURL + "/#requerimientos");
  await access(page, b ? "planificador-b" : "planificador-a", b ? "USER_B" : "USER_A", { open: "requerimientos" });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const select = (name: string) => page.getByRole("combobox", { name, exact: true });
  await expect(button("Actualizar lista")).toBeEnabled();
  return { button, select, save: button("Guardar borrador"), notice: page.getByRole("status"), error: page.getByRole("alert") };
}

test("la consulta de borradores no solicita opciones de escritura", async ({ page }) => {
  let writes = 0;
  page.on("request", request => {
    if (request.url().endsWith("/requerimientos/opciones")) writes++;
  });
  await page.route("**/api/v1/sesion", async route => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), rol: "consultor",
      permisos: ["sesion.consultar", "requerimientos.consultar"] } });
  });
  const { button } = await open(page, true);
  await expect(page.getByText(/Solo consulta/)).toBeVisible();
  await expect(button("Nuevo requerimiento")).toHaveCount(0);
  await expect(button("En revisión")).toHaveCount(0);
  await expect(button("Abrir borrador")).toHaveCount(0);
  expect(writes).toBe(0);
});

test.describe("Cabeceras en una base desechable", () => {
  test.skip(process.env.PACC_CABECERA_DEMO !== "1", "Aplicar cabeceras.sql y reparto.sql en una base nueva");

  test("13 · una consulta sin cambios permite abrir Configuración sin confirmar un descarte", async ({ page }) => {
    const ui = await open(page);
    await ui.button("Nuevo requerimiento").click();
    await expect(ui.button("Actualizar opciones")).toBeEnabled();
    let release!: () => void;
    const wait = new Promise<void>(done => { release = done; });
    await page.route(options, async route => {
      await wait;
      await route.continue();
    }, { times: 1 });
    try {
      await ui.button("Actualizar opciones").click();
      await expect(ui.notice).toHaveText("Esperando respuesta…");
      await page.getByRole("link", { name: "Configuración", exact: true }).click();
      await expect(page.locator("h1")).toHaveText("Configuración");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    } finally { release(); }
  });

  test("un único borrador al completar un año y un periodo sin copias anteriores", async ({ page }) => {
    const ui = await open(page);
    await page.route(options, async route => {
      const response = await route.fetch();
      const refs = await response.json();
      const next = refs.periodos[0].anio + 1;
      refs.periodos.push({ ejercicioId: 991, periodoId: 992, anio: next, moneda: "DOP",
        desde: next + "-01-01", hasta: next + "-12-31" });
      await route.fulfill({ response, json: refs });
    });
    const area = ui.select("Área");
    const year = ui.select("Ejercicio fiscal");
    const period = ui.select("Periodo");
    await ui.button("Nuevo requerimiento").click();
    await expect(year).toHaveValue("");
    await area.selectOption("15");
    await ui.button("Guardar para después").click();
    await ui.button("Nuevo requerimiento").click();
    await expect(area).toHaveValue("15");
    await year.selectOption("991");
    await expect(period).toHaveValue("992");
    await period.selectOption("");
    await period.selectOption("992");
    await ui.button("Guardar para después").click();
    await ui.button("Nuevo requerimiento").click();
    await expect(area).toHaveValue("15");
    await expect(period).toHaveValue("992");
    await year.selectOption({ index: 1 });
    await period.selectOption({ index: 1 });
    await expect(area).toHaveValue("15");
    await year.selectOption("991");
    await period.selectOption("992");
    const unexpected: string[] = [];
    const record = async (dialog: Dialog) => {
      unexpected.push(dialog.message());
      await dialog.dismiss();
    };
    page.on("dialog", record);
    await ui.button("Volver a borradores").click();
    page.off("dialog", record);
    expect(unexpected).toEqual([]);
    await ui.button("Nuevo requerimiento").click();
    await ui.button("Eliminar copia de esta sesión").click();
    page.once("dialog", prompt => prompt.accept());
    await ui.button("Volver a borradores").click();
    await ui.button("Nuevo requerimiento").click();
    await expect(area).toHaveValue("");
    await expect(year).toHaveValue("");
    await expect(ui.button("Eliminar copia de esta sesión")).toHaveCount(0);
  });

  test("REV-09 · al vencer la captura no se traslada la propuesta a otro ejercicio", async ({ page }) => {
    const ui = await open(page);
    let count = 2;
    await page.route(options, async route => {
      const response = await route.fetch();
      const refs = await response.json();
      const year = refs.periodos[0].anio;
      for (let i = 0; i < count; i++) refs.periodos.push({
        ejercicioId: 991, periodoId: 992 + i, anio: year + 1, moneda: "DOP",
        desde: year + "-11-01", hasta: year + "-12-" + (15 + i),
      });
      await route.fulfill({ response, json: refs });
    });
    await ui.button("Nuevo requerimiento").click();
    const year = ui.select("Ejercicio fiscal");
    const period = ui.select("Periodo");
    await year.selectOption("991");
    await expect(period).toHaveValue("");
    await expect(period.locator("option")).toHaveCount(3);
    await period.selectOption("993");
    await expect(period.locator("option:checked")).toContainText("16");
    await ui.select("Área").selectOption("15");
    await page.route(options, route => route.abort(), { times: 1 });
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(ui.error).toContainText("No se pudo verificar el calendario");
    await expect(page.getByText(/El periodo ya no admite captura/)).toHaveCount(0);
    await expect(ui.save).toBeDisabled();
    await expect(period.locator("option:checked")).toContainText("16");
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(ui.save).toBeEnabled();
    await expect(ui.error).toHaveCount(0);
    await expect(period).toHaveValue("993");
    await expect(ui.select("Área")).toHaveValue("15");
    count = 0;
    await ui.button("Actualizar opciones").click();
    await expect(ui.error).toContainText("El periodo ya no admite captura");
    await expect(ui.save).toBeDisabled();
    await expect(year).toHaveValue("991");
    await expect(period).toHaveValue("993");
    await expect(ui.select("Área")).toHaveValue("15");
    count = 1;
    await ui.button("Actualizar opciones").click();
    await expect(period.locator('option[value="992"]')).toHaveCount(1);
    await expect(ui.save).toBeDisabled();
    await period.selectOption("992");
    await expect(ui.save).toBeEnabled();
    await expect(period.locator("option:checked")).toContainText("15");
  });

  test("RF-008 · dependencias, validación, recarga y conflicto entre sesiones", async ({ page, browser }, info) => {
    const ui = await open(page);
    await expect(page.getByText("Aún no hay borradores en tu ámbito.")).toBeVisible();
    await page.route(options, async route => {
      const response = await route.fetch();
      const refs = await response.json();
      // Simulamos otra ventana simultánea para comprobar el cambio de ejercicio.
      const next = refs.periodos[0].anio + 1;
      refs.periodos.push({ ejercicioId: 991, periodoId: 992, anio: next, moneda: "DOP",
        desde: next + "-01-01", hasta: next + "-12-31" });
      await route.fulfill({ response, json: refs });
    }, { times: 1 });
    await ui.button("Nuevo requerimiento").click();
    await ui.save.click();
    const year = ui.select("Ejercicio fiscal");
    const period = ui.select("Periodo");
    const project = ui.select("Proyecto");
    const area = ui.select("Área");
    const fund = ui.select("Fuente");
    const owner = ui.select("Responsable");
    await expect(year).toBeFocused();
    await expect(year).toHaveAccessibleDescription("Selecciona un valor. Selecciona el ejercicio fiscal.");
    await expect(period).toHaveAccessibleDescription(/periodo abierto/);
    await expect(year).toHaveValue("");
    await expect(period).toHaveValue("");
    await year.selectOption({ index: 1 });
    const annual = await year.inputValue();
    for (const field of [period, project, fund, area, owner]) await field.selectOption({ index: 1 });
    const responsible = await owner.inputValue();
    const selectedProject = await project.inputValue();
    await year.selectOption("991");
    await expect(period).toHaveValue("992");
    for (const field of [project, fund]) await expect(field).toHaveValue("");
    await expect(area).toHaveValue("15");
    await expect(owner).toHaveValue(responsible);
    await year.selectOption(annual);
    for (const field of [period, project, fund]) await field.selectOption({ index: 1 });
    const selectedFund = await fund.inputValue();
    const selectedPeriod = await period.inputValue();
    await ui.button("Guardar para después").click();
    await expect(page.getByText("Aún no hay borradores en tu ámbito.")).toBeVisible();
    await ui.button("Nuevo requerimiento").click();
    await expect(year).toHaveValue(annual);
    await expect(period).toHaveValue(selectedPeriod);
    await expect(fund).toHaveValue(selectedFund);
    await expect(owner).toHaveValue(responsible);
    await expect(page.locator('[id^="draft-"][id$="-hint"]:visible')).toHaveCount(0);

    await page.setViewportSize({ width: 320, height: 720 });
    await page.route(endpoint, async route => {
      await route.continue({ postData: JSON.stringify({ ...route.request().postDataJSON(), areaId: 999999 }) });
    }, { times: 1 });
    await ui.save.click();
    await expect(area).toBeFocused();
    await expect(area).toHaveAttribute("aria-invalid", "true");
    await expect(area).toHaveAccessibleDescription(/vigencia/);
    await expect(area).toHaveValue("15");
    await expect(project).toHaveValue(selectedProject);
    await inspect(page, info, "error-area");
    await page.keyboard.press("Tab");
    await expect(owner).toBeFocused();
    await ui.save.click();
    await expect(ui.notice).toContainText("Revisión 1");
    await expect(year).toBeDisabled();
    await expect(page.getByText(/0.00 DOP/)).toBeVisible();
    await ui.button("Volver a borradores").click();
    await page.reload();
    const draftRow = page.locator(".draft-row");
    await expect(draftRow.locator("strong").first()).toContainText("D1 - Departamento A1");
    const fullId = (await draftRow.locator(".reference bdi").first().textContent())!;
    expect(fullId).toMatch(/^[0-9a-f-]{36}$/);
    await expect(draftRow).not.toContainText("undefined");
    await draftRow.locator(".support-refs summary").press("Enter");
    await expect(draftRow.getByRole("button", { name: "Copiar Responsable" })).toBeVisible();
    const search = page.getByRole("searchbox", { name: "Buscar borradores" });
    await search.fill("Departamento A1");
    await expect(draftRow).toBeVisible();
    await search.fill(fullId + "0");
    await expect(draftRow).toHaveCount(0);
    await search.fill(fullId);
    await ui.button("En revisión").press("Enter");
    await expect(page.getByText("No hay envíos en revisión en tu ámbito.")).toBeVisible();
    await expect(ui.button("En revisión")).toHaveAttribute("aria-pressed", "true");
    await ui.button("Borradores").press("Enter");
    await expect(search).toHaveValue(fullId);
    await ui.button("Abrir borrador").click();
    await expect(area).toHaveValue("15");
    await expect(owner).toHaveValue(responsible);
    await expect(fund).toHaveValue(selectedFund);
    await expect(project).toHaveValue(selectedProject);
    await appearance(page, "dark");
    await inspect(page, info, "edicion-movil");
    await project.selectOption("");
    await page.route(options, route => route.abort(), { times: 1 });
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(ui.error).toContainText("No se pudo verificar el calendario");
    await expect(ui.save).toHaveCount(0);
    const cancel = page.waitForEvent("dialog").then(async prompt => {
      await prompt.dismiss();
      return prompt.message();
    });
    await ui.button("Volver a borradores").click();
    expect(await cancel).toContain("cambios de cabecera");
    await ui.button("Guardar para después").click();
    await ui.button("Abrir borrador").click();
    await expect(project).toHaveValue("");
    await expect(ui.button("Eliminar copia de esta sesión")).toBeVisible();
    await project.selectOption(selectedProject);
    await fund.selectOption(selectedFund);
    await ui.button("Eliminar copia de esta sesión").click();
    await expect(project).toHaveValue(selectedProject);

    const context = await browser.newContext();
    try {
      const other = await context.newPage();
      const second = await open(other);
      await second.button("Abrir borrador").click();
      await second.select("Fuente").selectOption("");
      await area.selectOption("");
      await ui.save.click();
      await expect(ui.notice).toContainText("Revisión 2");
      const change = other.waitForResponse(r => r.url().endsWith("/cabecera"));
      await second.save.click();
      expect((await change).status()).toBe(409);
      await expect(second.error).toContainText("Otra sesión");
      await expect(second.error).toBeFocused();
      await expect(second.select("Fuente")).toHaveValue("");
      await expect(second.save).toHaveCount(0);
      await inspect(other, info, "conflicto");
      await second.button("Conservar mis cambios").click();
      await expect(second.select("Área")).toHaveValue("");
      await expect(second.select("Fuente")).toHaveValue("");
      await second.save.click();
      await expect(second.notice).toContainText("Revisión 3");
      await inspect(other, info, "cabecera");
      await second.button("Volver a borradores").click();
      await expect(other.getByRole("article")).toHaveCount(1);
    } finally { await context.close(); }
  });

  test("ESC-048 · un corte previo y otro tras confirmar conservan la intención y recuperan la última revisión", async ({ page, browser }, info) => {
    const ui = await open(page, true);
    await expect(page.getByText("Aún no hay borradores en tu ámbito.")).toBeVisible();
    await ui.button("Nuevo requerimiento").click();
    await ui.select("Proyecto").selectOption({ index: 1 });
    const project = await ui.select("Proyecto").inputValue();
    const sent: string[] = [];
    await page.route(endpoint, async route => {
      sent.push(route.request().postData()!);
      if (sent.length === 2) {
        const response = await route.fetch();
        expect(response.status()).toBe(201);
        // La confirmación de la operación ya será histórica cuando se recupere.
        const context = await browser.newContext();
        try {
          const second = await open(await context.newPage(), true);
          await second.button("Abrir borrador").click();
          await second.select("Proyecto").selectOption("");
          await second.save.click();
          await expect(second.notice).toContainText("Revisión 2");
        } finally { await context.close(); }
      }
      await route.abort();
    }, { times: 2 });
    await page.setViewportSize({ width: 320, height: 720 });
    await ui.save.click();
    await expect(ui.error).toContainText("aún no aparece");
    await expect(ui.error).toBeFocused();
    await expect(ui.select("Proyecto")).toHaveValue(project);
    await inspect(page, info, "interrupcion");
    const confirmation = page.waitForResponse(r => r.url().includes("/requerimientos/operaciones/"));
    const detail = page.waitForResponse(r => /\/requerimientos\/[\da-f-]{36}$/.test(r.url()));
    await ui.button("Reintentar el mismo envío").click();
    expect((await confirmation).status()).toBe(200);
    expect((await detail).status()).toBe(200);
    await expect(ui.notice).toContainText("vigente la revisión 2");
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    await expect(ui.select("Proyecto")).toHaveValue("");
    await ui.button("Volver a borradores").click();
    await expect(page.getByRole("article")).toHaveCount(1);
  });

  test("ESC-014 · la suspensión desde administración impide guardar sin perder la propuesta", async ({ page, browser }) => {
    const ui = await open(page);
    const total = await page.getByRole("article").count();
    await ui.button("Nuevo requerimiento").click();
    await ui.select("Proyecto").selectOption({ index: 1 });
    const project = await ui.select("Proyecto").inputValue();
    await ui.button("Guardar para después").click();
    await expect(ui.button("Actualizar lista")).toBeEnabled();
    await page.getByRole("link", { name: "Periodos" }).click();
    await ui.button("Ver en requerimientos").click();
    await ui.button("Nuevo requerimiento").click();
    await expect(ui.select("Proyecto")).toHaveValue(project);
    const windowId = await ui.select("Periodo").inputValue();
    await ui.select("Periodo").selectOption("");
    await ui.select("Proyecto").selectOption("");
    await ui.button("Guardar para después").click();
    await expect(ui.button("Actualizar lista")).toBeEnabled();
    await page.reload();
    await ui.button("Nuevo requerimiento").click();
    await expect(ui.select("Periodo")).toHaveValue("");
    await ui.select("Periodo").selectOption(windowId);
    await expect(ui.select("Proyecto")).toHaveValue(project);
    await ui.button("Eliminar copia de esta sesión").click();
    await ui.select("Periodo").selectOption("");
    await expect(ui.select("Proyecto")).toHaveValue("");
    await expect(ui.button("Eliminar copia de esta sesión")).toBeVisible();
    await ui.select("Periodo").selectOption(windowId);
    await expect(ui.select("Proyecto")).toHaveValue(project);
    await expect(ui.button("Eliminar copia de esta sesión")).toHaveCount(0);
    const context = await browser.newContext();
    try {
      const admin = await context.newPage();
      await admin.goto(test.info().project.use.baseURL + "/#periodos");
      await access(admin, "admin-a", "ADMIN_A", { open: "periodos" });
      await admin.getByRole("button", { name: "Suspender", exact: true }).click();
      await admin.getByLabel("Motivo del cambio").fill("Verificación temporal");
      await admin.getByRole("button", { name: "Confirmar" }).click();
      await expect(admin.getByRole("article")).toContainText("Suspendido");
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await expect(page.getByText(/El periodo ya no admite captura/)).toBeVisible();
      await expect(ui.save).toBeDisabled();
      await expect(ui.select("Proyecto")).toHaveValue(project);
      await ui.button("Actualizar opciones").click();
      await expect(ui.save).toBeDisabled();
      await expect(ui.select("Proyecto")).toHaveValue(project);
      page.once("dialog", prompt => prompt.accept());
      await ui.button("Volver a borradores").click();
      await expect(ui.button("Actualizar lista")).toBeEnabled();
      await expect(page.getByRole("article")).toHaveCount(total);
    } finally { await context.close(); }
  });

  test("un cambio a consultor en otra sesión retira la edición y mantiene la lista", async ({ page, browser }) => {
    const ui = await open(page);
    await expect(ui.button("Nuevo requerimiento")).toBeEnabled();
    let requests = 0;
    page.on("request", request => {
      if (request.url().endsWith("/requerimientos/opciones")) requests++;
    });
    const context = await browser.newContext();
    try {
      const admin = await context.newPage();
      await admin.goto(test.info().project.use.baseURL + "/#usuarios");
      await access(admin, "admin-a", "ADMIN_A", { open: "usuarios" });
      await admin.getByRole("article").filter({ has: admin.getByText("planificador-a@example.invalid", { exact: true }) })
        .getByRole("button").click();
      await admin.getByRole("button", { name: "Asignar rol y permisos" }).click();
      await admin.getByRole("combobox", { name: "Rol", exact: true }).selectOption("consultor");
      await admin.getByRole("checkbox", { name: "Consultar requerimientos" }).check();
      await admin.getByRole("button", { name: "Guardar permisos" }).click();
      await expect(admin.locator("dl")).toContainText("Consultor");
      await ui.button("Actualizar lista").click();
      await expect(page.locator("header")).toContainText("consultor");
      await expect(ui.button("Actualizar lista")).toBeEnabled();
      await expect(page.getByText(/Solo consulta/)).toBeVisible();
      await expect(ui.button("Nuevo requerimiento")).toHaveCount(0);
      await expect(ui.button("Abrir borrador")).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Mis requerimientos" })).toBeVisible();
      expect(requests).toBe(0);
    } finally { await context.close(); }
  });
});
