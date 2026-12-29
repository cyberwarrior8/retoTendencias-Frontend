import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { access, answerExit } from "./support";

const folder = process.env.PACC_CAPTURE_DIR!;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const draft = (page: Page, id: string) => page.getByRole("article").filter({ hasText: id });
const capture = async (page: Page, name: string) => {
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: join(folder, name + ".png"), fullPage: true });
};

async function keyboard(page: Page, name: string) {
  const target = button(page, name);
  for (let i = 0; i < 20 && !await target.evaluate(el => el === document.activeElement); i++) {
    await page.keyboard.press("Tab");
  }
  await expect(target).toBeFocused();
  await page.keyboard.press("Enter");
}

async function create(page: Page) {
  await button(page, "Nuevo requerimiento").click();
  for (const name of ["Proyecto", "Fuente", "Área", "Responsable"])
    await page.getByRole("combobox", { name, exact: true }).selectOption({ index: 1 });
  const result = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/requerimientos"));
  await button(page, "Guardar borrador").click();
  const response = await result;
  expect(response.status()).toBe(201);
  const header = await response.json();
  expect(String(header.anio)).toBe(process.env.PACC_CAPTURE_YEAR);
  expect(String(header.periodoId)).toBe(process.env.PACC_CAPTURE_PERIOD);
  await expect(page.getByRole("status")).toContainText("Revisión 1");
  await button(page, "Detalle trimestral").click();
  return String(header.requerimientoId);
}

async function reopen(page: Page, id: string, name: string) {
  await page.reload();
  const data = page.waitForResponse(r => r.request().method() === "GET" && r.url().endsWith("/" + id + "/lineas"));
  await draft(page, id).getByRole("button", { name: "Detalle trimestral" }).click();
  const response = await data;
  expect(response.status()).toBe(200);
  await expect(page.locator("fieldset .line-codes dd")).toHaveText(["Papel (14111507)", "Resma (RES)", "Útiles (211101)", "1"]);
  await expect(page.locator(".line-quarters strong")).toHaveText(["5.01", "15.02", "0.00", "0.00"]);
  await expect(page.locator(".line-total")).toContainText((name === "doble" ? "40.06" : "20.03") + " DOP");
  await expect(page.getByLabel("Rubro")).toHaveValue("Oficina");
  await expect(page.getByLabel("Descripción técnica")).toHaveValue("Resma");
  await capture(page, name);
  return response.json();
}

async function manual(page: Page) {
  await page.setViewportSize({ width: 320, height: 760 });
  await button(page, "Agregar línea").click();
  await page.getByLabel("Nombre o código").fill("PAPEL");
  await button(page, "Buscar").click();
  await page.getByRole("button", { name: /^PAPEL/ }).click();
  await page.getByLabel("Rubro").focus();
  for (const input of ["Oficina", "10.015", "Resma", "0.5", "1.5", "0", "0"]) {
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type(input);
    await page.keyboard.press("Tab");
  }
  await keyboard(page, "Guardar detalle");
  const price = page.getByLabel("Precio unitario");
  await expect(price).toBeFocused();
  await expect(price).toHaveAccessibleDescription(/dos decimales/);
  await capture(page, "precision");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("10.01");
  const attempts: string[] = [];
  const endpoint = "**/api/v1/requerimientos/*/lineas";
  await page.route(endpoint, route => {
    attempts.push(route.request().postData()!);
    return attempts.length === 1 ? route.abort() : route.continue();
  }, { times: 2 });
  await keyboard(page, "Guardar detalle");
  await expect(page.getByRole("alert")).toContainText("aún no aparece");
  await expect(page.getByRole("alert")).toBeFocused();
  await expect(price).toHaveValue("10.01");
  await capture(page, "sin-red");
  await keyboard(page, "Reintentar el mismo envío");
  await expect(page.getByRole("status")).toContainText("Revisión 2");
  expect(attempts).toEqual([attempts[0], attempts[0]]);
  await page.setViewportSize({ width: 1280, height: 820 });
}

async function send(page: Page, accepted: boolean) {
  await button(page, "Enviar a revisión").click();
  const result = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/acciones"));
  await button(page, "Confirmar envío").click();
  const response = await result;
  expect(response.status()).toBe(accepted ? 200 : 409);
  if (accepted) {
    await expect(page.getByRole("status")).toContainText("Envío confirmado. Revisión 3 por 20.03 DOP");
    await button(page, "Ver en revisión").click();
    await expect(page.getByRole("article")).toContainText("20.03 DOP");
    await capture(page, "bandeja");
  } else {
    expect((await response.json()).code).toBe("PRESUPUESTO_INSUFICIENTE");
    await expect(page.getByRole("alert")).toContainText("techo PROYECTO es insuficiente");
    await expect(page.locator(".line-total")).toContainText("20.04 DOP");
    await capture(page, "saldo");
  }
}

