import { expect, test, type Page, type TestInfo } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { access, appearance } from "./support";

const route = "**/api/v1/auditoria?*";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true });
const detail = (page: Page) => page.getByRole("button", { name: /^Ver detalle del evento/ }).first();
const submit = (page: Page) => button(page, "Aplicar filtros").click();
const records = (page: Page) => page.getByRole("article");
const start = "2026-03-31T23:59:59.123456-04:00";
const end = "2026-04-01T05:59:59.123457+02:00";

async function open(page: Page, other = false) {
  page.setDefaultTimeout(8000);
  await page.goto("/#auditoria");
  await access(page, other ? "planificador-b" : "otro-director-a", other ? "AUDITOR_B" : "AUDITOR_A", { open: "auditoria" });
  await expect(page.locator("h1")).toHaveText("Auditoría");
  await expect(page.getByRole("status")).toContainText("Página 1");
}

async function inspect(page: Page, info: TestInfo, name: string) {
  const dialog = page.getByRole("dialog");
  await page.screenshot({ path: info.outputPath(name + ".png"), fullPage: !await dialog.isVisible() });
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  if (await dialog.isVisible()) {
    expect(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth)).toBe(true);
    await expect(dialog.getByRole("heading", { level: 2 })).toBeInViewport();
  }
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(result.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
}

async function ties(page: Page) {
  await field(page, "Actor").fill("ensayo");
  await field(page, "Acción").fill("Empate");
  await field(page, "Desde (incluido)").fill(start);
  await field(page, "Hasta (excluido)").fill(end);
  await field(page, "Eventos por página").fill("2");
  await submit(page);
  await expect(page.getByRole("status")).toContainText("Página 1");
}

