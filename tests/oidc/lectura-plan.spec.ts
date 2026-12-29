import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { access } from "./support";

const pending = process.env.PACC_LECTURA_BORRADOR!;
const approved = process.env.PACC_LECTURA_APROBADA!;
const source = process.env.PACC_LECTURA_LINEA!;

test.skip(!pending || !approved || !source, "Usar consolidacion.py con --lectura");
test.use({ hasTouch: true });

test("REV-13 · tres resmas en T2 y una solicitud sin enviar", async ({ page, browser }, info) => {
  await page.goto("/#requerimientos");
  await access(page, "planificador-a", "USER_A", { open: "requerimientos" });
  const draft = page.locator(".draft-row").filter({ hasText: pending });
  await expect(draft.locator(".draft-amount strong")).toHaveText("900.00 DOP");
  await expect(draft).toContainText("Área AR1");
  await expect(draft).toContainText("Responsable Z director-a");
  await draft.locator(".support-refs > summary").press("Enter");
  await expect(draft.getByRole("button", { name: "Copiar Requerimiento" })).toBeVisible();
  await draft.getByRole("button", { name: "Detalle trimestral" }).click();
  await expect(page.locator("fieldset .line-codes dd")).toHaveText([
    "Papel (14111507)", "Resma (RES)", "Útiles (211101)", "1",
  ]);

  const context = await browser.newContext({ baseURL: new URL(page.url()).origin, hasTouch: true });
  const admin = await context.newPage();
  try {
    await admin.goto("/#consolidacion");
    await access(admin, "admin-a", "ADMIN_A", { open: "consolidacion" });
    const year = admin.getByRole("combobox", { name: "Ejercicio fiscal" });
    await year.selectOption({ label: process.env.PACC_LECTURA_ANIO + " DOP" });
    const preview = admin.getByRole("region", { name: "Vista previa" });
    await expect(preview.locator(".plan-metrics dd")).toHaveText(["37.50 DOP", "1 de 2", "1", "1"]);
    await expect(preview).toContainText("ejercicio " + process.env.PACC_LECTURA_ANIO);
    const omitted = preview.locator(".plan-rows li").filter({ hasText: pending });
    await expect(omitted).toContainText("La solicitud aún no se ha enviado a revisión.");
    await expect(preview).not.toContainText("900.00");
    await admin.getByRole("button", { name: "Generar consolidado" }).click();
    const result = admin.getByRole("region", { name: "Versión consolidada" });
    await expect(result.locator(".plan-metrics dd")).toHaveText(["37.50 DOP", "1", "1", "1"]);
    await expect(result).not.toContainText("900.00");
    const excluded = result.locator("ul li").filter({ hasText: pending });
    await expect(excluded).toContainText("D1 - Departamento A1");
    await expect(excluded).toContainText("La solicitud aún no se ha enviado a revisión.");
    await expect(excluded).toContainText("Revisión 2, Borrador");
    const filter = result.getByRole("combobox", { name: "Categoría de compra (UNSPSC)", exact: true });
    await filter.selectOption({ label: "Papel (14111507)" });
    const group = result.locator(".plan-group");
    const title = group.locator(":scope > summary");
    for (const text of ["D1 - Departamento A1 en T2", "Cantidad 3", "Unidad Resma (RES)", "37.50 DOP", "Resma blanca (PAPEL)",
      "Papel (14111507)", "Útiles (211101)"]) await expect(title).toContainText(text);
    await title.press("Enter");
    const line = group.getByRole("listitem");
    await expect(line).toContainText("revisión 6, T2");
    await expect(line).toContainText("3 × 12.50 DOP");
    await line.locator(".support-refs > summary").press("Enter");
    await expect(line).toContainText(approved);
    await expect(line).toContainText(source);
    // Comprobar el valor enviado sin sobrescribir el portapapeles del operador.
    await admin.evaluate(() => {
      let copied = "";
      Object.defineProperty(navigator, "clipboard", { value: {
        writeText: async (value: string) => { copied = value; }, readText: async () => copied,
      } });
    });
    await line.getByRole("button", { name: "Copiar Requerimiento" }).click();
    await expect.poll(() => admin.evaluate(() => navigator.clipboard.readText())).toBe(approved);
    await admin.screenshot({ path: info.outputPath("lectura.png"), fullPage: true });
    await admin.setViewportSize({ width: 320, height: 700 });
    await result.locator(".category-help summary").tap();
    await expect(result.getByText("UNSPSC es un estándar para clasificar productos y servicios.")).toBeVisible();
    expect(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const audit = await new AxeBuilder({ page: admin }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(audit.violations.map(row => [row.id, row.nodes.map(node => node.target)])).toEqual([]);
    await admin.screenshot({ path: info.outputPath("lectura-320.png"), fullPage: true });
    await admin.setViewportSize({ width: 1280, height: 800 });
    await admin.getByRole("link", { name: "Versiones del plan" }).click();
    await expect(admin.getByRole("heading", { name: "Versiones del plan" })).toBeVisible();
    await expect(result.locator(".plan-metrics dd")).toHaveText(["37.50 DOP", "1", "1", "1"]);
    await expect(title).toContainText("Cantidad 3");
    await expect(excluded).toContainText("Revisión 2, Borrador");
  } finally {
    await context.close();
  }
});
