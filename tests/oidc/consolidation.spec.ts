import { expect, test } from "@playwright/test";
import type { components } from "../../src/shared/api/contract/openapi";
import AxeBuilder from "@axe-core/playwright";
import { access, appearance } from "./support";

test.skip(process.env.PACC_CONSOLIDACION_DEMO !== "1", "Usar el ensayo aislado de FE-05-03");

test("recupera el resultado del corte y concilia cada aporte sin repetir la versión", async ({ page }, info) => {
  await page.goto("/#consolidacion");
  await access(page, "admin-a", "ADMIN_A", { open: "consolidacion" });
  const preview = page.getByRole("region", { name: "Vista previa" });
  await expect(preview.locator(".plan-metrics dd")).toHaveText(["50.06 DOP", "2 de 3", "1", "6"]);
  await page.screenshot({ path: info.outputPath("previa.png"), fullPage: true });
  await expect(page.getByText("30.03 DOP", { exact: true })).toBeVisible();
  await expect(page.getByText("20.03 DOP", { exact: true })).toBeVisible();
  await expect(page.getByText("Excluido", { exact: true })).toBeVisible();
  await preview.getByLabel("Estado del requerimiento").selectOption("borrador");
  await expect(preview.locator(".plan-subtotal")).toContainText("0.00 DOP");
  await expect(preview.locator(".plan-rows")).not.toContainText("0.00 DOP");
  await preview.getByRole("combobox", { name: "Departamento" }).selectOption("12");
  await expect(preview).toContainText("No hay solicitudes que coincidan");
  await preview.getByRole("button", { name: "Limpiar filtros" }).click();
  await preview.getByRole("combobox", { name: "Departamento" }).selectOption("11");
  await expect(preview.getByRole("status")).toContainText("30.03 DOP");
  await preview.getByRole("combobox", { name: "Departamento" }).focus();
  const sync = page.waitForResponse(r => r.url().endsWith("/consolidaciones/elegibilidad"));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await sync;
  await expect(page.getByText("Actualizar elegibilidad")).toBeEnabled();
  await expect(preview.getByRole("combobox", { name: "Departamento" })).toBeFocused();
  await expect(preview.getByRole("combobox", { name: "Departamento" })).toHaveValue("11");
  await expect(preview.getByRole("status")).toContainText("30.03 DOP");
  await expect(preview.locator(".plan-metrics dd").first()).toHaveText("50.06 DOP");
  await page.setViewportSize({ width: 320, height: 740 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("previa-filtrada.png"), fullPage: true });
  const refs: string[] = [];
  let original!: components["schemas"]["ResultadoConsolidacion"] & { version: components["schemas"]["VersionPlan"] };
  await page.route("**/consolidaciones", async route => {
    const payload = route.request().postDataJSON();
    expect(Object.keys(payload).sort()).toEqual(["ejercicioId", "referenciaOperacion", "revisionEsperada"]);
    refs.push(payload.referenciaOperacion);
    expect(String(payload.revisionEsperada)).toBe("1");
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    if (refs.length === 1) {
      original = await response.json();
      return route.abort();
    }
    expect(await response.json()).toEqual(original);
    return route.fulfill({ response });
  });
  await page.getByText("Generar consolidado").click();
  const view = page.getByRole("region", { name: "Versión consolidada" });
  await expect(view.getByRole("heading", { name: /^Versión consolidada/ })).toBeFocused();
  const year = await page.getByLabel("Ejercicio fiscal").locator("option:checked").innerText();
  await expect(view).toContainText("Ejercicio fiscal " + year.split(" ")[0]);
  await expect(view).toContainText("50.06 DOP");
  await expect(view.locator(".plan-metrics dd")).toHaveText(["50.06 DOP", "7", "8", "1"]);
  await expect(preview).toHaveCount(0);
  await view.getByLabel("Trimestre").selectOption("1");
  await view.getByRole("combobox", { name: "Departamento" }).selectOption("11");
  await view.getByRole("combobox", { name: "Categoría de compra (UNSPSC)", exact: true }).selectOption("14111507");
  await view.getByLabel("Rubro").selectOption("Taller");
  await expect(view.locator(".plan-group")).toHaveCount(1);
  await expect(view.getByRole("status")).toContainText("2.50 DOP");
  await expect(view.getByRole("status")).toContainText("Grupos visibles 1 de 7");
  await expect(view.locator(".plan-metrics dd").first()).toHaveText("50.06 DOP");
  await view.getByRole("button", { name: "Limpiar filtros de grupos" }).click();
  await expect(view).toContainText("Repeticiones adicionales 1");
  await expect(view).toContainText("Borrador");
  await expect(view.locator(".plan-group")).toHaveCount(original.version.grupos.length);
  const group = view.locator(".plan-group").filter({ hasText: "7.51 DOP" });
  await group.locator(":scope > summary").click();
  await expect(group.getByRole("listitem")).toHaveCount(2);
  await expect(view.locator("ol li")).toHaveCount(8);
  await expect(group.locator(":scope > summary")).toContainText("D1 - Departamento A1");
  await group.locator(".support-refs > summary").first().press("Enter");
  await expect(group.getByRole("button", { name: "Copiar Línea" }).first()).toBeVisible();
  for (const expected of original.version.grupos) {
    for (const source of expected.origenes) {
      await expect(view).toContainText(source.lineaId);
      await expect(view).toContainText(source.requerimientoId);
    }
  }
  // Un cambio de día o de sesión actualiza el calendario, no el lote confirmado.
  const period = page.getByRole("combobox", { name: "Periodo", exact: true });
  const option = period.locator("option:checked");
  const calendar = "**/api/v1/periodos?ejercicioId=*";
  await page.route(calendar, route => route.abort(), { times: 1 });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(option).toContainText("Estado sin actualizar");
  await expect(view.locator(".plan-metrics dd").first()).toHaveText("50.06 DOP");
  let releaseCalendar!: () => void;
  const holdCalendar = new Promise<void>(resolve => { releaseCalendar = resolve; });
  await page.route(calendar, async route => {
    const response = await route.fetch();
    await holdCalendar;
    const [row] = await response.json();
    await route.fulfill({ json: [{ ...row, estado: "suspendido", revision: 2, admiteCaptura: false, acciones: ["reanudar"] }] });
  });
  const refreshing = page.waitForRequest(calendar);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await refreshing;
  await expect(page.getByText("Versión confirmada.")).toBeVisible();
  expect(refs).toEqual([original.referenciaOperacion]);
  try {
    const complete = page.waitForResponse(r => r.url().endsWith("/consolidaciones") && r.request().method() === "POST");
    await page.getByText("Repetir la misma operación").click();
    await complete;
    await expect(page.getByText("Versión confirmada.")).toBeVisible();
    expect(refs).toEqual([original.referenciaOperacion, original.referenciaOperacion]);
    const read = page.waitForResponse(r => r.url().endsWith("/versiones/" + original.version.versionId));
    await page.getByText("Consultar versión", { exact: true }).click();
    expect(await (await read).json()).toEqual(original.version);
  } finally {
    releaseCalendar();
  }
  await expect(option).toContainText("(Suspendido)");
  await expect(view.locator(".plan-metrics dd").first()).toHaveText("50.06 DOP");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 740 });
  await appearance(page, "dark");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("version.png"), fullPage: true });
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()).violations).toEqual([]);
});

