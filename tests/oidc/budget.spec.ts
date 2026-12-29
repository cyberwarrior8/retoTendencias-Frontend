import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { access, appearance } from "./support";

const demo = process.env.PACC_BUDGET_DEMO === "1";
const endpoint = "**/api/v1/presupuesto/*/disponibilidad?*";

async function inspect(page: Page, info: TestInfo, label: string) {
  await page.screenshot({ path: info.outputPath(label + ".png"), fullPage: true });
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(audit.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
}

async function open(page: Page, admin = true) {
  page.setDefaultTimeout(10_000);
  await page.goto("/#techos");
  await access(page, admin ? "admin-a" : "planificador-a", admin ? "ADMIN_A" : "USER_A", { open: "techos" });
  await expect(page.locator("h1")).toHaveText("Techos y disponibilidad");
  const row = (name: string) => page.getByRole("article", { name, exact: true });
  const field = (name: string) => page.getByRole("combobox", { name, exact: true });
  await expect(row("Departamento")).toBeVisible();
  return { row, field };
}

test("RF-006 · el planificador solo consulta su departamento", async ({ page }) => {
  const maximum = process.env.PACC_BUDGET_INT64 === "1";
  const id = maximum ? "9223372036854775807" : "11";
  const name = maximum ? "D9 - Departamento Int64" : "D1 - Departamento A1";
  const { row, field } = await open(page, false);
  await expect(page.getByRole("button", { name: "Gestionar clasificadores" })).toHaveCount(0);
  if (!demo && process.env.PACC_GESTION) {
    await page.locator(".budget-catalog summary").click();
    await expect(page.locator(".budget-catalog")).toContainText("Solicita el alta a la administración institucional");
  }
  await expect(field("Departamento").locator("option")).toHaveCount(1);
  await expect(field("Departamento")).toHaveValue(id);
  await expect(row("Departamento")).toContainText(name);
  await expect(page.locator("main")).not.toContainText("Departamento A2");
  await expect(page.locator("main")).not.toContainText("Institución B");
  await page.getByRole("link", { name: "Mi acceso" }).click();
  await expect(page.locator("h1")).toHaveText("Mi acceso");
  const scope = page.locator(".home-summary");
  await expect(scope.getByText(name, { exact: true })).toBeVisible();
  await scope.locator(".support-refs summary").press("Enter");
  await expect(scope.getByRole("button", { name: "Copiar Departamento" })).toBeVisible();
  await expect(scope.locator(".reference bdi")).toHaveText(id);
  await expect(scope).not.toContainText("Departamento A2");
  await page.getByRole("link", { name: "Techos y disponibilidad" }).click();
  await expect(row("Departamento")).toContainText(name);
  const reload = page.waitForResponse(response => response.url().endsWith("disponibilidad?departamentoId=" + id));
  await page.reload();
  expect((await reload).ok()).toBe(true);
  await expect(field("Departamento")).toHaveValue(id);
  await expect(row("Departamento")).toContainText(name);
  await page.route(endpoint, route => route.fulfill({ status: 403 }), { times: 1 });
  await page.getByRole("button", { name: "Actualizar saldos" }).click();
  await expect(page.locator("h1")).toHaveText("Acceso denegado");
  await expect(page.getByRole("article")).toHaveCount(0);
});

test("ESC-019 · los niveles del servidor separan agotado, cero y falta de configuración", async ({ page }, info) => {
  test.skip(!demo, "Requiere los datos sintéticos de FE-03-03");
  await page.setViewportSize({ width: 1280, height: 900 });
  const { row, field } = await open(page);
  await expect(field("Ejercicio fiscal")).toHaveValue("1001");
  await expect(row("Institución")).toContainText("DOP 500.00");
  await expect(row("Institución")).toContainText("DOP 440.00");
  await expect(row("Departamento")).toContainText("DOP 140.00");
  await expect(field("Fuente de financiamiento")).toBeDisabled();
  await field("Proyecto").selectOption({ label: "PR-01 - Laboratorio" });
  await expect(row("Proyecto")).toContainText("Saldo agotado");
  await expect(row("Proyecto")).toContainText("DOP 60.00");
  await expect(row("Participación del departamento")).toContainText("Saldo agotado");
  await expect(row("Proyecto")).toContainText("DOP 0.00");
  await field("Fuente de financiamiento").selectOption({ label: "FR-01 - Ingresos propios" });
  await expect(row("Proyecto por fuente")).toContainText("Sin techo configurado");
  await expect(row("Proyecto por fuente")).not.toContainText("DOP 0.00");
  await expect(row("Proyecto")).toContainText("Saldo agotado");
  const catalog = page.locator("details.budget-catalog");
  await catalog.getByText("Clasificadores del ejercicio 2026").click();
  await field("Tipo de clasificador").selectOption("actividad");
  await expect(catalog).toContainText("03 - Equipamiento");
  await expect(catalog).toContainText("02 - Ciencias");
  await catalog.getByRole("searchbox").fill("Sin coincidencia");
  await expect(catalog.getByRole("status")).toHaveText("Sin coincidencias.");
  await expect(catalog.getByRole("listitem")).toHaveCount(0);
  await field("Tipo de clasificador").selectOption("auxiliar");
  await expect(catalog).toContainText("211101");
  await inspect(page, info, "niveles");
  await field("Departamento").selectOption("12");
  await expect(row("Departamento")).toContainText("Techo en cero");
  await expect(row("Departamento").getByText("DOP 0.00")).toHaveCount(2);
  await page.setViewportSize({ width: 320, height: 820 });
  await appearance(page, "dark");
  await inspect(page, info, "limites-movil");
  await field("Ejercicio fiscal").selectOption("1002");
  await expect(field("Departamento")).toHaveValue("12");
  await expect(field("Proyecto")).toHaveValue("");
  await expect(field("Fuente de financiamiento")).toHaveValue("");
  await expect(row("Institución")).toContainText("Sin techo configurado");
  await expect(row("Departamento")).toContainText("Sin techo configurado");
  await expect(page.getByRole("article")).toHaveCount(2);
  await expect(page.locator("main")).not.toContainText("DOP 0.00");
});

test("cambio de filtro descarta saldos anteriores, errores y respuestas tardías", async ({ page }) => {
  test.skip(!demo, "Requiere los datos sintéticos de FE-03-03");
  const { row, field } = await open(page);
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  let done!: () => void;
  const finished = new Promise<void>(resolve => { done = resolve; });
  await page.route(endpoint, async route => {
    const response = await route.fetch();
    await hold;
    try { await route.fulfill({ response }); } finally { done(); }
  }, { times: 1 });
  const pending = page.waitForRequest(request => request.url().endsWith("disponibilidad?departamentoId=12"));
  await field("Departamento").selectOption("12");
  await pending;
  await expect(page.getByText("Consultando los saldos…")).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);
  await field("Departamento").selectOption("11");
  await expect(row("Departamento")).toContainText("DOP 140.00");
  release();
  await finished;
  await expect(row("Departamento")).toContainText("DOP 140.00");
  await page.route(endpoint, route => route.fulfill({ status: 200, json: [] }), { times: 1 });
  await field("Departamento").selectOption("12");
  await expect(page.getByRole("alert")).toContainText("No se pudieron verificar los saldos");
  await expect(page.getByRole("article")).toHaveCount(0);
  await page.getByRole("button", { name: "Reintentar consulta" }).click();
  await expect(row("Departamento")).toContainText("Techo en cero");
  await page.route("**/api/v1/presupuesto/1002/clasificadores", route => route.abort(), { times: 1 });
  await field("Ejercicio fiscal").selectOption("1002");
  await expect(page.getByRole("alert")).toContainText("No se pudieron verificar los clasificadores");
  await expect(page.getByRole("article")).toHaveCount(0);
  await page.getByRole("button", { name: "Reintentar consulta" }).click();
  await expect(row("Departamento")).toContainText("Sin techo configurado");
});

