import { expect, test } from "@playwright/test";
import { access } from "./support";

test.skip(process.env.PACC_AVANCE !== "1", "Utilizar tests/fixtures/avance.py");

test("GAP-05 · saldar FAC-25 conserva pendiente el hito formal", async ({ page }) => {
  const invoice = page.getByRole("listitem", { name: "Factura FAC-25", exact: true });
  const totals = page.getByRole("region", { name: "Acumulados confirmados" });
  async function check(paid: string, pending: string) {
    await expect(totals).toContainText("Pendiente de pago " + pending + " DOP");
    await expect(totals.locator("div").filter({ has: page.getByText("Pagado", { exact: true }) }).locator("dd")).toHaveText(paid);
    await expect(invoice).toContainText("Disponible " + pending + " DOP");
    const definition = totals.getByText("Cómo se calcula el saldo");
    await definition.press("Enter");
    await expect(totals.getByText("El hito «Ejecutado» del plan está pendiente de definición.")).toBeVisible();
    await definition.press("Enter");
  }
  await page.goto("/#compras");
  await access(page, "compras-a", "BUYER", { open: "compras" });
  await page.getByRole("button", { name: "Expedientes (1)" }).click();
  await page.getByRole("button", { name: /^Ver expediente/ }).click();
  await page.getByRole("button", { name: "Ver ejecución" }).click();
  await check("10.00", "15.00");
  await invoice.getByRole("button", { name: "Registrar pago" }).click();
  await page.getByLabel("Número del documento").fill("P-15");
  await page.getByLabel("Fecha del documento").fill(process.env.PACC_YEAR + "-02-05");
  await page.getByLabel("Importe en DOP").fill("15.00");
  await page.getByRole("button", { name: "Confirmar registro" }).click();
  await expect(page.getByRole("listitem", { name: "Pago P-15" })).toBeVisible();
  await check("25.00", "0.00");
  await expect(invoice.getByRole("button", { name: "Registrar pago" })).toHaveCount(0);
});