async function batch(page: Page, name: "csv" | "xlsx" | "doble") {
  await button(page, "Importar líneas").click();
  const input = page.locator('input[type="file"]');
  const preview = button(page, "Prevalidar archivo");
  const rows = page.getByRole("article");
  if (name === "csv") {
    await input.setInputFiles(join(folder, "mixta.csv"));
    await preview.click();
    await expect(page.locator(".import-editor .inline-facts")).toHaveText("Filas validadas 1 Aplicadas 0 Errores 2");
    await expect(rows.first()).toContainText("Fila 3 codigo_insumo");
    await expect(rows.last()).toContainText("Fila 4 cantidad_t2");
    await expect(button(page, "Revisar reemplazo")).toHaveCount(0);
    await capture(page, "mixta");
  } else if (name === "xlsx") {
    await page.getByRole("combobox", { name: "Formato", exact: true }).selectOption("xlsx");
    for (const [cell, value, field, code] of [
      ["G2", "#REF!", "cantidad_t2", "CELDA_ERROR"],
      ["E2", "#VALUE!", "precio_unitario", "CELDA_ERROR"],
      ["H2", "=1+2", "cantidad_t3", "FORMULA_NO_PERMITIDA"],
    ]) {
      await input.setInputFiles(join(folder, cell + ".xlsx"));
      const pending = page.waitForResponse(r => r.request().method() === "POST" && r.url().includes("/importaciones/prevalidar?"));
      await preview.click();
      const response = await pending;
      expect(response.status()).toBe(422);
      await expect(page.locator(".import-editor .inline-facts")).toHaveText("Filas validadas 0 Aplicadas 0 Errores 1");
      await expect(rows).toContainText("Fila 2 " + field);
      await expect(rows).toContainText(code);
      await expect(page.locator(".import-row code")).toHaveText(value);
      await expect(button(page, "Revisar reemplazo")).toHaveCount(0);
      await capture(page, cell);
    }
  }
  await input.setInputFiles(name === "doble" ? join(folder, "doble.csv") : "public/plantillas/lineas." + name);
  await preview.click();
  await expect(page.getByRole("status")).toContainText("Prevalidación completa");
  await button(page, "Revisar reemplazo").click();
  let lost = "";
  if (name === "csv") {
    await page.route("**/api/v1/requerimientos/*/importaciones?*", async route => {
      lost = new URL(route.request().url()).searchParams.get("referenciaOperacion")!;
      expect((await route.fetch()).status()).toBe(200);
      await route.abort();
    }, { times: 1 });
  }
  if (name === "xlsx") {
    await page.route("**/api/v1/requerimientos/*/importaciones?*", route => route.abort(), { times: 1 });
  }
  const lookup = name === "csv" && page.waitForResponse(r => r.request().method() === "GET" &&
    !!lost && r.url().endsWith("/importaciones/" + lost));
  await button(page, "Confirmar reemplazo").click();
  if (name === "xlsx") {
    const retry = button(page, "Reintentar el mismo envío");
    await expect(retry).toBeEnabled();
    const check = /\/api\/v1\/(periodos\/\d+|requerimientos\/[\w-]+)$/;
    await page.route(check, async route => {
      const response = await route.fetch();
      const fields = route.request().url().includes("/periodos/")
        ? { estado: "suspendido", admiteCaptura: false, acciones: [] } : { estadoPeriodo: "suspendido" };
      await route.fulfill({ response, json: { ...await response.json(), ...fields } });
    }, { times: 1 });
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(retry).toBeDisabled();
    await expect(button(page, "Consultar lote")).toBeEnabled();
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(retry).toBeEnabled();
    await retry.click();
  }
  await expect(page.getByRole("status")).toContainText("Lote confirmado. Revisión 2");
  if (lookup) expect((await lookup).status()).toBe(200);
  const count = name === "doble" ? 2 : 1;
  await expect(page.locator(".line-total")).toContainText("Filas validadas " + count + " Aplicadas " + count);
  await capture(page, "lote-" + name);
  await button(page, "Ver detalle actual").click();
  await expect(page.getByLabel("Línea seleccionada").locator("option")).toHaveCount(count);
}

