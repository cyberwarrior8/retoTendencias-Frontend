import { expect, test, type Page, type TestInfo } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { access, appearance } from "./support";

test.skip(process.env.PACC_EJECUCION_DEMO !== "1", "Utilizar tests/fixtures/ejecucion.py");

const path = "**/api/v1/compras/solicitudes/*/ejecucion";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const entry = (page: Page, name: string) => page.getByRole("listitem", { name, exact: true });

async function open(page: Page) {
  await button(page, "Expedientes (1)").click();
  await page.getByRole("button", { name: /^Ver expediente/ }).click();
  await button(page, "Ver ejecución").click();
  await expect(page.getByRole("region", { name: "Historial confirmado" })).toBeVisible();
  await expect(page.getByRole("region", { name: /^Expediente / })).toContainText(
    "Versión de origen " + process.env.PACC_VERSION + " Grupo " + process.env.PACC_GROUP);
}

async function login(page: Page, name: string, secret: string) {
  await page.goto("/#compras");
  await access(page, name, secret, { open: "compras" });
  await open(page);
}

async function fill(page: Page, previous: string, type: string, number: string, amount: string, quantity?: string) {
  const parent = previous ? entry(page, previous) : page.getByRole("region", { name: "Historial confirmado" });
  await parent.getByRole("button", { name: "Registrar " + type }).click();
  await page.getByLabel("Número del documento").fill(number);
  await page.getByLabel("Fecha del documento").fill(process.env.PACC_YEAR + "-02-05");
  await page.getByLabel("Importe en DOP").fill(amount);
  if (quantity) await page.getByLabel("Cantidad en RES").fill(quantity);
  else await expect(page.getByLabel("Cantidad en RES")).toHaveCount(0);
}