test("al desaparecer el departamento guardado no se consultan los saldos de otro", async ({ page }) => {
  test.skip(!demo, "Requiere los datos sintéticos de FE-03-03");
  const { row, field } = await open(page);
  await field("Departamento").selectOption("12");
  await expect(row("Departamento")).toContainText("Techo en cero");
  await page.getByRole("button", { name: "Guardar ámbito presupuestario para después" }).click();
  await page.route("**/api/v1/presupuesto", async route => {
    const response = await route.fetch();
    const data = await response.json();
    // Tras el cambio de ámbito solo queda el departamento 11.
    data.departamentos = data.departamentos.filter((d: { departamentoId: number }) => d.departamentoId === 11);
    await route.fulfill({ response, json: data });
  });
  const queries: string[] = [];
  page.on("request", request => {
    if (request.url().includes("/disponibilidad?")) queries.push(request.url());
  });
  await page.reload();
  await expect(field("Departamento")).toHaveValue("");
  await expect(field("Departamento").locator("option:checked")).toHaveText("Elige un departamento disponible");
  await page.getByRole("button", { name: "Eliminar la copia de ámbito presupuestario" }).click();
  await expect(row("Departamento")).toHaveCount(0);
  expect(queries).toEqual([]);
  await field("Departamento").selectOption("11");
  await expect(row("Departamento")).toContainText("DOP 140.00");
});

