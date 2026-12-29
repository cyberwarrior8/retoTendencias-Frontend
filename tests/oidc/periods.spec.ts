import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { access, appearance } from "./support";

const fiscal = process.env.PACC_YEAR ?? "2026";
const exercise = process.env.PACC_EXERCISE ?? "1001";
const interval = "01/01/" + fiscal + " – 31/12/" + fiscal;

async function inspect(page: Page, info: TestInfo, name: string) {
  await page.screenshot({ path: info.outputPath(name + ".png"), fullPage: !await page.getByRole("dialog").isVisible() });
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(result.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
}

async function calendar(page: Page, user = "admin-a", key = "ADMIN_A") {
  page.setDefaultTimeout(10_000);
  await page.goto(test.info().project.use.baseURL + "/#periodos");
  await access(page, user, key, { open: "periodos" });
  const year = page.getByRole("combobox", { name: "Ejercicio fiscal" });
  await expect(year).toBeEnabled();
  const id = user === "planificador-b" ? "2001" : exercise;
  if (await year.inputValue() !== id) {
    await year.selectOption(id);
    await expect(year).toBeEnabled();
    await expect(year).toHaveValue(id);
  }
  const row = page.getByRole("article", { name: interval });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const from = page.getByLabel("Desde", { exact: true });
  const to = page.getByLabel("Hasta", { exact: true });
  async function change(action: string, status = 200) {
    await row.getByRole("button", { name: action, exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveAccessibleName(action + " periodo");
    await expect(button("Confirmar")).toBeDisabled();
    await page.getByLabel("Motivo del cambio").fill("Verificación administrativa");
    const response = page.waitForResponse(res => res.request().method() === "PUT" && res.url().endsWith("/estado"));
    await button("Confirmar").click();
    expect((await response).status()).toBe(status);
    await expect(year).toBeEnabled();
  }
  return { row, button, from, to, year, change };
}

test("RF-007 · estados, dos administradores y comprobación del planificador", async ({ page, browser }, info) => {
  const admin = await calendar(page);
  await admin.from.fill(fiscal + "-12-31");
  await admin.button("Guardar para después").click();
  const schedule = page.locator(".periods");
  await expect(schedule).toHaveAttribute("data-unsaved", "false");
  expect(await page.evaluate(() => sessionStorage.getItem("pacc.formularios.v1"))).toContain(fiscal + "-12-31");
  await page.reload();
  await expect(admin.year).toHaveValue(exercise);
  await expect(admin.from).toHaveValue(fiscal + "-12-31");
  const anotherYear = admin.year.locator('option:not([value="' + exercise + '"])');
  if (await anotherYear.count()) {
    await admin.year.selectOption((await anotherYear.first().getAttribute("value"))!);
    await expect(admin.from).toHaveValue("");
    await admin.year.selectOption(exercise);
    await expect(admin.from).toHaveValue(fiscal + "-12-31");
  }
  await expect(schedule).toHaveAttribute("data-unsaved", "false");
  await admin.button("Eliminar copia de esta sesión").press("Enter");
  await expect(admin.button("Guardar para después")).toBeFocused();
  await expect(admin.from).toHaveValue(fiscal + "-12-31");
  await expect(schedule).toHaveAttribute("data-unsaved", "true");
  await admin.button("Guardar para después").click();
  await admin.to.fill(fiscal + "-01-01");
  await admin.button("Crear periodo").click();
  await expect(admin.to).toBeFocused();
  await expect(page.getByRole("alert")).toContainText("igual o posterior");
  await admin.from.fill(fiscal + "-01-01");
  await admin.to.fill(fiscal + "-12-31");
  await admin.button("Crear periodo").click();
  await expect(admin.row.locator('[data-tone="positive"]')).toHaveText("Abierto");
  await expect(page.getByRole("button", { name: /^(Abrir|Reabrir|Cerrar)$/ })).toHaveCount(0);
  await admin.from.fill(fiscal + "-01-01");
  await admin.to.fill(fiscal + "-12-31");
  await admin.button("Crear periodo").click();
  await expect(page.getByRole("alert")).toContainText("Ya existe un periodo");
  await expect(admin.from).toHaveValue(fiscal + "-01-01");
  await expect(admin.to).toHaveValue(fiscal + "-12-31");
  await expect(admin.row).toContainText("Abierto");
  await admin.row.getByRole("button", { name: "Suspender" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Motivo del cambio").fill("Revisión del calendario");
  await dialog.getByRole("button", { name: "Guardar para después" }).click();
  await expect(dialog).toHaveCount(0);
  await admin.row.getByRole("button", { name: "Suspender" }).click();
  await expect(dialog.getByLabel("Motivo del cambio")).toHaveValue("Revisión del calendario");
  await dialog.getByRole("button", { name: "Eliminar copia de esta sesión" }).press("Enter");
  await expect(dialog.getByLabel("Motivo del cambio")).toHaveValue("Revisión del calendario");
  await expect(dialog.getByRole("button", { name: "Guardar para después" })).toBeFocused();
  await expect(dialog.locator('[aria-live="polite"]')).toContainText("Copia eliminada.");
  await dialog.getByRole("button", { name: "Cancelar" }).click();
  await admin.change("Suspender");
  await expect(admin.row.locator('[data-tone="attention"]')).toHaveText("Suspendido");
  await expect(admin.row).toContainText("Captura no disponible");
  await admin.change("Reanudar");
  await expect(admin.row).toContainText("Revisión 3");
  await inspect(page, info, "calendario");

  const secondSession = await browser.newContext({ timezoneId: "Asia/Tokyo", viewport: { width: 320, height: 720 } });
  const plannerSession = await browser.newContext({ timezoneId: "Pacific/Honolulu" });
  try {
    const other = await secondSession.newPage();
    const planner = await plannerSession.newPage();
    const previous = await calendar(other);
    await expect(previous.row).toContainText("Revisión 3");
    await previous.from.fill(fiscal + "-03-01");
    await previous.to.fill(fiscal + "-03-31");
    // Añadimos un ejercicio posterior sin periodos.
    await planner.route("**/api/v1/periodos/ejercicios", async route => {
      const response = await route.fetch();
      const years = await response.json();
      await route.fulfill({ response, json: [{ ejercicioId: 1002, anio: Number(fiscal) + 1, moneda: "DOP" }, ...years] });
    });
    await planner.route("**/api/v1/periodos?ejercicioId=1002", route => route.fulfill({ json: [] }));
    const readonly = await calendar(planner, "planificador-a", "USER_A");
    await expect(readonly.year.locator("option").first()).toHaveAttribute("value", "1002");
    await expect(readonly.row).toContainText("Abierto");
    await expect(readonly.button("Crear periodo")).toHaveCount(0);
    await expect(readonly.button("Suspender")).toHaveCount(0);
    await readonly.button("Ver en requerimientos").click();
    await expect(planner.locator(".capture-window")).toContainText("Captura");
    await expect(planner.locator(".capture-window").getByText(interval, { exact: false })).toBeVisible();
    await admin.button("Suspender").click();
    await inspect(page, info, "cierre");
    await page.keyboard.press("Escape");
    await expect(admin.button("Suspender")).toBeFocused();
    await admin.change("Suspender");
    await expect(admin.row).toContainText("Suspendido");
    await previous.change("Suspender", 409);
    await expect(other.getByRole("dialog").getByRole("alert")).toContainText("ya no está disponible");
    await expect(previous.button("Confirmar")).toBeDisabled();
    await expect(other.getByLabel("Motivo del cambio")).toHaveValue("Verificación administrativa");
    await previous.button("Cancelar").click();
    await expect(other.getByRole("alert")).toContainText("No se aplicó");
    await expect(other.locator(".periods")).toContainText("Revisión 3 → 4");
    await expect(previous.row).toContainText("Suspendido");
    await expect(previous.button("Suspender")).toHaveCount(0);
    await expect(previous.button("Reanudar")).toBeEnabled();
    await expect(previous.from).toHaveValue(fiscal + "-03-01");
    await expect(previous.to).toHaveValue(fiscal + "-03-31");
    await inspect(other, info, "conflicto-movil");
    await planner.getByRole("button", { name: "Comprobar vigencia" }).click();
    await expect(planner.locator(".capture-window")).toContainText("El periodo está suspendido");
    await expect(planner.locator(".capture-window")).toContainText("Revisión 3 → 4");
    await planner.getByRole("link", { name: "Ver periodos" }).click();
    await expect(readonly.year).toHaveValue(exercise);
    await expect(readonly.row).toContainText("Suspendido");
    await planner.setViewportSize({ width: 320, height: 720 });
    await appearance(planner, "dark");
    await inspect(planner, info, "consulta-periodos-movil");
    await previous.change("Reanudar");
    await expect(previous.row).toContainText("Revisión 5");
    await admin.button("Actualizar").click();
    await expect(admin.row).toContainText("Revisión 5");
    await expect(page.locator(".periods")).toContainText("Revisión 4 → 5");
    await page.reload();
    await expect(admin.row).toContainText("Abierto");
    await expect(admin.row).toContainText("Revisión 5");
  } finally {
    await secondSession.close();
    await plannerSession.close();
  }
});

test("el error al guardar un periodo solo se muestra en el ejercicio afectado", async ({ page }) => {
  await page.route("**/api/v1/periodos/ejercicios", async route => {
    const response = await route.fetch();
    const years = await response.json();
    await route.fulfill({ response, json: [...years, { ejercicioId: 1099, anio: Number(fiscal) + 3, moneda: "DOP" }] });
  });
  await page.route("**/api/v1/periodos?ejercicioId=1099", route => route.fulfill({ json: [] }));
  const admin = await calendar(page);
  await admin.from.fill(fiscal + "-12-01");
  await admin.button("Guardar para después").click();
  await admin.year.selectOption("1099");
  await expect(admin.from).toHaveValue("");
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key !== "pacc.formularios.v1") return save.call(this, key, value);
      Storage.prototype.setItem = save;
      throw new DOMException("Sin espacio", "QuotaExceededError");
    };
  });
  await admin.button("Guardar para después").click();
  await expect(page.getByRole("alert")).toContainText("No se pudo guardar");
  await admin.year.selectOption(exercise);
  await expect(admin.from).toHaveValue(fiscal + "-12-01");
  await expect(page.getByRole("alert")).toHaveCount(0);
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
  await access(page, "admin-a", "ADMIN_A", { open: "periodos" });
  await page.getByRole("button", { name: "Reintentar consulta" }).click();
  const from = page.getByLabel("Desde");
  const to = page.getByLabel("Hasta");
  await from.fill(fiscal + "-01-01");
  await to.fill(fiscal + "-03-31");
  await page.route("**/api/v1/periodos", route => route.abort(), { times: 1 });
  await page.route("**/api/v1/periodos/ejercicios", route => route.abort(), { times: 1 });
  await page.getByRole("button", { name: "Crear periodo" }).click();
  await expect(page.getByRole("alert")).toContainText("No se pudo actualizar");
  await expect(page.getByRole("button", { name: "Crear periodo" })).toHaveCount(0);
  await page.getByRole("link", { name: "Configuración", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Tienes cambios sin guardar");
  await page.getByRole("button", { name: "Seguir editando" }).click();
  await page.getByRole("button", { name: "Reintentar consulta" }).click();
  await expect(from).toHaveValue(fiscal + "-01-01");
  await expect(to).toHaveValue(fiscal + "-03-31");
});

test("la medianoche fiscal y el regreso a primer plano actualizan el estado sin perder las fechas", async ({ page }) => {
  let phase = "programado";
  let next = 1800;
  await page.route("**/api/v1/periodos/reloj", route => {
    const delay = next;
    next = 86400000;
    return route.fulfill({ json: delay });
  });
  await page.route("**/api/v1/periodos?ejercicioId=" + exercise, async route => {
    const open = phase === "abierto";
    await route.fulfill({ json: [{ anio: Number(fiscal), ejercicioId: exercise, moneda: "DOP", periodoId: 70,
      tenantId: 101, desde: fiscal + "-01-01", hasta: fiscal + "-12-31", estado: phase, revision: 1,
      zonaHoraria: "America/Santo_Domingo", enPlazo: open, admiteCaptura: open, acciones: open ? ["suspender"] : [] }] });
  });
  const ui = await calendar(page);
  await expect(ui.row).toContainText("Programado");
  await ui.from.fill(fiscal + "-06-01");
  phase = "abierto";
  await expect(ui.row).toContainText("Abierto", { timeout: 6000 });
  await expect(ui.from).toHaveValue(fiscal + "-06-01");
  await ui.button("Suspender").click();
  await page.getByLabel("Motivo del cambio").fill("Cambió la planificación");
  phase = "cerrado";
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("ya no está disponible");
  await expect(ui.button("Confirmar")).toBeDisabled();
  await expect(page.getByLabel("Motivo del cambio")).toHaveValue("Cambió la planificación");
  await ui.button("Cancelar").click();
  await expect(ui.row).toContainText("Cerrado");
  await expect(ui.button("Suspender")).toHaveCount(0);
  await expect(ui.from).toHaveValue(fiscal + "-06-01");
});

test("una lectura de primer plano pendiente impide altas simultáneas y mantiene la propuesta", async ({ page }) => {
  const ui = await calendar(page);
  await ui.from.fill(fiscal + "-09-01");
  await ui.to.fill(fiscal + "-09-30");
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  const query = "**/api/v1/periodos?ejercicioId=" + exercise;
  await page.route(query, async route => {
    await hold;
    await route.continue();
  }, { times: 1 });
  const arrived = page.waitForRequest(query);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await arrived;
  try {
    await expect(ui.button("Crear periodo")).toBeDisabled();
    await expect(ui.from).toBeDisabled();
  } finally {
    release();
  }
  await expect(ui.button("Crear periodo")).toBeEnabled();
  await expect(ui.from).toHaveValue(fiscal + "-09-01");
  await expect(ui.to).toHaveValue(fiscal + "-09-30");
});

test("un día en común impide guardar y se corrige sin perder la propuesta", async ({ page }, info) => {
  test.skip(!process.env.PACC_CALENDARIO, "Calendario desechable");
  await page.setViewportSize({ width: 320, height: 720 });
  const ui = await calendar(page);
  const prior = String(Number(fiscal) - 1);
  const original = "15/11/" + prior + " – 10/12/" + prior;
  const alert = page.getByRole("alert");
  async function attempt(start: string, end: string, error?: string) {
    await ui.from.fill(prior + "-" + start);
    await ui.to.fill(prior + "-" + end);
    const result = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/periodos"));
    await ui.button("Crear periodo").click();
    expect((await result).status()).toBe(error ? 409 : 201);
    await expect(ui.year).toBeEnabled();
    if (!error) return;
    await expect(alert).toContainText(error);
    await expect(alert).toContainText(original);
    await expect(ui.from).toBeFocused();
    await expect(ui.from).toHaveValue(prior + "-" + start);
    await expect(ui.to).toHaveValue(prior + "-" + end);
  }
  await attempt("11-15", "12-10");
  await attempt("11-15", "12-10", "Ya existe un periodo");
  await attempt("12-01", "12-20", "se superponen");
  await attempt("12-10", "12-20", "límite compartido");
  await inspect(page, info, "limite-inclusivo");
  await page.route("**/api/v1/periodos/ejercicios", route => route.abort(), { times: 1 });
  await ui.button("Crear periodo").press("Enter");
  await expect(alert).toContainText("No se pudo actualizar");
  await expect(alert).toContainText(original);
  await expect(alert).toBeFocused();
  await ui.button("Reintentar consulta").press("Enter");
  await expect(ui.from).toBeFocused();
  await expect(ui.from).toHaveValue(prior + "-12-10");
  await expect(ui.to).toHaveValue(prior + "-12-20");
  await expect(alert).toContainText(original);
  await ui.from.fill(prior + "-12-11");
  await ui.button("Crear periodo").click();
  await expect(page.getByRole("article", { name: "11/12/" + prior + " – 20/12/" + prior })).toBeVisible();
  await expect(page.getByRole("article", { name: original })).toHaveCount(1);
  await expect(alert).toHaveCount(0);
});
