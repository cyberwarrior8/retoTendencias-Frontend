import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { access } from "./support";

async function inspect(page: Page, info: TestInfo, name: string) {
  await page.screenshot({ path: info.outputPath(name + ".png"), fullPage: !await page.getByRole("dialog").isVisible() });
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(result.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
}

async function calendar(page: Page, user = "admin-a", key = "ADMIN_A") {
  page.setDefaultTimeout(10_000);
  await page.goto("http://localhost:5173/#periodos");
  await access(page, user, key);
  const year = page.getByRole("combobox", { name: "Ejercicio fiscal" });
  await expect(year).toBeEnabled();
  const id = user === "planificador-b" ? "2001" : "1001";
  if (await year.inputValue() !== id) {
    await year.selectOption(id);
    await expect(year).toBeEnabled();
    await expect(year).toHaveValue(id);
  }
  const row = page.getByRole("article", { name: "01/01/2026 – 31/12/2026" });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const from = page.getByLabel("Desde", { exact: true });
  const to = page.getByLabel("Hasta", { exact: true });
  async function change(action: string, status = 200) {
    await row.getByRole("button", { name: action, exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveAccessibleName(action + " periodo");
    const response = page.waitForResponse(res => res.request().method() === "PUT" && res.url().endsWith("/estado"));
    await button("Confirmar").click();
    expect((await response).status()).toBe(status);
    await expect(year).toBeEnabled();
  }
  return { row, button, from, to, year, change };
}

test("RF-007 · estados, dos administradores y comprobación del planificador", async ({ page, browser }, info) => {
  const admin = await calendar(page);
  await admin.from.fill("2026-12-31");
  await admin.to.fill("2026-01-01");
  await admin.button("Crear periodo").click();
  await expect(admin.to).toBeFocused();
  await expect(page.getByRole("alert")).toContainText("igual o posterior");
  await admin.from.fill("2026-01-01");
  await admin.to.fill("2026-12-31");
  await admin.button("Crear periodo").click();
  await expect(admin.row).toContainText("Creado");
  await admin.from.fill("2026-01-01");
  await admin.to.fill("2026-12-31");
  await admin.button("Crear periodo").click();
  await expect(page.getByRole("alert")).toContainText("Ya existe un periodo");
  await expect(admin.from).toHaveValue("2026-01-01");
  await expect(admin.to).toHaveValue("2026-12-31");
  await admin.change("Abrir");
  await expect(admin.row).toContainText("Abierto");
  await admin.change("Suspender");
  await expect(admin.row).toContainText("Suspendido");
  await expect(admin.row).toContainText("Captura no disponible");
  await admin.change("Reabrir");
  await expect(admin.row).toContainText("Revisión 4");
  await inspect(page, info, "calendario");

  const secondSession = await browser.newContext({ timezoneId: "Asia/Tokyo", viewport: { width: 320, height: 720 } });
  const plannerSession = await browser.newContext({ timezoneId: "Pacific/Honolulu" });
  try {
    const other = await secondSession.newPage();
    const planner = await plannerSession.newPage();
    const previous = await calendar(other);
    await expect(previous.row).toContainText("Revisión 4");
    await previous.from.fill("2026-03-01");
    await previous.to.fill("2026-03-31");
    // La base sintética solo tiene 2026. Añadimos un ejercicio posterior sin periodos.
    await planner.route("**/api/v1/periodos/ejercicios", async route => {
      const response = await route.fetch();
      const years = await response.json();
      await route.fulfill({ response, json: [{ ejercicioId: 1002, anio: 2027, moneda: "DOP" }, ...years] });
    });
    await planner.route("**/api/v1/periodos?ejercicioId=1002", route => route.fulfill({ json: [] }));
    const readonly = await calendar(planner, "planificador-a", "USER_A");
    await expect(readonly.year.locator("option").first()).toHaveAttribute("value", "1002");
    await expect(readonly.row).toContainText("Abierto");
    await expect(readonly.button("Crear periodo")).toHaveCount(0);
    await expect(readonly.button("Suspender")).toHaveCount(0);
    await readonly.button("Ver en requerimientos").click();
    await expect(planner.getByRole("status")).toContainText("Captura");
    await expect(planner.getByText(/01\/01\/2026 – 31\/12\/2026/)).toBeVisible();
    await admin.button("Cerrar").click();
    await inspect(page, info, "cierre");
    await page.keyboard.press("Escape");
    await expect(admin.button("Cerrar")).toBeFocused();
    await admin.change("Cerrar");
    await expect(admin.row).toContainText("Cerrado");
    await previous.change("Suspender", 409);
    await expect(other.getByRole("alert")).toContainText("No se aplicó");
    await expect(other.getByRole("status")).toContainText("Revisión 4 → 5");
    await expect(previous.row).toContainText("Cerrado");
    await expect(previous.button("Suspender")).toHaveCount(0);
    await expect(previous.button("Reabrir")).toBeEnabled();
    await expect(previous.from).toHaveValue("2026-03-01");
    await expect(previous.to).toHaveValue("2026-03-31");
    await inspect(other, info, "conflicto-movil");
    await planner.getByRole("button", { name: "Comprobar vigencia" }).click();
    await expect(planner.getByRole("status")).toContainText("El periodo está cerrado");
    await expect(planner.getByRole("status")).toContainText("Revisión 4 → 5");
    await planner.getByRole("link", { name: "Ver periodos" }).click();
    await expect(readonly.year).toHaveValue("1001");
    await expect(readonly.row).toContainText("Cerrado");
    await planner.setViewportSize({ width: 320, height: 720 });
    await planner.getByRole("combobox", { name: "Tema", exact: true }).selectOption("dark");
    await inspect(planner, info, "consulta-periodos-movil");
    await previous.change("Reabrir");
    await expect(previous.row).toContainText("Revisión 6");
    await admin.button("Actualizar").click();
    await expect(admin.row).toContainText("Revisión 6");
    await expect(page.getByRole("status")).toContainText("Revisión 5 → 6");
    await page.reload();
    await expect(admin.row).toContainText("Abierto");
    await expect(admin.row).toContainText("Revisión 6");
  } finally {
    await secondSession.close();
    await plannerSession.close();
  }
});

test("el ámbito de otra institución no contiene los periodos de A", async ({ page }) => {
  const other = await calendar(page, "planificador-b", "USER_B");
  await expect(other.year).toHaveValue("2001");
  await expect(other.button("Crear periodo")).toHaveCount(0);
  await expect(page.getByText("Aún no hay periodos en este ejercicio.")).toBeVisible();
});

test("reintenta una lectura, mantiene fechas y bloquea el reenvío durante la recarga", async ({ page }) => {
  await page.route("**/api/v1/periodos/ejercicios", route => route.abort(), { times: 1 });
  await page.goto("/#periodos");
  await access(page, "admin-a", "ADMIN_A");
  await page.getByRole("button", { name: "Reintentar consulta" }).click();
  const from = page.getByLabel("Desde");
  const to = page.getByLabel("Hasta");
  await from.fill("2026-01-01");
  await to.fill("2026-03-31");
  await page.route("**/api/v1/periodos", route => route.abort(), { times: 1 });
  await page.route("**/api/v1/periodos/ejercicios", route => route.abort(), { times: 1 });
  await page.getByRole("button", { name: "Crear periodo" }).click();
  await expect(page.getByRole("alert")).toContainText("No se pudo actualizar");
  await expect(page.getByRole("button", { name: "Crear periodo" })).toHaveCount(0);
  await page.getByRole("button", { name: "Reintentar consulta" }).click();
  await expect(from).toHaveValue("2026-01-01");
  await expect(to).toHaveValue("2026-03-31");
});
