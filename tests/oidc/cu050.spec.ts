import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { access } from "./support";

const { PACC_CU050: step, PACC_VERSION: version, PACC_GROUP: group } = process.env;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const article = (page: Page, name: string) => page.getByRole("article", { name, exact: true });
const line = (page: Page) => article(page, "Versión " + version + " Grupo " + group);
const entry = (page: Page, name: string) => page.getByRole("listitem", { name, exact: true });
const folder = (page: Page) => page.getByRole("region", { name: /^Expediente / });
const post = (page: Page, end: string) => page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith(end));
const fiscalYear = "Ejercicio " + process.env.PACC_YEAR;
const first = "Constancia 1.txt Versión 1";
const second = "Constancia 2.txt Versión 2";
const contents = (sc: string, detail: string) => Buffer.from(sc + " / OC-1 / FAC-1 / " + detail + "\n");

async function choose(page: Page, secondBuyer: boolean) {
  await page.goto("/#compras");
  await access(page, secondBuyer ? "segundo-compras-a" : "compras-a", secondBuyer ? "SECOND" : "BUYER", { open: "compras" });
  await expect(line(page)).toContainText(fiscalYear);
  await expect(line(page)).toContainText("2 orígenes");
  await expect(line(page)).toContainText("7.51 DOP");
  await line(page).getByRole("button", { name: "Crear expediente", exact: true }).click();
  await page.getByRole("combobox", { name: "Modalidad de contratación" }).selectOption(secondBuyer ? "DEMO-B" : "DEMO-A");
}

async function request(page: Page) {
  await button(page, "Generar solicitud").click();
  const failed = post(page, "/solicitud");
  await button(page, "Confirmar solicitud").click();
  const refusal = await failed;
  expect(refusal.status()).toBe(503);
  expect((await refusal.json()).code).toBe("AUDITORIA_NO_DISPONIBLE");
  await expect(page.getByRole("alert")).toContainText("Aún no consta");
  await expect(folder(page)).toContainText("Pendiente de solicitud");
  await expect(button(page, "Ver ejecución")).toHaveCount(0);
  const repeated = post(page, "/solicitud");
  await button(page, "Reintentar la misma operación").click();
  const confirmed = await repeated;
  expect(confirmed.status()).toBe(200);
  expect(confirmed.request().postData()).toBe(refusal.request().postData());
  const data = await confirmed.json();
  expect(data.solicitud.referenciaOperacion).toBe(confirmed.request().postDataJSON().referenciaOperacion);
  await expect(folder(page)).toContainText("Solicitud " + data.solicitud.numero);
  return String(data.solicitud.numero);
}

async function draft(page: Page, origin: string, kind: string, number: string, amount: string, quantity?: string) {
  const parent = origin ? entry(page, origin) : page.getByRole("region", { name: "Historial confirmado" });
  await parent.getByRole("button", { name: "Registrar " + kind }).click();
  await page.getByLabel("Número del documento").fill(number);
  await page.getByLabel("Fecha del documento").fill(process.env.PACC_YEAR + "-02-08");
  await page.getByLabel("Importe en DOP").fill(amount);
  if (quantity) await page.getByLabel("Cantidad en RES").fill(quantity);
}

async function save(page: Page, name: string) {
  await button(page, "Confirmar registro").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(entry(page, name)).toBeVisible();
}

async function rejected(page: Page, code: string) {
  const waiting = post(page, "/ejecucion");
  await button(page, "Confirmar registro").click();
  const response = await waiting;
  expect(response.status()).toBe(409);
  expect((await response.json()).code).toBe(code);
  await expect(page.getByRole("alert")).toBeFocused();
}

