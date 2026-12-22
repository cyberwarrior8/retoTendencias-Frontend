import { expect, test } from "@playwright/test";

test("al llegar al límite, Tab alcanza la acción de regreso", async ({ page }) => {
  await page.goto("/");
  const pager = page.getByRole("navigation", { name: "Paginación" });
  const next = pager.getByRole("button", { name: "Siguiente" });
  const previous = pager.getByRole("button", { name: "Anterior" });
  await next.press("Enter");
  await expect(next).toBeDisabled();
  await expect(pager).toBeFocused({ timeout: 1000 });
  await page.keyboard.press("Tab");
  await expect(previous).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(previous).toBeDisabled();
  await expect(pager).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(next).toBeFocused();
});

test("limpiar sin coincidencias devuelve el foco a la búsqueda", async ({ page }) => {
  await page.goto("/");
  const search = page.getByRole("searchbox");
  await search.fill("zzz");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("combobox", { name: "Filtrar por estado" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Limpiar búsqueda" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused({ timeout: 1000 });
  await page.keyboard.type("oficina");
  await expect(page.locator("tbody tr")).toHaveCount(1);
});
