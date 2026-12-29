import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { access, answerExit, appearance } from "./support";

async function inspect(page: Page, info: TestInfo, label: string) {
  await page.screenshot({ path: info.outputPath(label + ".png"), fullPage: true });
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  const search = page.getByRole("button", { name: "Buscar", exact: true });
  if (await search.isVisible()) {
    const input = page.getByLabel("Buscar nivel");
    expect((await search.boundingBox())?.height).toBe((await input.boundingBox())?.height);
  }
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(audit.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
}

async function open(page: Page) {
  await page.goto("/#organizacion");
  await access(page, "admin-a", "ADMIN_A", { open: "organizacion" });
  await expect(page.getByRole("heading", { name: "Organigrama" })).toBeVisible();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const byId = async (id: string) => {
    await page.getByLabel("Buscar nivel").fill(id);
    await button("Buscar").click();
    await expect(page.locator(".org-detail .reference bdi").first()).toHaveText(id);
  };
  const create = async (code: string, name: string) => {
    await button("Nuevo nivel").click();
    await page.getByLabel("Código").fill(code);
    await page.getByLabel("Nombre").fill(name);
  };
  const save = async (name: string) => {
    await button("Guardar cambios").click();
    await expect(page.getByRole("heading", { name, exact: true })).toBeFocused();
    return (await page.locator(".org-detail .reference bdi").first().textContent())!;
  };
  return { button, byId, create, save };
}

test("RF-004 · responsable, rechazo del traslado, nueva versión e historial", async ({ page }, info) => {
  const list = page.waitForResponse(r => r.url().endsWith("/organizacion/responsables") && r.request().method() === "GET");
  const { button, byId, create, save } = await open(page);
  const code = "U-" + Date.now();
  const owner = page.getByRole("combobox", { name: "Responsable" });
  const parent = page.getByRole("combobox", { name: "Nivel superior" });
  const alert = page.getByRole("alert");
  const department = page.getByRole("button", { name: /D1.*Departamento A1/ });
  await expect(page.getByText("Departamento B1")).toHaveCount(0);
  const search = page.getByLabel("Buscar nivel");
  await search.fill("departamento a2");
  await button("Buscar").click();
  await expect(page.getByRole("heading", { name: "Departamento A2" })).toBeFocused();
  await search.fill("D1");
  await button("Buscar").click();
  await expect(page.getByRole("heading", { name: "Departamento A1" })).toBeFocused();
  for (let i = 0; i < 3; i++) {
    await department.press("Enter");
    await expect(page.getByRole("heading", { name: "Departamento A1" })).toBeFocused();
  }
  await button("Volver al organigrama").click();
  await expect(department).toBeFocused();
  await create(code, "Unidad de compras");
  await answerExit(page, () => button("Cancelar").click());
  await expect(page.getByLabel("Nombre")).toHaveValue("Unidad de compras");
  await button("Guardar para después").click();
  await button("Nuevo nivel").click();
  await expect(page.getByLabel("Código")).toHaveValue(code);
  await expect(page.getByLabel("Nombre")).toHaveValue("Unidad de compras");
  await expect(parent).toHaveValue("11");
  await expect(parent.getByRole("option", { name: /Departamento B/ })).toHaveCount(0);
  const original = await save("Unidad de compras");
  await button("Editar").click();
  await expect(page.getByLabel("Código")).toHaveAttribute("readonly", "");
  const [ownerId] = await owner.selectOption({ index: 1 });
  const managers: { usuarioId: number | string; nombre: string }[] = await (await list).json();
  const selected = managers.find(row => String(row.usuarioId) === ownerId);
  expect(selected?.nombre).toBeTruthy();
  await save("Unidad de compras");
  await expect(page.locator("dd")).toHaveText(["2", selected!.nombre]);
  const details = page.locator(".org-detail .support-refs");
  await expect(details.locator("bdi").first()).toBeHidden();
  await details.locator("summary").press("Enter");
  await expect(details.locator("bdi").first()).toHaveText(original);
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", {
    value: { writeText: async (text: string) => { document.body.dataset.copied = text; } },
  }));
  await button("Copiar Nivel").press("Enter");
  await expect(details.getByText("Copiado", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.body.dataset.copied)).toBe(original);
  await details.locator("summary").press("Enter");
  await button("Editar").click();
  await parent.selectOption("12");
  await expect(owner.locator('option[value="' + ownerId + '"]:not(:disabled)')).toHaveCount(0);
  await expect(owner.locator('option[value="' + ownerId + '"]')).toHaveText("Asignación no disponible");
  await button("Guardar cambios").click();
  await expect(owner).toBeFocused();
  await expect(alert).toContainText("retira la asignación");
  await parent.selectOption("11");
  await owner.selectOption("");
  await save("Unidad de compras");
  await create("C-" + Date.now(), "Centro de compras");
  await expect(page.getByLabel("Tipo")).toHaveValue("centro_costo");
  await owner.selectOption({ index: 1 });
  const child = await save("Centro de compras");
  await byId(original);
  await inspect(page, info, "organigrama");
  await button("Inactivar").click();
  await page.keyboard.press("Escape");
  await expect(button("Inactivar")).toBeFocused();
  await button("Inactivar").click();
  await button("Confirmar cierre").click();
  await expect(alert).toContainText("vínculos");
  await button("Editar").click();
  await page.getByLabel("Nombre").fill("Unidad trasladada");
  await parent.selectOption("12");
  await button("Guardar cambios").click();
  await expect(alert).toContainText("responsable incompatible en un centro de costo");
  await expect(parent).toHaveValue("12");
  await expect(page.getByLabel("Nombre")).toHaveValue("Unidad trasladada");
  await inspect(page, info, "traslado");
  await answerExit(page, () => button("Cancelar").click(), true);
  await byId(child);
  await button("Editar").click();
  await owner.selectOption("");
  await save("Centro de compras");
  await byId(original);
  await button("Editar").click();
  await parent.selectOption("12");
  await page.getByLabel("Nombre").fill("Unidad trasladada");
  const moved = await save("Unidad trasladada");
  expect(moved).not.toEqual(original);
  await expect(page.getByText(/Dirección A › Departamento A2 › Unidad trasladada/)).toBeVisible();
  await page.reload();
  await page.setViewportSize({ width: 320, height: 720 });
  await byId(original);
  await expect(page.getByText("Versión histórica de solo lectura.")).toBeVisible();
  await expect(button("Editar")).toHaveCount(0);
  await expect(page.getByLabel("Mostrar inactivos")).toBeChecked();
  await inspect(page, info, "historial-movil");
  await page.locator(".org-links").getByRole("button", { name: /Centro de compras.*Inactivo/ }).click();
  await expect(page.locator(".org-detail .reference bdi").first()).toHaveText(child);
  await byId(original);
  await page.locator(".org-links").getByRole("button", { name: /Unidad trasladada.*Vigente/ }).click();
  await expect(page.locator(".org-detail .reference bdi").first()).toHaveText(moved);
  await button("Editar").click();
  await expect(parent).toHaveValue("12");
  await inspect(page, info, "edicion-movil");
});