async function save(page: Page, title: string) {
  await button(page, "Confirmar registro").click();
  await expect(entry(page, title)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

async function conflict(page: Page, reason: string) {
  const response = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/ejecucion"));
  await button(page, "Confirmar registro").click();
  expect((await response).status()).toBe(409);
  await expect(page.getByRole("alert")).toContainText(reason);
  await expect(page.getByRole("alert")).toBeFocused();
}

async function check(page: Page, info: TestInfo, name: string) {
  const modal = page.getByRole("dialog");
  if (await modal.count()) {
    await expect.poll(() => page.locator(".module-links a[aria-current]").evaluate(link => {
      const rect = link.getBoundingClientRect();
      const list = link.closest(".module-links")!.getBoundingClientRect();
      return rect.left >= list.left - 1 && rect.right <= list.right + 1;
    })).toBe(true);
  }
  await page.screenshot({ path: info.outputPath(name + ".png"), fullPage: !(await modal.count()) });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
    Array.from(document.querySelectorAll("dialog")).every(el => el.scrollWidth <= el.clientWidth))).toBe(true);
  const report = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(report.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
}

test.describe("FE-06-02 · ESC-034", () => {
  test.describe.configure({ mode: "serial" });

  test("orden recuperada, contrato y entregas parciales con límites por origen", async ({ page }, info) => {
    await login(page, "compras-a", "BUYER");
    await expect(page.getByText("Todavía no hay documentos de ejecución.")).toBeVisible();
    const bodies: string[] = [];
    await page.route(path, async route => {
      if (route.request().method() !== "POST") return route.continue();
      bodies.push(route.request().postData()!);
      return bodies.length === 1 ? route.abort() : route.continue();
    });
    await fill(page, "", "orden", "oc-1", "7.51", "1.5001");
    await expect(page.locator('.movement-fields small:visible')).toHaveCount(0);
    await expect(page.getByLabel("Importe en DOP")).toHaveAttribute("placeholder", "Ej. 15.00");
    await expect(page.getByLabel("Importe en DOP")).toHaveAccessibleDescription(/Hasta dos decimales/);
    await expect(page.locator("#hint-importe")).toBeHidden();
    await page.getByLabel("Proveedor (opcional)").fill("Mi proveedor");
    await button(page, "Guardar para después").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await button(page, "Registrar orden").click();
    await expect(page.getByLabel("Proveedor (opcional)")).toHaveValue("Mi proveedor");
    await expect(page.getByLabel("Número del documento")).toHaveValue("oc-1");
    await expect(page.getByLabel("Cantidad en RES")).toHaveValue("1.5001");
    await page.getByLabel("Proveedor (opcional)").clear();
    await button(page, "Confirmar registro").click();
    await expect(page.getByLabel("Cantidad en RES")).toBeFocused();
    expect(bodies).toHaveLength(0);
    await page.getByLabel("Cantidad en RES").fill("1.5");
    await button(page, "Confirmar registro").click();
    await expect(page.getByRole("alert")).toContainText("Aún no consta");
    await expect(page.getByLabel("Importe en DOP")).not.toBeEditable();
    await button(page, "Reintentar la misma operación").click();
    await expect(entry(page, "Orden OC-1")).toBeVisible();
    expect(bodies).toEqual([bodies[0], bodies[0]]);
    expect(await page.evaluate(() => sessionStorage.getItem("pacc.formularios.v1") ?? "")).not.toContain("oc-1");
    const stored = () => page.evaluate(() => sessionStorage.getItem("pacc.formularios.v1") ?? "");
    await fill(page, "Orden OC-1", "recepción", "REC-DIRECTA", "7.51", "1.5");
    await button(page, "Guardar para después").click();
    await fill(page, "Orden OC-1", "contrato", "CT-1", "7.51", "1.5");
    const discard = page.getByRole("checkbox", { name: "Descartar esa copia al confirmar el registro" });
    await expect(button(page, "Confirmar registro")).toBeDisabled();
    await discard.check();
    await button(page, "Guardar para después").click();
    await entry(page, "Orden OC-1").getByRole("button", { name: "Registrar contrato" }).click();
    await expect(discard).not.toBeChecked();
    expect(await stored()).toContain("REC-DIRECTA");
    await discard.check();
    await page.route(path, route => route.request().method() === "POST" ? route.fallback() : route.abort(), { times: 2 });
    await button(page, "Confirmar registro").click();
    await expect(page.getByRole("alert")).toContainText("No se pudo verificar");
    expect(await stored()).toContain("REC-DIRECTA");
    page.once("dialog", prompt => prompt.accept());
    await button(page, "Cerrar").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(entry(page, "Contrato CT-1")).toBeVisible();
    expect(await stored()).not.toContain("REC-DIRECTA");
    expect(await stored()).not.toContain("CT-1");
    expect(bodies).toHaveLength(3);
    await fill(page, "Contrato CT-1", "recepción", "REC-1", "4.", "0.7500");
    await expect(page.getByLabel("Importe en DOP")).toHaveValue("4.00");
    await save(page, "Recepción REC-1");
    await expect(entry(page, "Contrato CT-1")).toContainText("Aplicado 4.00 DOP 0.75 RES");
    await expect(entry(page, "Contrato CT-1")).toContainText("Disponible 3.51 DOP 0.75 RES");
    await check(page, info, "parcial");
    await fill(page, "Contrato CT-1", "recepción", "REC-2", "3.51", "0.75");
    await save(page, "Recepción REC-2");
    await expect(entry(page, "Contrato CT-1")).toContainText("Sin saldo");
    await entry(page, "Recepción REC-2").getByRole("button", { name: "Origen Contrato CT-1" }).click();
    await expect(entry(page, "Contrato CT-1")).toBeFocused();
    await button(page, "Volver a compras").click();
    await expect(button(page, "Ver ejecución")).toBeVisible();
  });

  test("factura duplicada, pago sin respuesta y segundo pago rechazado por saldo", async ({ page, browser, baseURL }, info) => {
    await login(page, "compras-a", "BUYER");
    await fill(page, "Recepción REC-1", "factura", "FAC-1", "4.0");
    await save(page, "Factura FAC-1");
    await fill(page, "Recepción REC-2", "factura", "fac-1", "3.51");
    await conflict(page, "Número duplicado");
    await expect(page.getByLabel("Número del documento")).toHaveValue("fac-1");
    await page.getByLabel("Número del documento").fill("FAC-2");
    await save(page, "Factura FAC-2");
    const context = await browser.newContext({ baseURL });
    const other = await context.newPage();
    try {
      await login(other, "segundo-compras-a", "SECOND");
      await fill(other, "Factura FAC-1", "pago", "P-2", "3.00");
      await fill(page, "Factura FAC-1", "pago", "P-1", "3");
      const amount = page.getByLabel("Importe en DOP");
      for (const text of ["15", "15.", "15.0", "15.00"]) {
        await amount.fill(text);
        await expect(amount).toHaveValue(text);
        await amount.press("Tab");
        await expect(amount).toHaveValue("15.00");
      }
      await button(page, "Guardar para después").click();
      await entry(page, "Factura FAC-1").getByRole("button", { name: "Registrar pago" }).click();
      await expect(amount).toHaveValue("15.00");
      const viewport = page.viewportSize();
      await check(page, info, "pago-recuperado");
      await page.setViewportSize({ width: 320, height: 720 });
      await check(page, info, "pago-movil");
      if (viewport) await page.setViewportSize(viewport);
      await amount.fill("3.");
      let posts = 0;
      let interruptRead = true;
      await page.route(path, async route => {
        if (route.request().method() === "POST" && posts++ === 0) {
          expect(route.request().postDataJSON().importe).toBe("3.00");
          expect((await route.fetch()).status()).toBe(200);
          return route.abort();
        }
        if (route.request().method() === "GET" && interruptRead) {
          interruptRead = false;
          return route.abort();
        }
        return route.continue();
      });
      await button(page, "Confirmar registro").click();
      await expect(page.getByRole("alert")).toContainText("No se pudo verificar");
      await expect(button(page, "Reintentar la misma operación")).toHaveCount(0);
      await button(page, "Consultar resultado").click();
      await expect(entry(page, "Pago P-1")).toBeVisible();
      expect(posts).toBe(1);
      await conflict(other, "El importe acumulado supera");
      await expect(other.getByRole("dialog")).toContainText("Disponible 1.00 DOP");
      await expect(other.getByLabel("Importe en DOP")).toHaveValue("3.00");
      await check(other, info, "rechazo");
      await other.getByLabel("Importe en DOP").fill("1.00");
      await save(other, "Pago P-2");
      await fill(page, "Factura FAC-2", "pago", "P-3", "2.00");
      await save(page, "Pago P-3");
      await page.reload();
      await open(page);
      await expect(page.getByText("Historial confirmado (9)")).toBeVisible();
      await expect(page.getByText("Pendiente de pago 1.51 DOP")).toBeVisible();
      await expect(page.getByText("Pendiente de pago 1.51 DOP")).toHaveAttribute("data-tone", "pending");
      await expect(entry(page, "Factura FAC-1")).toContainText("Disponible 0.00 DOP");
    } finally { await context.close(); }
  });

  test("consulta móvil sin registro y cambio de institución", async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 760 });
    await login(page, "presupuesto-a", "READER");
    await appearance(page, "dark");
    await expect(page.getByText("Solo consulta", { exact: true })).toBeVisible();
    await expect(entry(page, "Factura FAC-2")).toContainText("Disponible 1.51 DOP");
    await expect(page.getByRole("button", { name: /^Registrar / })).toHaveCount(0);
    await check(page, info, "lector");
    await access(page, "planificador-b", "USER_B", { change: true, open: "compras" });
    await expect(page.getByText("Aún no hay líneas publicadas.")).toBeVisible();
    await expect(page.getByRole("region", { name: "Historial confirmado" })).toHaveCount(0);
    await button(page, "Expedientes (0)").click();
    await expect(page.getByText("Aún no hay expedientes.")).toBeVisible();
  });
});