test("una ejecución en curso o con origen contradictorio no se presenta como versión", async ({ page }) => {
  await page.goto("/#consolidacion");
  await access(page, "admin-a", "ADMIN_A", { open: "consolidacion" });
  const preview = page.getByRole("region", { name: "Vista previa" });
  await expect(preview.locator(".plan-metrics dd")).toHaveText(["50.06 DOP", "2 de 3", "1", "6"]);
  await page.setViewportSize({ width: 320, height: 740 });
  let attempt: Record<string, unknown>;
  let polls = 0;
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  const commands: unknown[] = [];
  await page.route("**/consolidaciones", async route => {
    attempt = route.request().postDataJSON();
    commands.push(attempt);
    if (commands.length === 2) await hold;
    return route.abort();
  });
  await page.route("**/consolidaciones/*", async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("elegibilidad")) return route.continue();
    const failed = polls++ > 0;
    await route.fulfill({ json: {
      ...attempt, periodoId: url.pathname.split("/").at(-3), iniciada: new Date().toISOString(),
      estado: failed ? "fallido" : "en_proceso", codigoError: failed ? "ORIGEN_CONTRADICTORIO" : null,
      version: null,
    } });
  });
  await page.getByText("Generar consolidado").click();
  await expect(page.getByText("El corte sigue en proceso.")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByText("Consultar resultado")).toBeFocused();
  await expect(page.getByText("Actualizar elegibilidad")).toBeDisabled();
  await page.getByText("Consultar resultado").click();
  await expect(page.getByRole("alert")).toContainText("datos incompatibles");
  await expect(page.getByRole("alert")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByText("Reintentar con la misma referencia")).toBeFocused();
  await expect(page.getByRole("region", { name: "Versión consolidada" })).toHaveCount(0);
  await expect(page.getByText("Actualizar elegibilidad")).toBeEnabled();

  await page.getByText("Reintentar con la misma referencia").click();
  await expect(page.getByText("Generando la versión…")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  const prompt = page.waitForEvent("dialog");
  const navigate = page.getByRole("link", { name: "Mi acceso" }).click();
  const dialog = await prompt;
  expect(dialog.message()).toContain("corte pendiente");
  await dialog.dismiss();
  await navigate;
  await expect(page).toHaveURL(/#consolidacion$/);
  release();
  await expect(page.getByRole("alert")).toContainText("datos incompatibles");
  expect(commands).toHaveLength(2);
  expect(commands[1]).toEqual(commands[0]);

  await page.route("**/api/v1/periodos?ejercicioId=*", route => route.abort(), { times: 1 });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByText(/No se pudo actualizar el calendario/)).toBeVisible();
  await page.route("**/consolidaciones", route => route.fulfill({ status: 422, json: {} }), { times: 1 });
  await page.getByText("Reintentar con la misma referencia").click();
  await expect(page.getByRole("alert")).toContainText("rechazó el corte");
  await expect(page.getByText(/Se conserva la operación|Referencia de operación/)).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Periodo", exact: true }).locator("option:checked"))
    .toContainText("(Abierto)");
});

