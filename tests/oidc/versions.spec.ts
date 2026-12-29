import { expect, test, type Page, type TestInfo } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { access, appearance } from "./support";

test.skip(process.env.PACC_VERSIONES_DEMO !== "1", "Utilizar tests/fixtures/versiones.py");
const v1 = process.env.PACC_FIRST!;
const v2 = process.env.PACC_SECOND!;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const publication = (page: Page) => page.getByRole("region", { name: "Publicación vigente" });
const confirmed = (page: Page) => page.locator(".version-confirmed");
const record = (page: Page) => page.locator(".versions-list .selected");
const actions = "**/api/v1/periodos/*/versiones/*/acciones";

async function login(page: Page, name: string, secret: string) {
  await page.goto("/#versiones");
  await access(page, name, secret, { open: "versiones" });
  await expect(page.getByRole("heading", { name: "Versiones del plan" })).toBeVisible();
}

async function check(page: Page, info: TestInfo, name: string) {
  await page.screenshot({ path: info.outputPath(name + ".png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const report = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(report.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
}

test.describe("FE-05-04 · vigencia del plan", () => {
  test.describe.configure({ mode: "serial" });

  test("ESC-029 · conciliar, comparar y recuperar sin cambiar la publicación", async ({ page }, info) => {
    await page.goto("/#consolidacion");
    await access(page, "admin-a", "ADMIN_A", { open: "consolidacion" });
    await expect(page.locator(".plan-preview dd").filter({ hasText: /^3 de 3$/ })).toBeVisible();
    await page.getByRole("link", { name: "Versiones del plan" }).click();
    await expect(publication(page)).toContainText(process.env.PACC_PUBLICATION!);
    await expect(record(page)).toContainText("Versión " + v2 + ". Consolidada. Revisión 1");
    await expect(button(page, "Aprobar versión")).toHaveCount(0);
    const result = page.getByRole("region", { name: "Versión consolidada" });
    await result.getByLabel("Trimestre").selectOption("1");
    await result.getByLabel("Rubro").selectOption("Taller");
    const summary = result.locator(".plan-group > summary").first();
    await summary.click();
    const sync = page.waitForResponse(r => r.url().endsWith("/versiones/" + v2));
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await sync;
    await expect(button(page, "Actualizar versiones")).toBeEnabled();
    await expect(result.getByLabel("Trimestre")).toHaveValue("1");
    await expect(result.getByLabel("Rubro")).toHaveValue("Taller");
    await expect(summary).toBeFocused();
    await expect(result.locator("details[open]")).toHaveCount(1);
    await button(page, "Comparar con la versión " + v2).click();
    const diff = page.getByRole("region", { name: "Diferencias del plan" });
    await expect(diff).toContainText("2 grupos con diferencias 2 aportes con diferencias");
    await expect(diff).toContainText("50.06 DOP");
    await expect(diff).toContainText("70.09 DOP");
    await expect(diff).toContainText(process.env.PACC_CONTRIBUTION!);
    const groups = diff.getByRole("article");
    await expect(groups).toHaveCount(2);
    await expect(groups.first()).toContainText("Categoría de compra (UNSPSC)");
    await expect(groups.first()).not.toContainText("Nombre no disponible");
    await diff.locator(".category-help summary").press("Enter");
    await expect(diff.getByText(/UNSPSC es un estándar/)).toBeVisible();
    await expect(groups.locator(".reference bdi")).toHaveCount(2);
    await groups.first().locator(".support-refs summary").press("Enter");
    await expect(groups.first().getByRole("button", { name: "Copiar Departamento" })).toBeVisible();
    await diff.locator(":scope > details > summary").first().click();
    await expect(diff).toContainText("Revisión 5. Insumo PAPEL");
    await expect(diff).toContainText("Cambió la procedencia");
    await check(page, info, "comparacion");
    await button(page, "Ver versión " + v1).click();
    await expect(result.getByLabel("Rubro")).toHaveValue("");
    await button(page, "Recuperar versión").click();
    await button(page, "Confirmar recuperación").click();
    const reason = page.getByRole("textbox", { name: "Motivo obligatorio" });
    await expect(reason).toBeFocused();
    await expect(reason).toHaveAccessibleDescription("Indica por qué recuperas este corte.");
    await reason.fill("\u0085");
    await button(page, "Confirmar recuperación").click();
    await expect(reason).toHaveAccessibleDescription("Indica por qué recuperas este corte.");
    await reason.fill("\u0085Conservar la base histórica\uFEFF");
    await button(page, "Guardar para después").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await button(page, "Recuperar versión").click();
    await expect(reason).toHaveValue("\u0085Conservar la base histórica\uFEFF");
    let receipt = "";
    await page.route("**/versiones/*/recuperar", async route => {
      receipt = route.request().postDataJSON().referenciaOperacion;
      const resp = await route.fetch();
      expect(resp.status()).toBe(200);
      await route.abort();
    }, { times: 1 });
    const lookup = page.waitForResponse(r => !!receipt && r.url().endsWith("/recuperaciones/" + receipt));
    await button(page, "Confirmar recuperación").click();
    expect((await lookup).status()).toBe(200);
    await expect(confirmed(page)).toContainText(receipt);
    await expect(record(page)).toContainText("Recuperada de la versión " + v1);
    await page.route("**/api/v1/periodos/*/versiones", route => route.abort(), { times: 1 });
    await button(page, "Actualizar versiones").click();
    await expect(page.getByRole("alert")).toContainText("No se pudo verificar el historial");
    await expect(confirmed(page)).toContainText(receipt);
    await button(page, "Actualizar versiones").click();
    await expect(record(page)).toContainText("Consolidada. Revisión 1");
    await expect(publication(page)).toContainText(process.env.PACC_PUBLICATION!);
    await expect(page.locator(".versions-list > div")).toHaveCount(3);
    const origin = page.getByRole("combobox", { name: "Comparar desde" });
    await origin.selectOption(v1);
    await button(page, "Guardar origen de comparación para después").click();
    await page.reload();
    await expect(origin).toHaveValue(v1);
    await expect(diff).toHaveCount(0);
    await button(page, "Eliminar la copia de origen de comparación").click();
    await expect(origin).toHaveValue(v1);
    await page.getByRole("button", { name: /^Comparar con la versión/ }).click();
    await expect(diff).toContainText("Sin diferencias en grupos ni orígenes.");
  });

  test("ESC-030 · revisión obsoleta, repetición exacta y publicación después de aprobar", async ({ page, browser, baseURL }, info) => {
    const other = await browser.newPage({ baseURL });
    try {
      await login(other, "presupuesto-a", "OTHER_AUTHORITY");
      await button(other, "Aprobar versión").click();
      await other.getByRole("textbox", { name: "Comentario opcional" }).fill("Otra propuesta");
      await login(page, "otro-director-a", "AUTHORITY");
      await expect(record(page)).toContainText("Recuperada de la versión " + v1);
      await expect(button(page, "Publicar internamente")).toHaveCount(0);
      await button(page, "Aprobar versión").click();
      await page.getByRole("textbox", { name: "Comentario opcional" }).fill("\u0085\uFEFFCorte conciliado\u0085");
      const posts: string[] = [];
      await page.route(actions, async route => {
        if (route.request().method() !== "POST") return route.continue();
        posts.push(route.request().postData()!);
        if (posts.length === 1) return route.abort();
        if (posts.length === 3) {
          expect((await route.fetch()).status()).toBe(200);
          return route.abort();
        }
        return route.continue();
      });
      await button(page, "Confirmar aprobación").click();
      await expect(page.getByRole("alert")).toContainText("Aún no hay recibo");
      page.once("dialog", async dialog => { expect(dialog.message()).toContain("pendiente"); await dialog.dismiss(); });
      await page.getByRole("link", { name: "Mi acceso" }).click();
      await expect(page).toHaveURL(/#versiones$/);
      await button(page, "Reintentar la misma operación").click();
      await expect(confirmed(page)).toContainText("Revisión 2");
      expect(posts).toEqual([posts[0], posts[0]]);
      expect(JSON.parse(posts[0]).motivo).toBe("Corte conciliado");
      await expect(record(page)).toContainText("Aprobada por autoridad");
      await expect(publication(page)).toContainText(process.env.PACC_PUBLICATION!);
      const conflict = other.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/acciones"));
      await button(other, "Confirmar aprobación").click();
      expect((await conflict).status()).toBe(409);
      await expect(other.getByRole("alert")).toContainText("cambiaron");
      await expect(other.locator(".version-workspace")).toContainText("Otra propuesta");
      await expect(record(other)).toContainText("Aprobada por autoridad. Revisión 2");
      await expect(button(other, "Aprobar versión")).toHaveCount(0);
      await page.setViewportSize({ width: 320, height: 760 });
      await appearance(page, "dark");
      await button(page, "Publicar internamente").click();
      await page.getByRole("textbox", { name: "Comentario opcional" }).fill("\u0085");
      await expect(page.getByRole("dialog")).toContainText("No se enviarán archivos");
      const receipt = page.waitForResponse(r => r.request().method() === "GET" && r.url().includes("/acciones/"));
      await button(page, "Confirmar publicación").click();
      expect((await receipt).status()).toBe(200);
      await expect(confirmed(page)).toContainText("Revisión 3");
      expect(posts).toHaveLength(3);
      expect(JSON.parse(posts[2]).motivo).toBeNull();
      const reference = JSON.parse(posts[2]).referenciaOperacion;
      await expect(publication(page)).toContainText(reference);
      await page.reload();
      await expect(publication(page)).toContainText(reference);
      await expect(record(page)).toContainText("Publicada. Revisión 3");
      await expect(page.locator(".version-event")).toHaveCount(2);
      await expect(page.locator(".version-workspace")).toContainText("Corte conciliado");
      await expect(button(page, "Publicar internamente")).toHaveCount(0);
      await check(page, info, "publicacion");
    } finally { await other.close(); }
  });

  test("auditor sin acciones y otra institución sin versiones", async ({ page }) => {
    await login(page, "director-a", "READER");
    await expect(record(page)).toContainText("Publicada. Revisión 3");
    await button(page, "Ver versión " + v2).click();
    await expect(record(page)).toContainText("Consolidada. Revisión 1");
    await expect(page.locator(".version-workspace button.primary")).toHaveCount(0);
    await access(page, "planificador-b", "USER_B", { change: true, open: "versiones" });
    await expect(page.getByText("Aún no hay versiones consolidadas.")).toBeVisible();
    await expect(publication(page)).toHaveCount(0);
  });
});
