import { expect, test, type Page } from "@playwright/test";
import { access } from "./support";

const phase = process.env.PACC_TECHOS;
const row = (page: Page, name: string) => page.getByRole("article", { name, exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
async function open(page: Page, admin = true) {
  page.setDefaultTimeout(10_000);
  await page.goto("/#techos");
  await access(page, admin ? "admin-a" : "planificador-a", admin ? "ADMIN_A" : "USER_A", { open: "techos" });
  await page.getByRole("combobox", { name: "Ejercicio fiscal" }).selectOption("1001");
  await expect(row(page, "Institución")).toBeVisible();
}
async function save(page: Page, value: string) {
  await page.getByLabel("Monto del techo").fill(value);
  await button(page, "Guardar techo").click();
}

test("GAP-01 · orientación para un planificador sin techos", async ({ page }) => {
  test.skip(phase !== "crear");
  await open(page, false);
  await expect(row(page, "Institución")).toContainText("Solicita el alta a la administración institucional");
  await expect(row(page, "Departamento")).toContainText("responsable de Presupuesto");
  await expect(button(page, "Crear techo")).toHaveCount(0);
});

test("GAP-01 · alta de los cinco ámbitos por el portal", async ({ page }) => {
  test.skip(phase !== "crear");
  await open(page);
  for (const name of ["Institución", "Departamento", "Proyecto", "Participación del departamento", "Proyecto por fuente"]) {
    if (name === "Proyecto") await page.getByRole("combobox", { name: "Proyecto", exact: true }).selectOption(process.env.PACC_PROJECT!);
    if (name === "Proyecto por fuente")
      await page.getByRole("combobox", { name: "Fuente de financiamiento", exact: true }).selectOption(process.env.PACC_SOURCE!);
    const card = row(page, name);
    await card.getByRole("button", { name: "Crear techo" }).click();
    const amount = page.getByLabel("Monto del techo");
    await expect(amount).toHaveValue("");
    await amount.fill("28,");
    await button(page, "Guardar para después").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await card.getByRole("button", { name: "Crear techo" }).click();
    await expect(amount).toHaveValue("28,");
    await button(page, "Eliminar copia de esta sesión").press("Enter");
    await expect(amount).toHaveValue("28,");
    if (name === "Participación del departamento" || name === "Proyecto por fuente") {
      await save(page, "100,01");
      await expect(page.getByRole("alert")).toContainText("100.00");
    }
    await save(page, "100,00");
    await expect(card.getByRole("button", { name: "Ajustar techo" })).toBeVisible();
    await expect(card).toContainText("100.00");
  }
});

test("GAP-01 · reserva, reducción rechazada, ajuste y revisión obsoleta", async ({ page, browser, baseURL }) => {
  test.skip(phase !== "ajustar");
  const other = await browser.newPage({ baseURL });
  try {
    await Promise.all([open(page), open(other)]);
    for (const current of [page, other]) {
      await expect(row(current, "Institución")).toContainText("40.00");
      await row(current, "Institución").getByRole("button", { name: "Ajustar techo" }).click();
    }
    const writes: string[] = [];
    page.on("request", req => {
      if (req.method() === "PUT" && req.url().includes("/techos/")) writes.push(req.url());
    });
    await save(page, "1234567890123456.789");
    await expect(page.getByLabel("Monto del techo")).toHaveValue("1234567890123456.789");
    await expect(page.getByRole("alert")).toContainText("dos decimales");
    expect(writes).toEqual([]);
    const refusal = page.waitForResponse(r => r.request().method() === "PUT" && r.url().includes("/techos/"));
    await save(page, "50");
    const response = await refusal;
    expect(response.status()).toBe(409);
    expect((await response.json()).code).toBe("MONTO_RESERVADO");
    await expect(page.getByRole("alert")).toContainText("importe reservado");
    await expect(page.getByRole("dialog")).toContainText("Disponible 40.00 DOP");
    await page.reload();
    await expect(row(page, "Institución")).toContainText("40.00");
    await row(page, "Institución").getByRole("button", { name: "Ajustar techo" }).click();
    await save(page, "120");
    await expect(row(page, "Institución")).toContainText("60.00");
    await save(other, "150");
    await button(other, "Cerrar y actualizar").click();
    await expect(row(other, "Institución")).toContainText("120.00");
    await page.reload();
    await expect(row(page, "Institución")).toContainText("60.00");
  } finally { await other.close(); }
});

test("GAP-01 · consulta sin controles de edición", async ({ page }) => {
  test.skip(phase !== "ajustar");
  await open(page, false);
  await expect(button(page, "Ajustar techo")).toHaveCount(0);
  await expect(button(page, "Crear techo")).toHaveCount(0);
});