async function execute(page: Page, concurrent: Page) {
  await button(page, "Ver ejecución").click();
  await draft(page, "", "orden", "OC-1", "7.51", "1.50");
  await save(page, "Orden OC-1");
  await draft(page, "Orden OC-1", "contrato", "CT-1", "7.51", "1.50");
  await save(page, "Contrato CT-1");
  await draft(page, "Contrato CT-1", "recepción", "REC-1", "4.00", "0.75");
  await save(page, "Recepción REC-1");
  await expect(entry(page, "Contrato CT-1")).toContainText("Disponible 3.51 DOP 0.75 RES");
  await draft(page, "Recepción REC-1", "factura", "FAC-1", "3.00");
  await save(page, "Factura FAC-1");
  await draft(page, "Recepción REC-1", "factura", "fac-1", "1.00");
  await rejected(page, "NUMERO_DUPLICADO");
  await expect(page.getByRole("dialog")).toContainText("Disponible 1.00 DOP");
  await page.getByLabel("Número del documento").fill("FAC-2");
  await save(page, "Factura FAC-2");
  await button(concurrent, "Actualizar compras").click();
  await button(concurrent, "Ver ejecución").click();
  await draft(concurrent, "Factura FAC-1", "pago", "P-2", "2.00");
  await draft(page, "Factura FAC-1", "pago", "P-1", "2.00");
  await save(page, "Pago P-1");
  await rejected(concurrent, "IMPORTE_EXCEDIDO");
  await expect(concurrent.getByRole("dialog")).toContainText("Disponible 1.00 DOP");
  await expect(concurrent.getByLabel("Importe en DOP")).toHaveValue("2.00");
  await concurrent.getByLabel("Importe en DOP").fill("1.00");
  await save(concurrent, "Pago P-2");
  await button(page, "Actualizar historial").click();
  await expect(page.getByText("Historial confirmado (7)")).toBeVisible();
  await expect(page.getByText("Pendiente de pago 1.00 DOP")).toBeVisible();
}

async function download(page: Page, version: string, expected: Buffer) {
  const transfer = page.waitForEvent("download");
  await article(page, version).getByRole("button", { name: /Descargar versión/ }).click();
  const file = await transfer;
  expect(file.suggestedFilename()).toBe(version.replace(/ Versión \d+$/, ""));
  expect(await readFile(await file.path())).toEqual(expected);
}

async function attach(page: Page, sc: string) {
  await button(page, "Volver a compras").click();
  await button(page, "Ver documentos").click();
  await expect(folder(page)).toContainText(sc);
  await button(page, "Adjuntar documento").click();
  const file = page.locator("input[type=file]");
  const original = contents(sc, "P-1");
  const transfers: string[] = [];
  await page.route("**/api/v1/expedientes/*/cargas/*/contenido", async route => {
    transfers.push(route.request().url());
    if (transfers.length === 1) return route.abort();
    if (transfers.length === 2) {
      expect((await route.fetch()).status()).toBe(200);
      return route.abort();
    }
    return route.continue();
  });
  await file.setInputFiles({ name: "Constancia 1.pdf", mimeType: "application/pdf", buffer: original });
  await button(page, "Subir archivo").click();
  await expect(page.getByRole("alert")).toContainText("PDF");
  expect(transfers).toHaveLength(0);
  await file.setInputFiles({ name: "Constancia 1.txt", mimeType: "text/plain", buffer: original });
  await page.getByLabel("Vigente hasta").fill("2001-12-31");
  await button(page, "Subir archivo").click();
  await expect(page.getByRole("alert")).toContainText("Carga pendiente");
  await expect(page.getByText(/Se conserva /)).toContainText("Constancia 1.txt");
  await button(page, "Reintentar transferencia").click();
  await expect(article(page, first)).toContainText("Vencida");
  expect(transfers).toEqual([transfers[0], transfers[0]]);
  await article(page, first).getByRole("button", { name: "Nueva versión" }).click();
  const updated = contents(sc, "P-1 y P-2");
  await file.setInputFiles({ name: "Constancia 2.txt", mimeType: "text/plain", buffer: updated });
  await button(page, "Subir archivo").click();
  await expect(article(page, second)).toContainText("Vigente");
  await expect(article(page, first)).toContainText("Histórica");
  expect(transfers).toHaveLength(3);
  await download(page, first, original);
  await download(page, second, updated);
}

