import { expect, test, type Page, type TestInfo } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { access, appearance } from "./support";

test.skip(process.env.PACC_PANEL_DEMO !== "1", "Usar tests/fixtures/panel.py");
const period = (p: Page) => p.getByLabel("Periodo y moneda");
const department = (p: Page) => p.getByRole("combobox", { name: "Departamento", exact: true });
const quarter = (p: Page) => p.getByRole("combobox", { name: "Trimestre", exact: true });
const cut = (p: Page) => p.getByLabel("Corte con zona horaria (opcional)");
const apply = (p: Page) => p.getByRole("button", { name: "Consultar panel", exact: true });
const results = (p: Page) => p.getByRole("heading", { name: "Resultados del panel" });
const values = (p: Page) => p.locator("dl dd strong");

async function enter(page: Page, name: string) {
  await page.goto("/#panel");
  await access(page, name, name, { open: "panel" });
  await expect(results(page)).toBeVisible();
}

async function inspect(page: Page, info: TestInfo, name: string) {
  await page.screenshot({ path: info.outputPath(name + ".png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(audit.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
}

test.describe("FE-07-01 · ESC-043", () => {
  test.describe.configure({ mode: "serial" });

  test("cifras de control, teclado, corte anterior y pago sin plan trimestral", async ({ page }, info) => {
    await enter(page, "otro-director-a");
    await expect(period(page)).toHaveValue(process.env.PACC_PANEL_PERIOD!);
    await expect(period(page).locator("option:checked")).toHaveText(/DOP, \d\d\/\d\d\/\d{4} – \d\d\/\d\d\/\d{4}/);
    await expect(page.locator(".panel-context .reference bdi").first()).toHaveText(process.env.PACC_PANEL_PERIOD!);
    await expect(page.getByText(/Versión publicada/)).toContainText("Versión publicada " + process.env.PACC_PANEL_VERSION);
    await expect(values(page)).toHaveText(["50.06 DOP", "6.00 DOP", "-44.06 DOP", "5.00 DOP", "4", "22.52 DOP",
      "11.99 %", "-88.01 %", "25.00 %", "4.67 días"]);
    const table = page.getByRole("table", { name: /Desglose por trimestre/ });
    await expect(table.getByRole("row").nth(1).getByRole("cell")).toHaveText(
      ["20.02", "4.00", "-16.02", "4.50", "3", "7.50", "19.98 %", "-80.02 %", "33.33 %", "4.67 días"]);
    await expect(table.getByRole("row").nth(2).getByRole("cell")).toHaveText(
      ["30.04", "0.50", "-29.54", "0.50", "1", "15.02", "1.66 %", "-98.34 %", "0.00 %", "No aplica"]);
    await expect(table.getByRole("row").nth(4)).toContainText("Sin datos");
    await expect(page.locator(".panel-totals dt").getByText("Líneas pendientes de iniciar")).toBeVisible();
    const pendingAmount = page.locator(".panel-totals div").filter({ hasText: "Importe pendiente de iniciar" });
    await expect(pendingAmount.locator("strong")).toHaveText("22.52 DOP");
    const explanation = page.getByText("Cómo se calculan los indicadores", { exact: true });
    await expect(pendingAmount.locator("strong")).toHaveAccessibleDescription(/conciliar sus orígenes/);
    await expect(pendingAmount.locator("#meaning-importePendienteInicio")).toHaveAttribute("hidden", "");
    const meaning = page.locator("details.calculation").getByText(/Líneas publicadas sin proceso iniciado al corte/);
    await expect(meaning).toBeHidden();
    await explanation.press("Enter");
    await expect(meaning).toBeVisible();
    await expect(meaning).toContainText("para los filtros y departamentos visibles");
    await expect(meaning).toContainText("independiente del importe por pagar y del permiso para iniciar compras");
    await explanation.press("Space");
    await expect(meaning).toBeHidden();
    await expect(pendingAmount.locator("strong")).toHaveAccessibleDescription(/conciliar sus orígenes/);
    await expect(explanation).toBeFocused();
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await inspect(page, info, "institucion");
    const stamp = await page.locator("time").innerText();
    await page.getByRole("button", { name: "Fijar último corte consultado" }).click();
    await expect(cut(page)).toHaveValue(stamp);
    // La flecha abre el menú nativo en macOS. La búsqueda por texto selecciona T3 desde el teclado.
    await quarter(page).focus();
    await expect(quarter(page)).toBeFocused();
    await page.keyboard.type("T3");
    await expect(quarter(page)).toHaveValue("3");
    await expect(quarter(page).locator("option:checked")).toHaveText("T3");
    await expect(results(page)).toHaveCount(0);
    await page.keyboard.press("Tab");
    await expect(cut(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(results(page)).toBeFocused();
    await expect(page.locator("time")).toHaveText(stamp);
    await expect(values(page)).toHaveText(["0.00 DOP", "1.50 DOP", "1.50 DOP", "0.00 DOP", "0", "0.00 DOP",
      "No aplica", "No aplica", "No aplica", "No aplica"]);
    await quarter(page).selectOption("");
    await cut(page).fill("2026-02-01T12:00:00");
    await expect(apply(page)).toBeDisabled();
    await page.getByRole("button", { name: "Guardar filtros del panel para después" }).press("Enter");
    await page.route("**/api/v1/reportes/opciones", route => route.abort(), { times: 1 });
    await page.reload();
    await page.getByRole("button", { name: "Reintentar consulta" }).click();
    await expect(cut(page)).toHaveValue("2026-02-01T12:00:00");
    await expect(cut(page)).toHaveAttribute("placeholder", "2026-03-31T23:59:59Z");
    await expect(apply(page)).toBeDisabled();
    await expect(results(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Eliminar la copia de filtros del panel" }).click();
    await expect(cut(page)).toHaveValue("2026-02-01T12:00:00");
    await cut(page).fill(process.env.PACC_BEFORE_PAY!);
    await apply(page).click();
    await expect(values(page)).toHaveText(["50.06 DOP", "0.00 DOP", "-50.06 DOP", "11.00 DOP", "4", "22.52 DOP",
      "0.00 %", "-100.00 %", "25.00 %", "4.67 días"]);
  });

  test("departamento sin actividad, periodo USD, consulta interrumpida y recuperación", async ({ page }, info) => {
    await enter(page, "otro-director-a");
    await department(page).selectOption(process.env.PACC_EMPTY_DEPT!);
    await apply(page).click();
    await expect(values(page)).toHaveText(Array(10).fill("Sin datos"));
    await expect(page.getByRole("status")).toContainText("Sin datos");
    await department(page).selectOption("");
    await period(page).selectOption(process.env.PACC_PANEL_USD!);
    await apply(page).click();
    await expect(page.getByText(/Sin publicación al corte/)).toBeVisible();
    await expect(page.getByText(/Ejercicio 9000/)).toContainText("USD");
    await expect(values(page)).toHaveText(Array(10).fill("Sin datos"));
    await period(page).selectOption(process.env.PACC_PANEL_PERIOD!);
    await department(page).selectOption("12");
    await page.route("**/api/v1/reportes/panel?*", r => r.abort(), { times: 1 });
    await apply(page).click();
    await expect(page.getByRole("alert")).toBeFocused();
    await expect(results(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Reintentar consulta" }).click();
    await expect(values(page)).toHaveText(["20.03 DOP", "1.00 DOP", "-19.03 DOP", "3.00 DOP", "0", "0.00 DOP",
      "4.99 %", "-95.01 %", "0.00 %", "7.00 días"]);
    await page.setViewportSize({ width: 320, height: 740 });
    await appearance(page, "dark");
    const mobile = page.getByRole("region", { name: "Desglose por trimestre", exact: true });
    await mobile.locator("summary").first().focus();
    await page.keyboard.press("Enter");
    await expect(mobile.getByText("5.01 DOP", { exact: true })).toBeVisible();
    await inspect(page, info, "departamento-movil");
  });

  test("consultor departamental, cambio de institución y administrador sin acceso", async ({ page }) => {
    await enter(page, "consultor-reportes");
    await expect(department(page)).toBeDisabled();
    await expect(department(page).locator("option")).toHaveCount(1);
    await expect(department(page)).toHaveValue("11");
    await expect(values(page)).toHaveText(["30.03 DOP", "5.00 DOP", "-25.03 DOP", "2.00 DOP", "4", "22.52 DOP",
      "16.65 %", "-83.35 %", "50.00 %", "3.50 días"]);
    await access(page, "autoridad-b", "autoridad-b", { change: true, open: "panel" });
    await expect(values(page)).toHaveText(["2.50 DOP", "2.50 DOP", "0.00 DOP", "0.00 DOP", "0", "0.00 DOP",
      "100.00 %", "0.00 %", "100.00 %", "0.00 días"]);
    await expect(department(page).locator("option[value='11']")).toHaveCount(0);
    await expect(page.getByText("30.03 DOP", { exact: true })).toHaveCount(0);
    await access(page, "admin-a", "ADMIN_A", { change: true, open: "panel" });
    await expect(page.locator("h1")).toHaveText("Acceso denegado");
    await expect(page.getByRole("link", { name: "Panel de ejecución" })).toHaveCount(0);
  });

  test("retirar solo reportes en otra sesión quita las cifras y el menú", async ({ page, browser, baseURL }) => {
    await enter(page, "auditor-reportes");
    const admin = await browser.newPage({ baseURL });
    try {
      await admin.goto("/#usuarios");
      await access(admin, "admin-a", "ADMIN_A", { open: "usuarios" });
      await admin.getByRole("article", { name: "Z auditor-reportes" }).getByRole("button").click();
      await admin.getByRole("button", { name: "Asignar rol y permisos" }).click();
      await admin.getByRole("checkbox", { name: "Consultar reportes" }).uncheck();
      const saved = admin.waitForResponse(r => r.request().method() === "PUT" && r.url().endsWith("/permisos"));
      await admin.getByRole("button", { name: "Guardar permisos" }).click();
      expect((await saved).status()).toBe(200);
      await apply(page).click();
      await expect(page.locator("h1")).toHaveText("Acceso denegado");
      await expect(results(page)).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Panel de ejecución" })).toHaveCount(0);
    } finally { await admin.close(); }
  });
});