test("el periodo coincide con el calendario y la elegibilidad prevalece al cambiar el estado", async ({ page }, info) => {
  const eligible = page.waitForResponse(r => r.url().endsWith("/consolidaciones/elegibilidad"));
  await page.goto("/#consolidacion");
  await access(page, "admin-a", "ADMIN_A", { open: "consolidacion" });
  const actual = await (await eligible).json();
  const period = page.getByRole("combobox", { name: "Periodo", exact: true });
  const year = page.getByRole("combobox", { name: "Ejercicio fiscal", exact: true });
  const generate = page.getByRole("button", { name: "Generar consolidado" });
  await expect(generate).toBeEnabled();
  const fiscal = Number((await year.locator("option:checked").innerText()).split(" ")[0]);
  const dates = "01/01/" + fiscal + " – 31/12/" + fiscal;
  await expect(period.locator("option:checked")).toHaveText(dates + " (Abierto)");
  await page.getByRole("link", { name: "Periodos", exact: true }).click();
  await expect(page.getByRole("article", { name: dates, exact: true })).toContainText("Abierto");

  // Conservar la vista previa real y simular los cambios de calendario sin tocar el reloj del servidor.
  const rows = [
    { periodoId: 71, desde: (fiscal - 1) + "-12-20", hasta: fiscal + "-01-15", estado: "cerrado" },
    { periodoId: 72, desde: fiscal + "-02-01", hasta: fiscal + "-02-27", estado: "abierto" },
    { periodoId: 73, desde: fiscal + "-03-01", hasta: fiscal + "-03-15", estado: "programado" },
  ];
  let empty = false;
  let current = "suspendido";
  await page.route("**/api/v1/periodos?ejercicioId=" + actual.ejercicioId, route => {
    const json = empty ? [] : rows.map(row => ({
      ...row, ejercicioId: actual.ejercicioId, anio: fiscal, moneda: actual.moneda, tenantId: 101, revision: 1,
      zonaHoraria: "America/Santo_Domingo", enPlazo: row.estado === "abierto", admiteCaptura: row.estado === "abierto",
      acciones: row.estado === "abierto" ? ["suspender"] : [],
    }));
    return route.fulfill({ json });
  });
  await page.route("**/periodos/*/consolidaciones/elegibilidad", route => {
    const periodoId = Number(new URL(route.request().url()).pathname.split("/").at(-3));
    const row = rows.find(p => p.periodoId === periodoId)!;
    return route.fulfill({ json: { ...actual, periodoId, revisionPeriodo: current === "abierto" ? 3 : 2,
      estadoPeriodo: periodoId === 72 ? current : row.estado } });
  });
  await page.getByRole("link", { name: "Consolidación", exact: true }).click();
  await expect(period.locator("option:checked")).toHaveText("20/12/" + (fiscal - 1) + " – 15/01/" + fiscal + " (Cerrado)");
  await expect(generate).toBeEnabled();
  await period.selectOption("73");
  await expect(period.locator("option:checked")).toHaveText("01/03/" + fiscal + " – 15/03/" + fiscal + " (Programado)");
  await expect(generate).toBeDisabled();
  await period.selectOption("72");
  const text = "01/02/" + fiscal + " – 27/02/" + fiscal;
  await expect(period.locator("option:checked")).toHaveText(text + " (Suspendido)");
  await page.getByRole("button", { name: "Guardar periodo de consolidación para después" }).click();
  await page.route("**/api/v1/periodos?ejercicioId=" + actual.ejercicioId, route => route.abort(), { times: 1 });
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("No se pudo consultar el periodo");
  await page.getByRole("button", { name: "Actualizar elegibilidad" }).click();
  await expect(period.locator("option:checked")).toHaveText(text + " (Suspendido)");
  await expect(generate).toBeDisabled();
  await page.route("**/periodos/72/consolidaciones/elegibilidad", route => route.abort(), { times: 1 });
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("No se pudo consultar el periodo");
  await page.getByRole("button", { name: "Eliminar la copia de periodo de consolidación" }).click();
  await expect(period).toHaveValue("72");
  await page.getByRole("button", { name: "Actualizar elegibilidad" }).click();
  await expect(period.locator("option:checked")).toHaveText(text + " (Suspendido)");
  await expect(generate).toBeDisabled();
  await page.setViewportSize({ width: 320, height: 720 });
  const shown = page.locator(".wrapped-select").filter({ has: period }).locator("span[aria-hidden=true]");
  await expect(shown).toHaveText(text + " (Suspendido)");
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("periodo-suspendido.png"), fullPage: true });
  current = "abierto";
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(period.locator("option:checked")).toHaveText(text + " (Abierto)");
  await expect(period).toHaveValue("72");
  await expect(generate).toBeEnabled();
  await page.route("**/periodos/72/consolidaciones", route => route.fulfill({ status: 422, json: {} }));
  const command = page.waitForRequest(r => r.url().endsWith("/periodos/72/consolidaciones") && r.method() === "POST");
  await generate.click();
  expect(String((await command).postDataJSON().revisionEsperada)).toBe("3");
  await expect(page.getByRole("alert")).toContainText("rechazó el corte");
  empty = true;
  await page.getByText("Actualizar elegibilidad").click();
  await expect(period.locator("option:checked")).toHaveText("Sin periodos disponibles");
  await expect(period).toBeDisabled();
  await expect(generate).toHaveCount(0);
});

