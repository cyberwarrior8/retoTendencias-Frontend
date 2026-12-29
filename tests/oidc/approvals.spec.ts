import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { access, appearance } from "./support";

const ids = process.env.PACC_APPROVAL_IDS?.split(",") ?? [];
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const action = (page: Page) => page.getByRole("combobox", { name: "Acción", exact: true });
const reason = (page: Page) => page.getByRole("textbox", { name: /Motivo obligatorio|Indica el cambio necesario|Comentario opcional/ });
const entry = (page: Page, index: number) => button(page, "Revisar solicitud " + ids[index]);
const endpoint = "**/api/v1/requerimientos/*/acciones";

async function open(page: Page, user: string, key: string) {
  await page.goto("/#bandeja");
  await access(page, user, key, { open: "bandeja" });
  await expect(page.getByRole("heading", { name: "Aprobaciones", exact: true })).toBeVisible();
}

async function inspect(page: Page, info: TestInfo, label: string) {
  await page.screenshot({ path: info.outputPath(label + ".png"), fullPage: true });
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  const report = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(report.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
}

async function choose(page: Page, index: number, intent: string, input = "") {
  await entry(page, index).click();
  await action(page).selectOption(intent);
  if (input) await reason(page).fill(input);
}

async function submit(page: Page) {
  await button(page, "Revisar decisión").click();
  await button(page, "Confirmar decisión").click();
}

async function confirmed(page: Page, index: number, expected: string) {
  await expect(page.locator(".decision-result")).toContainText(expected);
  await expect(page.locator(".decision-result")).toContainText(ids[index]);
  await expect(button(page, "Actualizar bandeja")).toBeEnabled();
  await expect(entry(page, index)).toHaveCount(0);
}

test.describe("FE-05-02 · bandejas sobre un corte sintético", () => {
  test.skip(ids.length !== 5, "Ejecutar tests/run_approvals.py en una base temporal");
  test.describe.configure({ mode: "serial" });

  test("ESC-003 · otra unidad no recibe expedientes ni operaciones", async ({ page }) => {
    await open(page, "director-departamento-12", "AREA_12_DEMO");
    await expect(page.getByText("D2 - Departamento A2", { exact: true })).toBeVisible();
    await expect(page.getByText("No hay solicitudes pendientes en tu ámbito.")).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(0);
  });

  test("director · aprobación sin motivo, observación, rechazo y recuperación de respuesta", async ({ page }, info) => {
    // La consulta inicial representa un periodo suspendido. Al volver al primer plano
    // llega el estado abierto del servidor para la misma revisión, sin reabrir el panel.
    const queue = "**/api/v1/requerimientos/en-revision";
    async function suspend() {
      await page.route(queue, async route => {
        const response = await route.fetch();
        const rows = await response.json();
        for (const row of rows) row.estadoPeriodo = "suspendido";
        await route.fulfill({ response, json: rows });
      });
    }
    async function resume() {
      await page.unroute(queue);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    }
    await suspend();
    await open(page, "director-a", "AREA_DEMO");
    await expect(page.getByText("5 solicitudes pendientes")).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Departamento", exact: true })).toHaveCount(0);
    const year = page.getByRole("combobox", { name: "Ejercicio fiscal", exact: true });
    const period = page.getByRole("combobox", { name: "Periodo", exact: true });
    await year.selectOption({ index: 1 });
    const [selected] = await period.selectOption({ index: 1 });
    await expect(period.locator("option:checked")).toContainText(/\d\d\/\d\d\/\d{4}/);
    await entry(page, 0).click();
    await expect(page.locator(".approval-detail")).toContainText("Periodo suspendido. Solo consulta.");
    await expect(page.locator(".approval-overview")).toBeVisible();
    await expect(action(page)).toHaveCount(0);
    await resume();
    await action(page).selectOption("AprobarArea");
    await expect(action(page).locator("option")).toHaveText(["Selecciona una acción", "Aprobar", "Solicitar cambios", "Rechazar"]);
    await expect(page.locator(".review-lines dd")).toHaveText(["5.01 DOP", "15.02 DOP", "0.00 DOP", "0.00 DOP"]);
    await expect(page.locator(".approval-overview")).toContainText("En revisión. Revisión 3");
    await inspect(page, info, "area");
    let posts = 0;
    let lookups = 0;
    await page.route(endpoint + "/*", async route => { lookups++; await route.continue(); });
    await page.route(endpoint, async route => {
      posts++;
      expect((await route.fetch()).status()).toBe(200);
      await route.abort();
    }, { times: 1 });
    await submit(page);
    await confirmed(page, 0, "Aprobado por el área. Revisión 4 por 20.03 DOP");
    expect([posts, lookups]).toEqual([1, 1]);
    await expect(period).toHaveValue(selected);
    await expect(page.getByText("4 solicitudes pendientes")).toBeVisible();

    for (const i of [1, 2]) {
      await choose(page, i, "AprobarArea");
      await submit(page);
      await confirmed(page, i, "Revisión 4");
    }
    await choose(page, 3, "Observar", "Revisar el trimestre");
    await page.getByLabel("¿Qué debe corregirse?").selectOption("cantidad");
    await page.getByLabel("Línea afectada").selectOption("1");
    await page.getByLabel("Trimestre afectado").selectOption("3");
    await button(page, "Guardar para después").click();
    await entry(page, 3).click();
    await expect(action(page)).toHaveValue("Observar");
    await expect(reason(page)).toHaveValue("Revisar el trimestre");
    await expect(page.getByLabel("Línea afectada")).toHaveValue("1");
    await expect(page.getByLabel("Trimestre afectado")).toHaveValue("3");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await reason(page).fill("    ");
    await button(page, "Revisar decisión").click();
    await expect(reason(page)).toBeFocused();
    await expect(reason(page)).toHaveAccessibleDescription("Escribe el motivo de la decisión.");
    await reason(page).selectText();
    await reason(page).pressSequentially("Revise el material");
    await expect(reason(page)).toBeFocused();
    await page.getByLabel("¿Qué debe corregirse?").selectOption("cabecera");
    page.once("dialog", dialog => dialog.dismiss());
    await page.getByRole("link", { name: "Periodos", exact: true }).click();
    await expect(page).toHaveURL(/#bandeja$/);
    await expect(reason(page)).toHaveValue("Revise el material");
    await suspend();
    await page.route(endpoint, route => route.fulfill({
      status: 409, json: { code: "PERIODO_NO_DISPONIBLE" },
    }), { times: 1 });
    await submit(page);
    await expect(page.locator(".approval-previous")).toContainText("Revise el material");
    await expect(page.locator(".approval-previous")).toContainText("Cabecera");
    await expect(action(page)).toHaveCount(0);
    await resume();
    await expect(reason(page)).toHaveValue("Revise el material");
    await expect(page.getByLabel("¿Qué debe corregirse?")).toHaveValue("cabecera");
    await submit(page);
    await confirmed(page, 3, "Observado");
    await choose(page, 4, "Rechazar", "Fuera del programa");
    await submit(page);
    await confirmed(page, 4, "Rechazado");
  });

  test("REV-11/12 · filtros combinados, recarga y cambio de ámbito", async ({ page }, info) => {
    // Ampliar únicamente la lectura con otra unidad y otra ventana.
    // El expediente que se abre y el resto de las decisiones pertenecen al ensayo real.
    const path = "**/api/v1/requerimientos/aprobados-area";
    await page.route(path, async route => {
      const response = await route.fetch();
      const rows = await response.json();
      const base = rows.find((row: { requerimientoId: string }) => row.requerimientoId === ids[0]);
      const extra = { ...base, requerimientoId: "OTRA-UNIDAD", departamentoId: 12,
        contexto: { ...base.contexto, departamento: "D2 - Departamento A2" } };
      const future = { ...extra, requerimientoId: "ANTICIPADO", anio: base.anio + 1, periodoId: 987654,
        contexto: { ...extra.contexto, desde: base.anio + "-11-01", hasta: base.anio + "-12-15" } };
      await route.fulfill({ response, json: [...rows, extra, future] });
    });
    await open(page, "presupuesto-a", "BUDGET_DEMO");
    await expect(page.getByText("5 solicitudes pendientes")).toBeVisible();
    const year = page.getByRole("combobox", { name: "Ejercicio fiscal", exact: true });
    const period = page.getByRole("combobox", { name: "Periodo", exact: true });
    const unit = page.getByRole("combobox", { name: "Departamento", exact: true });
    const text = page.getByRole("searchbox");
    await unit.selectOption("12");
    await expect(page.getByText("2 solicitudes pendientes")).toBeVisible();
    await year.selectOption({ index: 1 });
    await expect(period.locator("option")).toHaveCount(2);
    await period.selectOption("987654");
    await expect(period.locator("option:checked")).toContainText("15/12/");
    await expect(page.getByRole("article")).toContainText("ANTICIPADO");
    await text.fill(ids[0]);
    await expect(page.getByText(/No hay coincidencias/)).toBeVisible();
    await page.setViewportSize({ width: 320, height: 760 });
    await inspect(page, info, "aprobaciones-filtros-320");
    const [chosenYear] = await year.selectOption({ index: 2 });
    await expect(period).toHaveValue("");
    await expect(period.locator('option[value="987654"]')).toHaveCount(0);
    const [chosenPeriod] = await period.selectOption({ index: 1 });
    await unit.selectOption("11");
    await expect(page.getByRole("article")).toHaveCount(1);
    await button(page, "Guardar búsqueda de aprobaciones para después").click();
    await page.reload();
    await expect(entry(page, 0)).toBeVisible();
    await entry(page, 0).click();
    await button(page, "Volver a la bandeja").click();
    await expect(entry(page, 0)).toBeVisible();
    await expect(year).toHaveValue(chosenYear);
    await expect(period).toHaveValue(chosenPeriod);
    await expect(unit).toHaveValue("11");
    await expect(text).toHaveValue(ids[0]);
    await button(page, "Limpiar filtros").press("Enter");
    await expect(text).toBeFocused();
    await expect(page.getByRole("article")).toHaveCount(5);
    await page.setViewportSize({ width: 1280, height: 820 });
    await unit.selectOption("12");
    await inspect(page, info, "aprobaciones-filtros");
    await page.unroute(path);
    await button(page, "Actualizar bandeja").click();
    await expect(page.getByText("3 solicitudes pendientes")).toBeVisible();
    await expect(unit).toHaveCount(0);
    await text.fill(ids[1]);
    await access(page, "director-departamento-12", "AREA_12_DEMO", { change: true, open: "bandeja" });
    await expect(page.getByText("No hay solicitudes pendientes en tu ámbito.")).toBeVisible();
    await expect(text).toHaveValue("");
    await expect(year.locator("option")).toHaveCount(1);
    await expect(period.locator("option")).toHaveCount(1);
    await expect(unit).toHaveCount(0);
    await access(page, "planificador-b", "USER_B", { change: true });
    await expect(page.locator("header")).toContainText("Institución B");
    await expect(page.getByRole("link", { name: "Aprobaciones", exact: true })).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText(ids[0]);
  });

  test("ESC-021/023/024 · dos aprobadores, saldo consumido y reintento idéntico", async ({ page, browser }, info) => {
    await open(page, "presupuesto-a", "BUDGET_DEMO");
    await expect(page.getByText("3 solicitudes pendientes")).toBeVisible();
    const context = await browser.newContext({ baseURL: new URL(page.url()).origin });
    const other = await context.newPage();
    try {
      await open(other, "otro-director-a", "SECOND_DEMO");
      await choose(other, 0, "Rechazar", "Propuesta de otro revisor");
      await choose(page, 0, "AprobarPresupuesto", "Monto conforme");
      await expect(action(page).locator("option")).toHaveText(["Selecciona una acción", "Aprobar", "Solicitar cambios", "Rechazar"]);
      await expect(page.locator(".approval-overview")).toContainText("Aprobado por el área. Revisión 4");
      await submit(page);
      await confirmed(page, 0, "Reserva confirmada");
      await submit(other);
      await expect(other.getByRole("alert")).toContainText("Tu propuesta no se aplicó");
      await expect(other.locator(".approval-overview")).toContainText("Aprobado por Presupuesto. Revisión 5");
      await expect(other.locator(".approval-previous")).toContainText("Propuesta de otro revisor");
      await expect(other.locator(".review-history")).toContainText("Monto conforme");
      await expect(action(other)).toHaveCount(0);
      await inspect(other, info, "conflicto");
    } finally { await context.close(); }

    await page.setViewportSize({ width: 320, height: 740 });
    await appearance(page, "dark");
    await choose(page, 1, "AprobarPresupuesto", "Sujeto a saldo");
    await submit(page);
    await expect(page.getByRole("alert")).toContainText("Saldo insuficiente en el nivel PROYECTO");
    await expect(reason(page)).toHaveValue("Sujeto a saldo");
    await expect(page.locator(".approval-overview")).toContainText("Revisión 4");
    await inspect(page, info, "saldo");
    page.once("dialog", dialog => dialog.accept());
    await button(page, "Volver a la bandeja").click();
    await expect(entry(page, 1)).toBeVisible();

    await choose(page, 1, "Observar", "Aclare la cantidad");
    await page.getByLabel("¿Qué debe corregirse?").selectOption("cantidad");
    await button(page, "Revisar decisión").click();
    await expect(page.getByLabel("Línea afectada")).toBeFocused();
    await page.getByLabel("Línea afectada").selectOption("1");
    await button(page, "Revisar decisión").click();
    await expect(page.getByLabel("Trimestre afectado")).toBeFocused();
    await page.getByLabel("Trimestre afectado").selectOption("3");
    await reason(page).fill("🚩".repeat(1001));
    await button(page, "Revisar decisión").click();
    await expect(reason(page)).toHaveAccessibleDescription(/1 000/);
    await expect(page.getByLabel("Trimestre afectado")).toHaveValue("3");
    await reason(page).selectText();
    await reason(page).pressSequentially("Aclare la cantidad");
    await expect(reason(page)).toBeFocused();
    await expect(reason(page)).toHaveValue("Aclare la cantidad");
    await button(page, "Revisar decisión").click();
    await expect(page.getByRole("dialog")).toContainText("Línea 1, cantidad del T3");
    await button(page, "Cancelar").click();
    await inspect(page, info, "ubicacion-movil");
    const sent: string[] = [];
    await page.route(endpoint, async route => {
      sent.push(route.request().postData()!);
      if (sent.length === 1) await route.abort();
      else await route.continue();
    });
    await submit(page);
    await expect(page.getByRole("alert")).toContainText("Aún no hay recibo visible");
    await expect(reason(page)).toBeDisabled();
    await button(page, "Reintentar la misma operación").click();
    await confirmed(page, 1, "Observado");
    expect(sent).toHaveLength(2);
    expect(sent[0]).toEqual(sent[1]);
    await choose(page, 2, "Rechazar", "Financiamiento incompatible");
    await submit(page);
    await confirmed(page, 2, "Rechazado");
    await expect(page.getByText("No hay solicitudes pendientes en tu ámbito.")).toBeVisible();
  });
});