test("CU-050 · dos compradores, solicitud recuperada, pagos y dos versiones", async ({ page, browser, baseURL }, info) => {
  test.skip(step !== "registro", "Usar la primera fase de tests/fixtures/cu050.py");
  const context = await browser.newContext({ baseURL });
  const other = await context.newPage();
  try {
    const attempts = [0, 0];
    [page, other].forEach((current, index) => current.on("request", req => {
      if (req.method() === "POST" && req.url().endsWith("/compras/procesos")) attempts[index]++;
    }));
    await Promise.all([choose(page, false), choose(other, true)]);
    const both = Promise.all([post(page, "/procesos"), post(other, "/procesos")]);
    await Promise.all([button(page, "Confirmar creación").click(), button(other, "Confirmar creación").click()]);
    const [a, b] = await both;
    expect(a.request().postDataJSON().referenciaOperacion).not.toBe(b.request().postDataJSON().referenciaOperacion);
    expect([a.status(), b.status()].sort()).toEqual([200, 409]);
    const [buyer, concurrent, accepted, refused] = a.status() === 200
      ? [page, other, a, b] as const : [other, page, b, a] as const;
    const process = await accepted.json();
    expect(process.modalidad).toBe(accepted.request().postDataJSON().modalidad);
    expect((await refused.json()).code).toBe("PROCESO_ACTIVO");
    await expect(concurrent.getByRole("alert")).toContainText("Otro proceso");
    for (const current of [buyer, concurrent]) {
      await expect(folder(current)).toContainText("Expediente " + process.expedienteId);
      await expect(folder(current)).toContainText(process.referenciaOperacion);
      await expect(folder(current)).toContainText("Pendiente de solicitud");
    }
    expect(attempts).toEqual([1, 1]);
    await concurrent.screenshot({ path: info.outputPath("conflicto.png"), fullPage: true });
    const sc = await request(buyer);
    await execute(buyer, concurrent);
    await buyer.screenshot({ path: info.outputPath("ejecucion.png"), fullPage: true });
    await attach(buyer, sc);
    await buyer.screenshot({ path: info.outputPath("versiones.png"), fullPage: true });
  } finally { await context.close(); }
});

test("CU-050 · lectura histórica tras recuperar el plan y separación entre instituciones", async ({ page }, info) => {
  test.skip(step !== "lectura", "Usar la segunda fase de tests/fixtures/cu050.py");
  await page.goto("/#compras");
  await access(page, "presupuesto-a", "READER", { open: "compras" });
  await expect(line(page)).toContainText("Origen compartido con la versión " + process.env.PACC_PREVIOUS);
  await expect(line(page)).toContainText("Proceso activo");
  await expect(line(page)).toContainText(fiscalYear);
  await line(page).getByRole("button", { name: "Ver expediente " + process.env.PACC_FOLDER }).click();
  await expect(folder(page)).toContainText(fiscalYear);
  await expect(folder(page)).toContainText("Versión de origen " + process.env.PACC_PREVIOUS);
  const sc = process.env.PACC_SC!;
  await expect(folder(page)).toContainText("Solicitud " + sc);
  await button(page, "Ver ejecución").click();
  await expect(page.getByRole("region", { name: "Historial confirmado" })).toContainText(fiscalYear);
  await expect(page.getByText("Pendiente de pago 1.00 DOP")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Registrar / })).toHaveCount(0);
  await button(page, "Volver a compras").click();
  await button(page, "Ver documentos").click();
  await expect(article(page, first)).toContainText("Vencida");
  await expect(button(page, "Adjuntar documento")).toHaveCount(0);
  await expect(button(page, "Nueva versión")).toHaveCount(0);
  await download(page, first, contents(sc, "P-1"));
  await download(page, second, contents(sc, "P-1 y P-2"));
  await page.screenshot({ path: info.outputPath("lectura.png"), fullPage: true });
  // Las dos instituciones operan en el año en curso. Simular un ejercicio distinto
  // al cambiar de cuenta permite detectar si se reutiliza el año de la primera.
  const lists = /\/api\/v1\/compras\/(lineas|procesos)$/;
  const alternate = Number(process.env.PACC_YEAR) + 1;
  await page.route(lists, async route => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const rows = await response.json();
    for (const row of rows) {
      const source = row.proceso ?? row;
      expect(String(source.anio)).toBe(process.env.PACC_OTHER_YEAR);
      source.anio = alternate;
    }
    await route.fulfill({ response, json: rows });
  });
  await access(page, "planificador-b", "USER_B", { change: true, open: "compras" });
  await expect(page.getByRole("article")).toContainText("Ejercicio " + alternate);
  await button(page, "Expedientes (1)").click();
  const own = button(page, "Ver expediente " + process.env.PACC_OTHER_FOLDER);
  await expect(page.getByRole("article").filter({ has: own })).toContainText("Ejercicio " + alternate);
  await own.click();
  await expect(folder(page)).toContainText("Ejercicio " + alternate);
  await expect(folder(page)).not.toContainText(fiscalYear);
  await page.unroute(lists);
  await button(page, "Actualizar compras").click();
  await expect(folder(page)).toContainText("Ejercicio " + process.env.PACC_OTHER_YEAR);
  await expect(button(page, "Ver expediente " + process.env.PACC_FOLDER)).toHaveCount(0);
  await expect(page.getByText(/Constancia 1|Constancia 2/)).toHaveCount(0);
});