test("ESC-007 · el servidor rechaza el vínculo con un nivel cerrado desde una lista antigua", async ({ page }) => {
  const { button, byId, create, save } = await open(page);
  await page.getByLabel("Buscar nivel").fill("11");
  await button("Guardar búsqueda de niveles para después").click();
  await page.reload();
  await expect(page.getByLabel("Buscar nivel")).toHaveValue("11");
  await byId("11");
  await create("TEMP-" + Date.now(), "Unidad temporal");
  const path = "**/api/v1/organizacion?incluirInactivos=true";
  const before = page.waitForResponse(path);
  const id = await save("Unidad temporal");
  const previous = await (await before).json();
  await button("Inactivar").click();
  await button("Confirmar cierre").click();
  await expect(page.getByText("Versión histórica de solo lectura.")).toBeVisible();
  await page.route(path, route => route.fulfill({ json: previous }), { times: 1 });
  await button("Actualizar").click();
  await byId(id);
  await create("TMP-" + Date.now(), "Área temporal");
  await page.getByLabel("Tipo").selectOption("area");
  const upper = page.getByRole("combobox", { name: "Nivel superior" });
  await expect(upper).toHaveValue(id);
  await button("Guardar cambios").click();
  await expect(page.getByRole("alert")).toContainText("nivel superior ya no está disponible");
  await expect(upper).toBeFocused();
  await expect(upper).toHaveValue(id);
  await expect(page.getByLabel("Nombre")).toHaveValue("Área temporal");
  await button("Descartar y actualizar").click();
  await expect(page.getByText("Versión histórica de solo lectura.")).toBeVisible();
  await byId("13");
  await button("Nuevo nivel").click();
  await expect(upper.locator('option[value="' + id + '"]')).toHaveCount(0);
});

