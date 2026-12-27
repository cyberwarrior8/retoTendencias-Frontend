import { expect, test } from "@playwright/test";
import type { components } from "../../src/shared/api/contract/openapi";
import AxeBuilder from "@axe-core/playwright";
import { access } from "./support";

test.skip(process.env.PACC_CONSOLIDACION_DEMO !== "1", "Usar el ensayo aislado de FE-05-03");

test("recupera el resultado del corte y concilia cada aporte sin repetir la versión", async ({ page }) => {
  await page.goto("/#consolidacion");
  await access(page, "admin-a", "ADMIN_A");
  await expect(page.getByText(/2 elegibles de 3/)).toBeVisible();
  await page.getByText("Ver elegibilidad por requerimiento").click();
  await expect(page.getByText("30.03 DOP", { exact: true })).toBeVisible();
  await expect(page.getByText("20.03 DOP", { exact: true })).toBeVisible();
  await expect(page.getByText("Excluido", { exact: true })).toBeVisible();
  const refs: string[] = [];
  let original!: components["schemas"]["ResultadoConsolidacion"] & { version: components["schemas"]["VersionPlan"] };
  await page.route("**/consolidaciones", async route => {
    refs.push(route.request().postDataJSON().referenciaOperacion);
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    if (refs.length === 1) {
      original = await response.json();
      return route.abort();
    }
    expect(await response.json()).toEqual(original);
    return route.fulfill({ response });
  });
  await page.getByText("Generar consolidado").click();
  const view = page.getByRole("region", { name: "Versión consolidada" });
  await expect(view).toContainText("50.06 DOP");
  await expect(view).toContainText("Grupos · 7 / Aportes de origen · 8 / Exclusiones · 1");
  await expect(view).toContainText("Repeticiones adicionales 1");
  await expect(view).toContainText("borrador");
  await expect(view.locator("details")).toHaveCount(original.version.grupos.length);
  const group = view.locator("details").filter({ hasText: "7.51 DOP" });
  await group.locator("summary").click();
  await expect(group.getByRole("listitem")).toHaveCount(2);
  await expect(view.locator("ol li")).toHaveCount(8);
  for (const expected of original.version.grupos) {
    for (const source of expected.origenes) {
      await expect(view).toContainText(source.lineaId);
      await expect(view).toContainText(source.requerimientoId);
    }
  }
  const complete = page.waitForResponse(r => r.url().endsWith("/consolidaciones") && r.request().method() === "POST");
  await page.getByText("Repetir la misma operación").click();
  await complete;
  await expect(page.getByText("Versión confirmada.")).toBeVisible();
  expect(refs).toEqual([original.referenciaOperacion, original.referenciaOperacion]);
  const read = page.waitForResponse(r => r.url().endsWith("/versiones/" + original.version.versionId));
  await page.getByText("Consultar versión", { exact: true }).click();
  expect(await (await read).json()).toEqual(original.version);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 740 });
  await page.getByRole("combobox", { name: "Tema", exact: true }).selectOption("dark");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()).violations).toEqual([]);
});

test("una ejecución en curso o con origen contradictorio no se presenta como versión", async ({ page }) => {
  await page.goto("/#consolidacion");
  await access(page, "admin-a", "ADMIN_A");
  await expect(page.getByText(/2 elegibles de 3/)).toBeVisible();
  let attempt: Record<string, unknown>;
  let polls = 0;
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  const commands: unknown[] = [];
  await page.route("**/consolidaciones", async route => {
    attempt = route.request().postDataJSON();
    commands.push(attempt);
    if (commands.length === 2) await hold;
    return route.abort();
  });
  await page.route("**/consolidaciones/*", async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("elegibilidad")) return route.continue();
    const failed = polls++ > 0;
    await route.fulfill({ json: {
      ...attempt, periodoId: url.pathname.split("/").at(-3), iniciada: new Date().toISOString(),
      estado: failed ? "fallido" : "en_proceso", codigoError: failed ? "ORIGEN_CONTRADICTORIO" : null,
      version: null,
    } });
  });
  await page.getByText("Generar consolidado").click();
  await expect(page.getByText("El corte sigue en proceso.")).toBeVisible();
  await expect(page.getByText("Actualizar elegibilidad")).toBeDisabled();
  await page.getByText("Consultar resultado").click();
  await expect(page.getByRole("alert")).toContainText("datos incompatibles");
  await expect(page.getByRole("region", { name: "Versión consolidada" })).toHaveCount(0);
  await expect(page.getByText("Actualizar elegibilidad")).toBeEnabled();

  await page.getByText("Reintentar con la misma referencia").click();
  await expect(page.getByText("Generando la versión…")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  const prompt = page.waitForEvent("dialog");
  const navigate = page.getByRole("link", { name: "Mi acceso" }).click();
  const dialog = await prompt;
  expect(dialog.message()).toContain("corte pendiente");
  await dialog.dismiss();
  await navigate;
  await expect(page).toHaveURL(/#consolidacion$/);
  release();
  await expect(page.getByRole("alert")).toContainText("datos incompatibles");
  expect(commands).toHaveLength(2);
  expect(commands[1]).toEqual(commands[0]);
});

test("sin el rol administrador la ruta queda restringida", async ({ page }) => {
  await page.goto("/#consolidacion");
  await access(page, "planificador-a", "USER_A");
  await expect(page.getByRole("heading", { name: "Acceso denegado" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Consolidación" })).toHaveCount(0);
});