async function concurrent(page: Page, admin: Page) {
  await button(page, "Cambiar insumo").click();
  await page.getByRole("button", { name: /^CAMBIO/ }).click();
  await admin.goto("/#catalogo");
  await access(admin, "admin-a", "ADMIN_A", { open: "catalogo" });
  await button(admin, "Editar CAMBIO").click();
  await admin.getByLabel("Estado").selectOption("INACTIVO");
  await admin.getByLabel("Vigente desde").fill("2000-01-02");
  await button(admin, "Guardar insumo").click();
  await expect(admin.getByText(/Revisión 2 INACTIVO/)).toBeVisible();
  await button(page, "Guardar detalle").click();
  await expect(page.getByRole("alert")).toContainText("Línea 1. El insumo ya no está vigente");
  await expect(page.getByLabel("Cantidad T2")).toHaveValue(/^1\.50*$/);
  await capture(page, "vigencia");
  await button(page, "Cambiar insumo").click();
  await expect(page.getByRole("button", { name: /^CAMBIO/ })).toHaveCount(0);
  await page.getByRole("button", { name: /^PAPEL/ }).click();
  await page.getByLabel("Precio unitario").fill("8.25");
  await admin.goto("/#periodos");
  await button(admin, "Suspender").click();
  await admin.getByLabel("Motivo del cambio").fill("Revisión de solicitudes");
  writeFileSync(join(folder, "cerrar"), "");
  await button(admin, "Confirmar").click();
  await expect.poll(() => existsSync(join(folder, "bloqueado")), { timeout: 12_000 }).toBe(true);
  const saved = page.waitForResponse(r => r.request().method() === "PUT" && r.url().endsWith("/lineas"));
  await button(page, "Guardar detalle").click();
  const rejected = await saved;
  expect(rejected.status()).toBe(409);
  expect((await rejected.json()).code).toBe("PERIODO_NO_DISPONIBLE");
  await expect(admin.getByRole("article")).toContainText("Suspendido");
  await expect(page.getByRole("alert")).toContainText("El periodo está cerrado");
  await expect(page.getByLabel("Precio unitario")).toHaveValue("8.25");
  await expect(button(page, "Guardar detalle")).toBeDisabled();
  await capture(page, "cierre");
}

test("QA-02-01 · CU-020 del formulario y la plantilla al saldo y al cierre", async ({ page, browser, baseURL }) => {
  test.skip(!folder, "Ejecutar con tests/run_capture.py y la base sintética desechable");
  test.setTimeout(150_000);
  page.setDefaultTimeout(10_000);
  await page.goto("/#requerimientos");
  await access(page, "planificador-a", "USER_A", { open: "requerimientos" });
  const newDraft = button(page, "Nuevo requerimiento");
  await newDraft.click();
  const area = page.getByRole("combobox", { name: "Área", exact: true });
  const [proposed] = await area.selectOption({ index: 1 });
  const back = button(page, "Volver a borradores");
  await answerExit(page, () => back.click());
  await expect(area).toHaveValue(proposed);
  await answerExit(page, () => back.click(), true);
  await expect(newDraft).toBeVisible();
  const id = await create(page);
  await manual(page);
  const snapshots = { manual: await reopen(page, id, "manual") };
  await send(page, true);
  await expect(button(page, "En revisión")).toHaveAttribute("aria-pressed", "true");
  await expect(draft(page, id)).toBeVisible();
  await button(page, "Borradores").click();
  await expect(newDraft).toBeEnabled();
  await expect(draft(page, id)).toHaveCount(0);
  for (const name of ["csv", "xlsx", "doble"] as const) {
    const key = await create(page);
    await batch(page, name);
    Object.assign(snapshots, { [name]: await reopen(page, key, name) });
    if (name === "csv") {
      await page.getByLabel("Precio unitario").fill("10.02");
      await button(page, "Guardar detalle").click();
      await expect(page.getByRole("status")).toContainText("Revisión 3");
      await send(page, false);
      await page.reload();
      await expect(draft(page, key)).toContainText("20.04 DOP");
    } else if (name === "xlsx") {
      await button(page, "Volver a borradores").click();
    }
  }
  writeFileSync(join(folder, "capturas.json"), JSON.stringify(snapshots));
  const admin = await browser.newPage({ baseURL });
  try { await concurrent(page, admin); }
  finally { await admin.close(); }
});
