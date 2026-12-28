import { expect, test } from "@playwright/test";

test("filtra por estado y conserva la referencia trimestral en móvil", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Siguiente" }).click();
  await page.getByLabel("Filtrar por estado").selectOption("Observado");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.locator('tbody [data-tone="attention"]')).toHaveText("Observado");
  await expect(page.locator("tbody")).toContainText("N-2026-015");
  await expect(page.locator("tbody")).toContainText("48,000.00");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByText("Ver trimestres").click();
  await expect(page.locator("details[open] .metric")).toHaveCount(4);
  await page.getByRole("searchbox").fill("Sin coincidencias");
  await page.getByRole("button", { name: "Limpiar búsqueda" }).click();
  await expect(page.getByLabel("Filtrar por estado")).toHaveValue("");
  await expect(page.getByRole("searchbox")).toBeFocused();
});