test("no genera un corte si falta enviar un borrador o reenviar su corrección", async ({ page }) => {
  let corrected = false;
  await page.route("**/consolidaciones/elegibilidad", async route => {
    const response = await route.fetch();
    const data = await response.json();
    data.requerimientos = data.requerimientos.filter((item: { elegible: boolean }) => !item.elegible);
    if (corrected) data.requerimientos[0].estado = "corregido";
    await route.fulfill({ response, json: data });
  });
  await page.goto("/#consolidacion");
  await access(page, "admin-a", "ADMIN_A", { open: "consolidacion" });
  await expect(page.locator(".plan-preview dd")).toHaveText(["0.00 DOP", "0 de 1", "1", "0"]);
  await expect(page.getByRole("button", { name: "Generar consolidado" })).toBeDisabled();
  await page.getByLabel("Estado del requerimiento").selectOption("borrador");
  await expect(page.locator(".plan-subtotal")).toContainText("Solicitudes visibles 1 de 1");
  await expect(page.locator(".plan-rows")).toContainText("La solicitud aún no se ha enviado a revisión.");
  corrected = true;
  await page.getByText("Actualizar elegibilidad").click();
  await expect(page.locator(".plan-rows")).toContainText("Falta reenviar la solicitud corregida a revisión.");
  await expect(page.getByRole("button", { name: "Generar consolidado" })).toBeDisabled();
});

test("sin el rol administrador la ruta queda restringida", async ({ page }) => {
  await page.goto("/#consolidacion");
  await access(page, "planificador-a", "USER_A", { open: "consolidacion" });
  await expect(page.getByRole("heading", { name: "Acceso denegado" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Consolidación" })).toHaveCount(0);
});
