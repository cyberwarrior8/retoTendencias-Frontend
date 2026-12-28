import { brand } from "../oidc/brand";
import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
async function audit(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(
    result.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
  ).toEqual([]);
}
for (const role of ["Planificador", "Aprobador de área"]) {
  test(role, async ({ page }) => {
    await page.goto("/");
    await brand(page);
    await expect(page.getByRole("link", { name: "Saltar al contenido" })).toBeAttached();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(page.locator("h1")).toBeFocused();
    if (role !== "Planificador")
      await page.getByLabel("Perfil").selectOption({ label: role });
    const row = page.locator("tbody button").first();
    await row.press("Enter");
    const action = page.getByRole("button", {
      name: role === "Planificador" ? "Editar" : "Revisar",
      exact: true,
    });
    await action.press("Enter");
    await expect(page.locator("textarea")).toHaveCount(1);
    await expect(page.locator("textarea")).toHaveAttribute("placeholder", "Ej. Revisar el origen del importe");
    await expect(page.getByText("Ej. Revisar el origen del importe", { exact: true })).toBeHidden();
    await expect(action).toHaveCount(0);
    await page.getByText("Validar ejemplo").click();
    await expect(page.locator("textarea")).toBeFocused();
    await audit(page);
    await page.locator("textarea").fill("Revisar origen");
    await page.getByRole("button", { name: "Guardar para después" }).press("Enter");
    await expect(row).toBeFocused();
    const tenant = page.getByLabel("Institución");
    await tenant.selectOption({ label: "Instituto Sur" });
    await audit(page);
    await page.keyboard.press("Escape");
    await expect(tenant).toHaveValue("Instituto Norte");
    await row.click();
    await action.click();
    await expect(page.locator("textarea")).toHaveValue("Revisar origen");
    await page.keyboard.press("Escape");
    await tenant.selectOption({ label: "Instituto Sur" });
    await page.getByText("Descartar y continuar").click();
    await expect(page.locator("tbody")).not.toContainText("N-2026");
    await row.click();
    await action.click();
    await expect(page.locator("textarea")).toHaveValue("");
    await page.keyboard.press("Escape");
    for (const state of [
      "listo",
      "carga",
      "vacio",
      "filtro",
      "error",
      "conflicto",
      "denegado",
      "sesion",
    ]) {
      await page.getByLabel("Estado de referencia").selectOption(state);
      await expect(page.locator("table")).toHaveCount(
        state === "listo" ? 1 : 0,
      );
      await audit(page);
    }
  });
}
test("acceso directo, filtros, paginación y saldo", async ({ page }) => {
  await page.goto("/#bandeja");
  await expect(page.locator("table")).toHaveCount(0);
  await page.getByText("Volver al inicio de prueba").click();
  await page.getByText("Siguiente").click();
  await page.locator("tbody button").first().click();
  await expect(page.locator("dialog button")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.getByRole("searchbox").fill("zzz");
  await page.getByText("Limpiar búsqueda").click();
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await page.getByText("Techos y disponibilidad").click();
  await expect(page.getByText("0.00", { exact: true })).toBeVisible();
  await expect(page.getByText("Sin configuración")).toBeVisible();
});
test("reflujo y preferencias", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("combobox", { name: "Tema" }).selectOption("system");
  for (const width of [320, 390, 834, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({
      colorScheme: width === 834 ? "dark" : "light",
      contrast: width === 390 ? "more" : "no-preference",
      reducedMotion: "reduce",
    });
    await expect(page.locator("table")).toBeVisible({ visible: width > 760 });
    if (width <= 760) {
      await page.reload();
      await page.locator("summary").first().click();
      await expect(page.locator("body")).not.toContainText("�");
      await expect(page.locator("details[open] .metric")).toHaveCount(4);
    }
    await audit(page);
    await page.screenshot({
      path: "test-results/layout-" + width + ".png",
      fullPage: true,
    });
    await page
      .locator(width <= 760 ? "article button" : "tbody button")
      .first()
      .click();
    await page
      .locator(".timeline li")
      .evaluate((node) => (node.textContent = "REF-" + "A".repeat(160)));
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll("dialog, .timeline")].every(
            (n) => n.scrollWidth <= n.clientWidth,
          ),
      ),
    ).toBe(true);
    await page.keyboard.press("Escape");
  }
});

test("el tema es local, sincroniza pestañas y tolera fallos del navegador", async ({ page, context }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  const picker = page.getByRole("combobox", { name: "Tema" });
  await expect(picker).toHaveValue("light");
  await expect(page.locator("html")).toHaveCSS("color-scheme", "light");
  await page.evaluate(() => localStorage.setItem("pacc.tema", "desconocido"));
  await page.reload();
  await expect(picker).toHaveValue("light");
  const other = await context.newPage();
  await other.goto("/");
  const second = other.getByRole("combobox", { name: "Tema" });
  await expect(second).toHaveValue("light");
  await picker.selectOption("dark");
  await expect(second).toHaveValue("dark");
  await expect(other.locator("html")).toHaveCSS("color-scheme", "dark");
  await other.evaluate(() => localStorage.clear());
  await expect(picker).toHaveValue("light");
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", { get() { throw Error("No disponible"); } });
  });
  await page.reload();
  await expect(picker).toHaveValue("light");
  await picker.selectOption("dark");
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await expect(page.locator(".theme-picker [role=status]")).toBeVisible();
});