test("GAP-02 · ocho dimensiones, sustitución y clasificación con auxiliar", async ({ page }) => {
  test.skip(demo || !process.env.PACC_GESTION, "Usar tests/fixtures/presupuesto.py");
  await open(page);
  const catalog = page.locator(".budget-catalog");
  await catalog.locator("summary").click();
  await expect(catalog.getByRole("status")).toHaveText("No hay registros de este tipo.");
  await expect(catalog.getByRole("listitem")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Gestionar clasificadores" })).toBeEnabled();
  const dialog = page.getByRole("dialog");
  const select = (label: string) => dialog.getByRole("combobox", { name: label, exact: true });
  async function manage(type: string) {
    await page.getByRole("button", { name: "Gestionar clasificadores" }).click();
    await select("Dimensión").selectOption(type);
  }
  async function save(edit = false) {
    await dialog.getByRole("button", { name: edit ? "Guardar nueva versión" : "Crear registro" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(/Cambio guardado para/)).toBeVisible();
  }
  const types = ["Partida", "Programa", "Subprograma", "Actividad", "Proyecto", "Fondo", "Fuente", "Financiador"];
  const branch = "G2 - Programa → G2 - Subprograma";
  for (const type of types) {
    await manage(type.toLowerCase());
    await dialog.getByLabel("Código", { exact: true }).fill("G2");
    await dialog.getByLabel("Nombre", { exact: true }).fill(type);
    if (type === "Subprograma") await select("Programa").selectOption({ label: "G2 - Programa" });
    if (type === "Actividad") {
      await select("Subprograma").selectOption({ label: branch });
      const id = await select("Subprograma").inputValue();
      await dialog.getByRole("button", { name: "Guardar para después" }).click();
      await expect(dialog).toHaveCount(0);
      await page.getByRole("button", { name: "Gestionar clasificadores" }).click();
      await expect(select("Dimensión")).toHaveValue("actividad");
      await dialog.getByRole("button", { name: "Eliminar copia de esta sesión" }).press("Enter");
      await expect(select("Subprograma")).toHaveValue(id);
      await expect(dialog.getByLabel("Nombre", { exact: true })).toHaveValue(type);
    }
    await save();
  }
  for (const type of ["Programa", "Subprograma", "Actividad"]) {
    await manage(type.toLowerCase());
    await dialog.getByLabel("Código", { exact: true }).fill(type === "Programa" ? "P2" : "G2");
    await dialog.getByLabel("Nombre", { exact: true }).fill(type);
    if (type === "Subprograma") await select("Programa").selectOption({ label: "P2 - Programa" });
    if (type === "Actividad") await select("Subprograma").selectOption({ label: branch.replace("G2", "P2") });
    await save();
  }
  await page.reload();
  await catalog.locator("summary").click();
  await expect(catalog).toContainText("G2 - Partida");
  await catalog.getByRole("searchbox").fill("Inexistente");
  await expect(catalog.getByRole("status")).toHaveText("Sin coincidencias.");
  await expect(catalog.getByRole("listitem")).toHaveCount(0);
  await catalog.getByRole("searchbox").clear();
  await expect(catalog.getByRole("listitem").filter({ hasText: "G2 - Partida" })).toHaveCount(1);
  await manage("partida");
  await select("Registro").selectOption({ label: "G2 - Partida" });
  const name = dialog.getByLabel("Nombre", { exact: true });
  await name.clear();
  await dialog.getByRole("button", { name: "Guardar para después" }).click();
  await page.getByRole("button", { name: "Gestionar clasificadores" }).click();
  await expect(name).toHaveValue("");
  await dialog.getByRole("button", { name: "Eliminar copia de esta sesión" }).press("Enter");
  await expect(name).toHaveValue("");
  await name.fill("Partida actual");
  await save(true);
  await page.reload();
  await manage("combinacion");
  await expect(select("Partida").getByRole("option", { name: "G2 - Partida", exact: true })).toHaveCount(0);
  await expect(select("Partida").getByRole("option", { name: "G2 - Partida actual", exact: true })).toHaveCount(1);
  await expect(select("Actividad").locator("option")).toHaveText(["Selecciona una opción",
    branch + " → G2 - Actividad", branch.replace("G2", "P2") + " → G2 - Actividad"]);
  await select("Auxiliar del catálogo").selectOption("211101");
  for (const type of types.filter(t => !["Programa", "Subprograma"].includes(t)))
    await select(type).selectOption({ label: type === "Actividad" ? branch + " → G2 - Actividad" : "G2 - " + type + (type === "Partida" ? " actual" : "") });
  const project = select("Proyecto");
  const oldId = await project.inputValue();
  await dialog.getByRole("button", { name: "Guardar para después" }).click();
  await manage("proyecto");
  await select("Registro").selectOption({ label: "G2 - Proyecto" });
  await name.fill("Proyecto vigente");
  await save(true);
  await page.reload();
  await page.getByRole("button", { name: "Gestionar clasificadores" }).click();
  await expect(project).toHaveValue(oldId);
  await expect(project.locator("option:checked")).toHaveText(/Sin vigencia/);
  await dialog.getByRole("button", { name: "Crear registro" }).click();
  await expect(project).toBeFocused();
  await expect(dialog.getByRole("alert")).toContainText("ya no está vigente");
  await expect(dialog.getByRole("button", { name: "Eliminar copia de esta sesión" })).toBeVisible();
  await project.selectOption({ label: "G2 - Proyecto vigente" });
  await save();
  await page.reload();
  await manage("combinacion");
  await expect(select("Registro").locator("option").last()).toContainText("Auxiliar 211101 con G2, G2 → G2 → G2, G2, G2, G2, G2");
  await dialog.getByRole("button", { name: "Cancelar" }).click();
  await manage("partida");
  await select("Registro").selectOption({ label: "G2 - Partida actual" });
  await dialog.getByRole("button", { name: "Guardar nueva versión" }).click();
  await expect(dialog.getByRole("alert")).toContainText("vínculo activo");
});