test("alta desde una nueva dirección hasta sus centros de costo y áreas", async ({ page }, info) => {
  const { button, create, save, byId } = await open(page);
  const key = String(Date.now());
  await page.setViewportSize({ width: 320, height: 720 });
  await appearance(page, "dark");
  const type = page.getByLabel("Tipo");
  const parent = page.getByRole("combobox", { name: "Nivel superior" });
  const owner = page.getByRole("combobox", { name: "Responsable" });
  await create("DIR-" + key, "Dirección de apoyo");
  await type.selectOption("direccion");
  await expect(parent).toHaveCount(0);
  await expect(owner.getByRole("option")).toHaveCount(1);
  const root = await save("Dirección de apoyo");
  await create("DEP-" + key, "Departamento de apoyo");
  await expect(type).toHaveValue("departamento");
  await expect(parent).toHaveValue(root);
  const department = await save("Departamento de apoyo");
  await create("UNI-" + key, "Unidad de apoyo");
  await expect(parent).toHaveValue(department);
  await expect(owner.getByRole("option")).toHaveCount(1);
  const unit = await save("Unidad de apoyo");
  await create("CC-" + key, "Centro de apoyo");
  await expect(parent).toHaveValue(unit);
  await save("Centro de apoyo");
  await byId(unit);
  await create("AR-" + key, "Área de apoyo");
  await type.selectOption("area");
  await expect(parent).toHaveValue(unit);
  await save("Área de apoyo");
  await byId(unit);
  await expect(page.getByRole("button", { name: /Centro de apoyo$/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Área de apoyo$/ })).toBeVisible();
  await inspect(page, info, "organigrama-oscuro");
});

test("alcance de departamento, reintento de lectura y edición obsoleta", async ({ page }) => {
  await page.route("**/api/v1/sesion", async route => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), departamentoId: 11 } });
  }, { times: 1 });
  await page.goto("/#organizacion");
  await access(page, "admin-a", "ADMIN_A", { open: "organizacion" });
  await expect(page.locator("h1")).toHaveText("Acceso denegado");
  await expect(page.getByRole("link", { name: "Organización" })).toHaveCount(0);
  await page.route("**/api/v1/organizacion/responsables", route => route.abort(), { times: 1 });
  await page.reload();
  await page.getByRole("button", { name: "Reintentar" }).click();
  await page.getByRole("button", { name: "Editar" }).click();
  await page.getByLabel("Nombre").fill("Borrador pendiente");
  await page.route("**/api/v1/organizacion/10", route =>
    route.fulfill({ status: 409, json: { code: "REVISION_OBSOLETA" } }), { times: 1 });
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByRole("alert")).toContainText("Otra persona");
  await expect(page.getByLabel("Nombre")).toHaveValue("Borrador pendiente");
  await expect(page.getByRole("button", { name: "Guardar cambios" })).toBeDisabled();
  await page.getByRole("button", { name: "Descartar y actualizar" }).click();
  await expect(page.getByRole("heading", { name: "Dirección A" })).toBeVisible();
});

test("ante un código igual a otro ID se elige el nivel antes de editar", async ({ page }) => {
  const { create, save } = await open(page);
  await create("11", "Compras y servicios");
  await page.getByLabel("Tipo").selectOption("direccion");
  const created = await save("Compras y servicios");
  const input = page.getByLabel("Buscar nivel");
  await input.fill("11");
  await input.press("Enter");
  const matches = page.getByRole("list", { name: "Coincidencias" });
  await expect(matches.getByRole("button")).toHaveCount(2);
  const selected = page.locator(".org-detail .reference bdi").first();
  await expect(selected).toHaveText(created);
  await matches.getByRole("button", { name: /D1 - Departamento A1/ }).press("Enter");
  await expect(selected).toHaveText("11");
  await input.press("Enter");
  await matches.getByRole("button", { name: /11 - Compras y servicios/ }).press("Enter");
  await expect(selected).toHaveText(created);
  await expect(page.getByRole("heading", { name: "Compras y servicios" })).toBeFocused();
});
