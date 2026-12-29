import { expect, test, type Page } from "@playwright/test";
import { access } from "./support";

const first = process.env.CU040_FIRST!;
const previous = process.env.CU040_PUBLICATION!;
const late = process.env.CU040_LATE!;
const draft = process.env.CU040_DRAFT!;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const view = (page: Page) => page.getByRole("region", { name: "Versión consolidada" });
const current = (page: Page) => page.getByRole("region", { name: "Publicación vigente" });
const selected = (page: Page) => page.locator(".versions-list .selected");

test.skip(!first || !previous, "Ejecutar tests/fixtures/cu040.py con una base temporal");

async function recovered(page: Page) {
  const result = view(page);
  await expect(result).toContainText("50.06 DOP");
  await expect(result.locator(".plan-metrics dd")).toHaveText(["50.06 DOP", "7", "8", "2"]);
  await expect(result).toContainText("Repeticiones adicionales 1");
  await expect(result.locator("ul li").filter({ hasText: late })).toContainText("Revisión 4, Aprobado por el área");
  await expect(result.locator("ul li").filter({ hasText: draft })).toContainText("Revisión 1, Borrador");
  const group = result.locator(".plan-group").filter({ hasText: "7.51 DOP" });
  await expect(group.locator("li")).toHaveCount(2);
  for (const id of process.env.CU040_LINES!.split(",")) await expect(group).toContainText(id);
}

test("paso 1 · repetir el marco, comparar y recuperar el primer corte publicado", async ({ page }) => {
  await page.goto("/#consolidacion");
  await access(page, "admin-a", "CU040_ADMIN", { open: "consolidacion" });
  await expect(page.locator(".plan-preview dd").filter({ hasText: /^3 de 4$/ })).toBeVisible();
  const posts: string[] = [];
  await page.route("**/consolidaciones", async route => {
    posts.push(route.request().postDataJSON().referenciaOperacion);
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    expect((await response.json()).version.total).toBe("70.09");
    return route.abort();
  });
  const receipt = page.waitForResponse(r => posts.length === 1 && r.url().endsWith("/consolidaciones/" + posts[0]));
  await button(page, "Generar consolidado").click();
  expect((await receipt).status()).toBe(200);
  await expect(view(page).locator(".plan-metrics dd")).toHaveText(["70.09 DOP", "7", "10", "1"]);
  await expect(view(page).locator("ul li").filter({ hasText: draft })).toContainText("Revisión 1, Borrador");
  await expect(view(page)).toContainText("Sin repeticiones.");
  await expect(view(page).locator("ol li")).toHaveCount(10);
  await expect(view(page).locator("ol li").filter({ hasText: late })).toHaveCount(2);
  expect(posts).toHaveLength(1);
  await page.getByRole("link", { name: "Versiones del plan" }).click();
  await expect(current(page)).toContainText(previous);
  await expect(selected(page)).toContainText("70.09 DOP");
  await expect(button(page, "Aprobar versión")).toHaveCount(0);
  const from = page.getByRole("combobox", { name: "Comparar desde" });
  const compare = page.getByRole("button", { name: /^Comparar con la versión/ });
  const diff = page.getByRole("region", { name: "Diferencias del plan" });
  await expect(from).toHaveValue(process.env.CU040_SECOND!);
  await compare.click();
  await expect(diff).toContainText("Sin diferencias en grupos ni orígenes.");
  await from.selectOption(first);
  await compare.click();
  await expect(diff).toContainText("2 grupos con diferencias 2 aportes con diferencias");
  await expect(diff).toContainText("7.51 → 12.52 DOP");
  await expect(diff).toContainText("15.02 → 30.04 DOP");
  await expect(diff.locator(":scope > details").filter({ hasText: late })).toHaveCount(2);
  await button(page, "Ver versión " + first).click();
  await recovered(page);
  await button(page, "Recuperar versión").click();
  await page.getByRole("textbox", { name: "Motivo obligatorio" }).fill("Revisar las compras del corte base");
  await button(page, "Confirmar recuperación").click();
  await expect(page.locator(".version-confirmed")).toContainText("Revisión 1");
  await expect(selected(page)).toContainText("Recuperada de la versión " + first);
  await expect(current(page)).toContainText(previous);
  await recovered(page);
});

test("paso 2 · aprobar y publicar la recuperación, conciliar el recibo tras recargar", async ({ page }) => {
  await page.goto("/#versiones");
  await access(page, "otro-director-a", "CU040_AUTHORITY", { open: "versiones" });
  const version = process.env.CU040_RECOVERED!;
  await expect(selected(page)).toContainText("Versión " + version + ". Consolidada. Revisión 1");
  await expect(current(page)).toContainText(previous);
  await recovered(page);
  await expect(button(page, "Publicar internamente")).toHaveCount(0);
  await button(page, "Aprobar versión").click();
  await page.getByRole("textbox", { name: "Comentario opcional" }).fill("Procedencia verificada");
  await button(page, "Confirmar aprobación").click();
  await expect(selected(page)).toContainText("Aprobada por autoridad. Revisión 2");
  await expect(current(page)).toContainText(previous);
  await button(page, "Publicar internamente").click();
  await page.getByRole("textbox", { name: "Comentario opcional" }).fill("Publicación de ensayo");
  const response = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/" + version + "/acciones"));
  await button(page, "Confirmar publicación").click();
  const confirmed = await response;
  expect(confirmed.status()).toBe(200);
  const reference = confirmed.request().postDataJSON().referenciaOperacion;
  expect(await confirmed.json()).toMatchObject({ referenciaOperacion: reference, revision: 3, estado: "publicado" });
  await expect(current(page)).toContainText(reference);
  await page.reload();
  await expect(current(page)).toContainText(reference);
  await expect(selected(page)).toContainText("Versión " + version + ". Publicada. Revisión 3");
  await expect(button(page, "Publicar internamente")).toHaveCount(0);
  await expect(page.locator(".version-event")).toHaveCount(2);
  await recovered(page);
});