test.describe("Auditoría institucional en una base desechable", () => {
  test.skip(process.env.PACC_AUDITORIA_DEMO !== "1", "Usar tests/fixtures/audit.py");

  test("ESC-047 · aprobación real, estados anterior y posterior sin datos privados", async ({ page }, info) => {
    await open(page);
    await field(page, "Actor").fill(process.env.AUDIT_ACTOR!);
    await field(page, "Acción").fill("AprobarArea");
    await page.getByRole("button", { name: "Guardar filtros de auditoría para después" }).click();
    await page.reload();
    await expect(field(page, "Actor")).toHaveValue(process.env.AUDIT_ACTOR!);
    await expect(field(page, "Acción")).toHaveValue("AprobarArea");
    await expect(page.locator("#audit-time")).toBeHidden();
    await submit(page);
    await expect(records(page)).toHaveCount(1);
    await expect(records(page)).toContainText(process.env.AUDIT_TARGET!);
    await expect(records(page)).toContainText("Revisión 4");
    await inspect(page, info, "lista");
    await detail(page).focus();
    await page.keyboard.press("Enter");
    const modal = page.getByRole("dialog");
    await expect(modal).toContainText("en_revision");
    await expect(modal).toContainText("aprobado_area");
    await expect(modal).toContainText("20.03");
    await expect(modal).toContainText("Correlación");
    await expect(modal).not.toContainText("Texto reservado");
    await inspect(page, info, "aprobacion");
    await page.keyboard.press("Escape");
    await expect(detail(page)).toBeFocused();
    await expect(field(page, "Actor")).toHaveValue(process.env.AUDIT_ACTOR!);
    await expect(field(page, "Acción")).toHaveValue("AprobarArea");
  });

  test("UTC con microsegundos y cinco empates en tres páginas, campos restringidos y nulos", async ({ page }, info) => {
    const requests: URL[] = [];
    page.on("request", request => {
      const url = new URL(request.url());
      if (url.pathname === "/api/v1/auditoria" && url.searchParams.get("accion") === "Empate") requests.push(url);
    });
    await open(page);
    await ties(page);
    const pages: string[] = [];
    for (const [i, keys] of [["5", "4"], ["3", "2"], ["1"]].entries()) {
      if (i) await button(page, "Página siguiente").click();
      await expect(page.getByRole("status")).toContainText("Página " + (i + 1));
      await expect(records(page)).toHaveCount(keys.length);
      for (const [j, key] of keys.entries()) {
        await expect(records(page).nth(j)).toContainText("clave-" + key);
        await expect(records(page).nth(j)).toContainText("2026-04-01 03:59:59.123456 UTC");
      }
      pages.push(await page.locator(".audit article").allTextContents().then(rows => rows.join("|")));
    }
    await expect(button(page, "Página siguiente")).toBeDisabled();
    expect(requests).toHaveLength(3);
    expect(new Set(requests.map(url => url.searchParams.get("cursor"))).size).toBe(3);
    for (const url of requests) {
      expect(url.searchParams.get("actor")).toBe("ensayo");
      expect(url.searchParams.get("desde")).toBe(start);
      expect(url.searchParams.get("hasta")).toBe(end);
      expect(url.searchParams.has("tenantId")).toBe(false);
    }
    await page.setViewportSize({ width: 320, height: 840 });
    await appearance(page, "dark");
    await expect(records(page)).toContainText("9007199254740993");
    await inspect(page, info, "movil");
    await detail(page).click();
    const modal = page.getByRole("dialog");
    await expect(modal).toContainText("Sin registro");
    await expect(modal).toContainText("fuenteId");
    await expect(modal).toContainText("Sin valor (nulo)");
    await expect(modal).toContainText("Hay campos restringidos");
    await expect(modal).not.toContainText(/correo|privado@example|valor-oculto/);
    await inspect(page, info, "nulos");
    await button(page, "Cerrar detalle").click();
    await expect(field(page, "Hasta (excluido)")).toHaveValue(end);
    await button(page, "Página anterior").click();
    await expect(page.getByRole("status")).toContainText("Página 2");
    expect((await records(page).allTextContents()).join("|")).toBe(pages[1]);
    await button(page, "Página siguiente").click();
    await expect(page.getByRole("status")).toContainText("Página 3");
    expect(requests).toHaveLength(3);
    await button(page, "Restablecer").click();
    await expect(field(page, "Eventos por página")).toHaveValue("25");
    await field(page, "Acción").fill("Privado");
    await submit(page);
    await expect(records(page)).toHaveCount(1);
    await expect(records(page)).toContainText("[restringido]");
    await detail(page).click();
    await expect(modal).toContainText("Sin cambios visibles");
    await expect(modal).toContainText("Sin campos visibles");
    await expect(modal).not.toContainText(/oculto@example|Texto reservado/);
  });

  test("errores locales y del servidor conservan la consulta y recuperan el foco", async ({ page }) => {
    await open(page);
    const limit = field(page, "Eventos por página");
    await limit.fill("101");
    await submit(page);
    await expect(limit).toBeFocused();
    await limit.fill("");
    await limit.pressSequentially("12");
    await expect(limit).toHaveValue("12");
    await field(page, "Desde (incluido)").fill(start);
    await field(page, "Hasta (excluido)").fill("2026-04-01T03:59:59.123456Z");
    await submit(page);
    await expect(field(page, "Hasta (excluido)")).toBeFocused();
    await field(page, "Hasta (excluido)").fill(end);
    await page.route(route, r => r.fulfill({ status: 422, json: { code: "FILTRO_INVALIDO", errors: { actor: ["x"] } } }),
      { times: 1 });
    await submit(page);
    await expect(field(page, "Actor")).toBeFocused();
    await field(page, "Actor").fill("ensayo");
    await page.route(route, r => r.abort(), { times: 1 });
    await submit(page);
    await expect(page.getByRole("alert")).toBeFocused();
    await button(page, "Reintentar consulta").click();
    await expect(records(page)).toHaveCount(5);
    await expect(field(page, "Actor")).toHaveValue("ensayo");
    await field(page, "Actor").fill("ninguno");
    await submit(page);
    await expect(page.getByRole("status")).toContainText("No hay eventos");
    await expect(records(page)).toHaveCount(0);
  });

  test("la misma consulta devuelve solo la institución B y la administración no abre la ruta", async ({ page, browser, baseURL }) => {
    await open(page, true);
    await ties(page);
    await expect(records(page)).toHaveCount(1);
    await expect(records(page)).toContainText("ajeno");
    await button(page, "Restablecer").click();
    await field(page, "Actor").fill(process.env.AUDIT_ACTOR!);
    await field(page, "Acción").fill("AprobarArea");
    await submit(page);
    await expect(page.getByRole("status")).toContainText("No hay eventos");
    const admin = await browser.newPage({ baseURL });
    try {
      await admin.goto("/#auditoria");
      await access(admin, "admin-a", "ADMIN_A", { open: "auditoria" });
      await expect(admin.locator("h1")).toHaveText("Acceso denegado");
      await expect(admin.getByRole("link", { name: "Auditoría" })).toHaveCount(0);
      await expect(admin.getByRole("article")).toHaveCount(0);
    } finally { await admin.close(); }
  });

  for (const target of ["detalle", "página anterior", "página siguiente"]) {
    test("una sesión vigente con lectura suspendida no abre " + target, async ({ page }) => {
      await open(page);
      await ties(page);
      if (target !== "detalle") {
        await button(page, "Página siguiente").click();
        await expect(page.getByRole("status")).toContainText("Página 2");
        if (target === "página siguiente") {
          await button(page, "Página anterior").click();
          await expect(page.getByRole("status")).toContainText("Página 1");
        }
      }
      // La recuperación pendiente solo cambia el acceso de la bitácora. /sesion sigue siendo real.
      const responses: string[] = [];
      page.on("response", res => {
        const url = new URL(res.url());
        if (url.pathname === "/api/v1/sesion" || url.pathname === "/api/v1/auditoria")
          responses.push(url.pathname + url.search + " " + res.status());
      });
      await page.route(route, r => r.fulfill({ status: 403, json: {} }), { times: 1 });
      if (target === "detalle") await detail(page).click();
      else await button(page, target === "página anterior" ? "Página anterior" : "Página siguiente").click();
      await expect(page.locator("h1")).toHaveText("Acceso denegado");
      expect(responses).toEqual(["/api/v1/sesion 200", "/api/v1/auditoria?limite=1 403"]);
      await expect(records(page)).toHaveCount(0);
      await expect(page.getByRole("dialog")).toHaveCount(0);
    });
  }

  test("retirar el permiso en otra sesión impide abrir incluso un evento ya listado", async ({ page, browser, baseURL }) => {
    await open(page);
    const admin = await browser.newPage({ baseURL });
    try {
      await admin.goto("/#usuarios");
      await access(admin, "admin-a", "ADMIN_A", { open: "usuarios" });
      await admin.getByRole("article", { name: "Z otro-director-a" }).getByRole("button").click();
      await button(admin, "Retirar permisos").click();
      await button(admin, "Confirmar").click();
      await expect(admin.locator("dl")).toContainText("Sin rol");
      await detail(page).click();
      await expect(page.locator("h1")).toHaveText("Acceso denegado");
      await expect(records(page)).toHaveCount(0);
      await expect(page.getByRole("dialog")).toHaveCount(0);
    } finally { await admin.close(); }
  });
});
