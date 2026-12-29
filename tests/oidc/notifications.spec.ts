import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { access, appearance } from "./support";

test.skip(process.env.PACC_AVISOS_DEMO !== "1", "Requiere los once envíos de FE-07-03");

async function inbox(page: Page) {
  await page.goto("/#avisos");
  await access(page, "director-a", "DIRECTOR_A", { open: "avisos" });
  await expect(page.getByRole("heading", { name: "Bandeja de avisos" })).toBeVisible();
  const rows = page.getByRole("list", { name: "Avisos recibidos" }).getByRole("listitem");
  await expect(rows).toHaveCount(10);
  return rows;
}

test("persiste la lectura, abre una revisión anterior y vuelve a la misma página", async ({ page }) => {
  const rows = await inbox(page);
  await expect(page.getByText("Avisos sin leer en total 11")).toBeVisible();
  const first = rows.first();
  await expect(first).toContainText("Sin leer");
  await expect(first.getByText(/^Correo pendiente$/)).toBeVisible();
  await expect(first.getByText("0 intentos", { exact: true })).toBeVisible();
  await expect(first.getByText(/^D1 - Departamento A1, /)).toBeVisible();
  const request = first.locator(".reference bdi").first();
  const latest = await request.textContent();
  expect(latest).toMatch(/^[0-9a-f-]{36}$/);
  await first.getByRole("button", { name: /Abrir requerimiento/ }).click();
  await expect(page.getByText("El requerimiento cambió después del aviso.")).toBeVisible();
  await expect(page.getByText(/Estado actual Aprobado por el área. Revisión 4/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Historial de revisiones" })).toBeVisible();
  await page.getByText("Volver a los avisos").click();
  await expect(page.getByText("Avisos sin leer en total 10")).toBeVisible();
  await page.reload();
  await expect(request).toHaveText(latest!);
  await expect(first).toContainText("Lectura confirmada");
  await page.getByText("Siguiente").click();
  await expect(rows).toHaveCount(1);
  const last = await request.textContent();
  expect(last).not.toEqual(latest);
  await first.getByRole("button", { name: /Marcar como leído/ }).click();
  await expect(first).toContainText("Lectura confirmada");
  await expect(page.getByText("Avisos sin leer en total 9")).toBeVisible();
  await first.getByRole("button", { name: /Abrir requerimiento/ }).click();
  await expect(page.getByText(/Estado actual En revisión. Revisión 3/)).toBeVisible();
  await page.getByText("Volver a los avisos").click();
  await expect(rows).toHaveCount(1);
  await expect(request).toHaveText(last!);
  await expect(first).toContainText("Lectura confirmada");
  await page.getByText("Anterior", { exact: true }).click();
  await expect(rows).toHaveCount(10);
  await expect(request).toHaveText(latest!);
});

test("recupera una respuesta perdida sin duplicar la lectura y resuelve una retirada de acceso", async ({ page }) => {
  const rows = await inbox(page);
  const current = rows.nth(1);
  await page.route("**/lectura", async route => {
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    await route.abort();
  }, { times: 1 });
  await current.getByRole("button", { name: /Marcar como leído/ }).click();
  await expect(page.getByRole("alert")).toContainText("No se pudo confirmar");
  await expect(current).toContainText("Sin leer");
  await page.getByText("Actualizar bandeja").click();
  await expect(current).toContainText("Lectura confirmada");
  await page.route("**/cronologia", route => route.fulfill({ status: 404, json: {} }), { times: 1 });
  await rows.nth(2).getByRole("button", { name: /Abrir requerimiento/ }).click();
  await expect(page.getByRole("alert")).toContainText("ya no está disponible");
  await expect(rows).toHaveCount(0);
  await page.getByText("Actualizar bandeja").click();
  await expect(rows.nth(2)).toContainText("Sin leer");
  await page.route("**/avisos/*", route => route.fulfill({ status: 403, json: {} }), { times: 1 });
  await rows.nth(2).getByRole("button", { name: /Abrir requerimiento/ }).click();
  await expect(page.getByRole("heading", { name: "Acceso denegado" })).toBeVisible();
  await expect(rows).toHaveCount(0);
});

test("no conserva datos al cambiar de institución y admite ampliación", async ({ page }) => {
  const rows = await inbox(page);
  const key = (await rows.first().locator(".reference bdi").first().textContent())!;
  expect(key).toMatch(/^[0-9a-f-]{36}$/);
  await rows.first().locator(".support-refs summary").press("Enter");
  await page.setViewportSize({ width: 320, height: 720 });
  await appearance(page, "dark");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()).violations).toEqual([]);
  await access(page, "planificador-b", "USER_B", { change: true, open: "avisos" });
  await expect(page.getByText("No tienes avisos.")).toBeVisible();
  await expect(page.getByText(key)).toHaveCount(0);
});

test("el administrador distingue las entregas de los avisos personales", async ({ page }) => {
  await page.goto("/#inicio");
  await access(page, "admin-a", "ADMIN_A");
  const summary = page.getByRole("region", { name: "Avisos de la institución" });
  await expect(summary.getByText("Pendiente de asignación")).toBeVisible();
  await expect(summary.locator("dd")).toHaveText(["0", "11", "0"]);
  await summary.getByRole("button", { name: "Actualizar avisos" }).click();
  await expect(summary.locator("dd")).toHaveText(["0", "11", "0"]);
  await expect(summary).not.toContainText("@");
});
