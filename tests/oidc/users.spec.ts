import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { access, answerExit, appearance } from "./support";

// Los recorridos con efectos sobre el proveedor solo se habilitan para un entorno desechable.
const mode = process.env.PACC_USERS_DEMO;
const plannerEmail = "planificador-a@example.invalid";
const plannerRow = (page: Page) => page.getByRole("article").filter({ has: page.getByText(plannerEmail, { exact: true }) });
const personName = (page: Page) => page.getByRole("textbox", { name: "Nombre de la persona", exact: true });

async function inspect(page: Page, info: TestInfo, label: string) {
  const modal = await page.getByRole("dialog").isVisible();
  await page.screenshot({ path: info.outputPath(label + ".png"), fullPage: !modal });
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(audit.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
}

async function open(page: Page) {
  page.setDefaultTimeout(8_000);
  await page.goto("/#usuarios");
  await access(page, "admin-a", "ADMIN_A", { open: "usuarios" });
  await expect(page.getByRole("heading", { name: "Cuentas" })).toBeVisible();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const detail = page.locator("dl");
  const confirm = async (name: string) => {
    await button(name).click();
    await expect(page.getByRole("dialog")).toHaveAccessibleName(name);
    await button("Confirmar").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(detail).toBeVisible();
  };
  const planner = async () => {
    const row = plannerRow(page);
    const name = await row.getByRole("heading").innerText();
    await row.getByRole("button").click();
    await expect(detail).toContainText("Planificador");
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    return name;
  };
  const issue = async (reset = false) => {
    const label = reset ? "Confirmar restablecimiento" : "Confirmar creación";
    const field = page.locator(".temporary code");
    await expect(field).toHaveText("••••••••••••");
    await expect(button(label)).toBeDisabled();
    await button("Mostrar").click();
    const secret = await field.innerText();
    expect(secret.length).toBe(24);
    await button("Ocultar").click();
    await page.getByLabel("He guardado la contraseña temporal").check();
    await button(label).click();
    await expect(field).toHaveCount(0);
    await expect(detail).toBeVisible();
    expect(await page.evaluate(s => [document.body.innerText, JSON.stringify(localStorage),
      JSON.stringify(sessionStorage)].some(text => text.includes(s)), secret)).toBe(false);
    return secret;
  };
  const reset = async () => {
    await button("Restablecer contraseña temporal").click();
    await button("Generar contraseña temporal").click();
    return issue(true);
  };
  const invite = async (email: string, duplicate = false) => {
    await button("Crear usuario").click();
    await personName(page).fill("Paula Herrera");
    await page.getByLabel("Correo electrónico").fill(email);
    await page.getByRole("combobox", { name: "Departamento" }).selectOption("11");
    await button("Generar contraseña temporal").click();
    if (!duplicate) await issue();
  };
  const consultant = async () => {
    await button("Asignar rol y permisos").click();
    await expect(personName(page)).toHaveCount(0);
    await page.getByRole("combobox", { name: "Rol", exact: true }).selectOption("consultor");
    await page.getByRole("checkbox", { name: "Consultar usuarios" }).check();
    await button("Guardar permisos").click();
  };
  return { button, detail, confirm, planner, invite, consultant, issue, reset };
}

test("RF-002 · alta real, duplicado, cambio de departamento y desactivación", async ({ page }, info) => {
  test.skip(mode !== "online", "Solo en el entorno desechable con Mailpit");
  const { button, detail, confirm, invite, reset } = await open(page);
  const email = "ensayo-" + Date.now().toString(36) + "@example.invalid";
  await invite(email);
  await expect(detail).toContainText("Pendiente de cambio de contraseña");
  await expect(detail).toContainText("Pendiente de activación");
  await expect(button("Asignar rol y permisos")).toBeEnabled();
  await button("Volver a usuarios").click();
  await inspect(page, info, "usuarios");
  await invite(email, true);
  await expect(page.getByLabel("Correo electrónico")).toBeFocused();
  await expect(page.getByRole("alert")).toContainText("Ya existe una cuenta");
  await expect(personName(page)).toHaveValue("Paula Herrera");
  await answerExit(page, () => button("Cancelar").click(), true);
  await page.getByRole("article", { name: "Paula Herrera" }).getByRole("button").click();
  await button("Editar perfil").click();
  await expect(page.getByLabel("Correo electrónico")).toHaveAttribute("readonly", "");
  await personName(page).fill("Paula Benítez");
  await page.getByRole("combobox", { name: "Departamento" }).selectOption("12");
  await button("Guardar perfil").click();
  await expect(detail).toContainText("Departamento A2");
  await expect(page.getByRole("heading", { name: "Paula Benítez" })).toBeFocused();
  await expect(button("Reenviar invitación")).toHaveCount(0);
  await reset();
  await expect(detail).toContainText("Pendiente de cambio de contraseña");
  await page.setViewportSize({ width: 320, height: 720 });
  await button("Desactivar").click();
  await inspect(page, info, "desactivar-movil");
  await page.keyboard.press("Escape");
  await expect(button("Desactivar")).toBeFocused();
  await confirm("Desactivar");
  await expect(detail).toContainText("Desactivado");
  await expect(button("Editar perfil")).toHaveCount(0);
  await expect(button("Desbloquear")).toHaveCount(0);
});

test("RF-002 y RF-003 · la cuenta con clave temporal guarda el acceso inicial sin concederlo antes de activar", async ({ page }, info) => {
  test.skip(mode !== "online", "Solo en el entorno desechable con Mailpit");
  const { button, confirm, detail, issue, reset } = await open(page);
  await button("Crear usuario").click();
  await personName(page).fill("Ana Rivera");
  await page.getByLabel("Correo electrónico").fill("ana-" + Date.now() + "@example.invalid");
  await page.getByRole("combobox", { name: "Departamento" }).selectOption("11");
  const role = page.getByRole("combobox", { name: "Rol inicial", exact: true });
  await expect(role).toHaveValue("");
  await expect(page.locator(".invitation-help")).toHaveCount(0);
  await role.selectOption("director");
  const permissions = page.getByRole("group", { name: "Permisos de Director" });
  await permissions.locator("legend").click();
  await expect(permissions).not.toBeFocused();
  await button("Seleccionar todos").click();
  const total = await permissions.getByRole("checkbox").count();
  expect(total).toBeGreaterThan(1);
  await expect(permissions.getByRole("status")).toHaveText(`${total} de ${total} seleccionados`);
  await expect(permissions.getByRole("checkbox", { checked: true })).toHaveCount(total);
  await inspect(page, info, "director-todos");
  let writes = 0;
  page.on("request", req => { if (req.method() === "POST" && req.url().includes("/usuarios")) writes++; });
  await button("Guardar para después").click();
  await expect(button("Crear usuario")).toBeVisible();
  expect(writes).toBe(0);
  await page.reload();
  await button("Crear usuario").click();
  await expect(personName(page)).toHaveValue("Ana Rivera");
  await expect(role).toHaveValue("director");
  await expect(permissions.getByRole("checkbox", { checked: true })).toHaveCount(total);
  await expect(page.locator(".invitation-help")).toContainText("cambiar la contraseña inicial");
  await button("Quitar selección").press("Enter");
  await expect(permissions.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await button("Seleccionar todos").press("Enter");
  await role.selectOption("planificador");
  await expect(page.locator(".permission-set input:checked")).toHaveCount(0);
  await button("Generar contraseña temporal").click();
  await expect(page.getByRole("alert")).toContainText("Elige al menos un permiso");
  await expect(page.locator(".permission-set input").first()).toBeFocused();
  await page.getByRole("checkbox", { name: "Editar requerimientos" }).check();
  await expect(page.getByRole("checkbox", { name: "Consultar requerimientos" })).toBeChecked();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.setViewportSize({ width: 1366, height: 880 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await inspect(page, info, "invitacion-con-permisos");
  await page.setViewportSize({ width: 320, height: 740 });
  await appearance(page, "dark");
  await inspect(page, info, "invitacion-movil");
  const result = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/usuarios"));
  const preparation = page.waitForRequest(r => r.url().endsWith("/usuarios/clave"));
  await button("Generar contraseña temporal").click();
  await inspect(page, info, "clave-oculta");
  await issue();
  const response = await result;
  expect(response.status()).toBe(201);
  const expected = { rol: "planificador", permisos: ["requerimientos.consultar", "requerimientos.editar"] };
  expect((await preparation).postDataJSON().accesoInicial).toEqual(expected);
  expect(Object.keys(response.request().postDataJSON()).sort()).toEqual(["guardada", "referencia"]);
  expect(await response.json()).toMatchObject({ estado: "invitado", rol: "sin_rol", permisos: [], accesoInicial: expected });
  await expect(page.getByText("Usuario creado. Pendiente de cambio de contraseña.")).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("pacc.formularios.v1"))).toBeNull();
  await expect(detail).toContainText("Rol al activar");
  await expect(detail.getByRole("listitem")).toHaveText(["Consultar requerimientos", "Editar requerimientos"]);
  await expect(detail).toContainText("Editar requerimientos");
  await expect(button("Editar rol y permisos")).toBeEnabled();
  await button("Editar perfil").click();
  await expect(personName(page)).toHaveValue("Ana Rivera");
  await expect(page.getByRole("combobox", { name: /^Rol(?: inicial)?$/ })).toHaveCount(0);
  await personName(page).fill("Ana Peña");
  const rename = page.waitForResponse(r => r.request().method() === "PUT" && /\/usuarios\/\d+$/.test(r.url()));
  await button("Guardar perfil").click();
  expect(await (await rename).json()).toMatchObject({
    nombre: "Ana Peña", estado: "invitado", rol: "sin_rol", permisos: [], accesoInicial: expected,
  });
  await expect(page.getByRole("heading", { name: "Ana Peña", exact: true })).toBeFocused();
  await expect(detail).toContainText("Editar requerimientos");
  await expect(button("Reenviar invitación")).toHaveCount(0);
  await reset();
  await expect(detail).toContainText("Permisos al activar");
  await confirm("Desactivar");
  await expect(detail).toContainText("Desactivado");
  await expect(detail).not.toContainText("al activar");
});

test("asigna, edita y retira el acceso de una cuenta pendiente sin emitir otra clave", async ({ page }, info) => {
  test.skip(mode !== "online", "Solo en el entorno desechable con Mailpit");
  const { button, invite, detail, confirm } = await open(page);
  await invite("invitado-" + Date.now() + "@example.invalid");
  await expect(detail).toContainText("Pendiente de cambio de contraseña");
  const writes: string[] = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname.includes("/api/v1/usuarios") && ["POST", "PUT"].includes(request.method()))
      writes.push(request.method() + " " + url.pathname.split("/").pop());
  });
  await button("Asignar rol y permisos").click();
  const role = page.getByRole("combobox", { name: "Rol", exact: true });
  await expect(role).toHaveValue("");
  await role.selectOption("consultor");
  await page.getByRole("checkbox", { name: "Consultar usuarios" }).check();
  await button("Guardar acceso inicial").click();
  await expect(detail).toContainText("Acceso inicial asignado");
  await expect(detail).toContainText("Consultor");
  await expect(detail).toContainText("Pendiente de activación");
  await button("Editar rol y permisos").click();
  await expect(role).toHaveValue("consultor");
  await expect(page.getByRole("checkbox", { name: "Consultar usuarios" })).toBeChecked();
  await role.selectOption("planificador");
  await expect(page.locator(".permission-set input:checked")).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Editar requerimientos" }).check();
  await inspect(page, info, "editar-acceso-inicial");
  await button("Guardar acceso inicial").click();
  await expect(detail).toContainText("Acceso inicial actualizado");
  await expect(detail).toContainText("Planificador");
  await expect(detail).not.toContainText("Consultar usuarios");
  await expect(detail).toContainText("Consultar requerimientos");
  await inspect(page, info, "invitado-con-acceso");
  await page.setViewportSize({ width: 320, height: 740 });
  await appearance(page, "dark");
  await button("Editar rol y permisos").click();
  await expect(role).toHaveValue("planificador");
  await inspect(page, info, "editar-acceso-inicial-movil");
  await button("Cancelar").click();
  await page.route("**/api/v1/roles", async route => {
    const response = await route.fetch();
    const roles = await response.json();
    const planner = roles.find((row: { rol: string }) => row.rol === "planificador");
    planner.permisos = planner.permisos.filter((item: string) => item !== "requerimientos.editar");
    await route.fulfill({ response, json: roles });
  }, { times: 1 });
  const refreshed = page.waitForResponse("**/api/v1/roles");
  await button("Actualizar").click();
  await refreshed;
  await button("Editar rol y permisos").click();
  await expect(page.getByRole("status").filter({ hasText: "Los permisos disponibles cambiaron" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Consultar requerimientos" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Editar requerimientos" })).toHaveCount(0);
  await page.route("**/api/v1/usuarios/*/acceso-inicial", route =>
    route.fulfill({ status: 409, json: { code: "REVISION_OBSOLETA" } }), { times: 1 });
  await button("Guardar acceso inicial").click();
  await expect(page.getByRole("alert")).toContainText("Otra persona");
  await expect(button("Guardar acceso inicial")).toBeDisabled();
  await button("Descartar y actualizar").click();
  await confirm("Retirar acceso inicial");
  await expect(detail).toContainText("Acceso inicial retirado");
  await expect(detail).toContainText("Pendiente de activación");
  await expect(detail).toContainText("Sin rol");
  await expect(button("Asignar rol y permisos")).toBeEnabled();
  await expect(button("Retirar acceso inicial")).toHaveCount(0);
  expect(writes).toEqual(Array(4).fill("PUT acceso-inicial"));
  await confirm("Desactivar");
});

test("al corregir el acceso inicial se retira solo el error de permisos", async ({ page }) => {
  test.skip(mode !== "online", "Solo en el entorno desechable");
  const { button } = await open(page);
  await button("Crear usuario").click();
  await personName(page).fill("Iris Paredes");
  await page.getByLabel("Correo electrónico").fill("seleccion@example.invalid");
  await page.getByRole("combobox", { name: "Departamento" }).selectOption("11");
  const role = page.getByRole("combobox", { name: "Rol inicial", exact: true });
  const select = async () => {
    await role.selectOption("consultor");
    await page.getByRole("checkbox", { name: "Consultar usuarios" }).check();
  };
  await select();
  const alert = page.getByRole("alert");
  for (const field of ["permisos", "correo"]) {
    await page.route("**/api/v1/usuarios/clave", route => route.fulfill({ status: 422,
      json: { errors: { [field]: ["Revisa " + field] } } }), { times: 1 });
    await button("Generar contraseña temporal").click();
    await expect(alert).toHaveText("Revisa " + field);
    await role.selectOption("");
    if (field === "permisos") {
      await expect(alert).toHaveCount(0);
      await expect(page.locator(".permission-set")).toHaveCount(0);
      await select();
    } else {
      await expect(alert).toHaveText("Revisa correo");
    }
  }
});

test("RF-002 y RF-003 · editar el nombre conserva el rol y los permisos activos", async ({ page }) => {
  test.skip(mode !== "online", "Solo se edita en un entorno desechable");
  const directory = () => page.waitForResponse(r => r.request().method() === "GET" && r.url().endsWith("/api/v1/usuarios"));
  const changes: string[] = [];
  page.on("request", request => {
    if (request.method() !== "GET" && request.method() !== "OPTIONS" && request.url().includes("/api/v1/usuarios"))
      changes.push(request.method() + " " + new URL(request.url()).pathname);
  });
  const initial = directory();
  const { button, planner } = await open(page);
  const previous = await planner();
  const account = (await (await initial).json()).find((row: { correo: string }) => row.correo === plannerEmail);
  expect(account).toMatchObject({ nombre: previous, estado: "activo", rol: "planificador" });
  const { id, correo, departamentoId, rol, permisos } = account;
  expect(permisos.length).toBeGreaterThan(0);
  const path = "/api/v1/usuarios/" + id;
  for (const nombre of [previous === "Lucía Cruz" ? "Eva Ramos" : "Lucía Cruz", previous]) {
    await button("Editar perfil").click();
    await expect(page.getByRole("combobox", { name: /^Rol(?: inicial)?$/ })).toHaveCount(0);
    await personName(page).fill(nombre);
    const updated = directory();
    const save = page.waitForResponse(r => r.request().method() === "PUT" && r.url().endsWith(path));
    await button("Guardar perfil").click();
    const result = await save;
    expect(result.status()).toBe(200);
    expect(Object.keys(result.request().postDataJSON()).sort()).toEqual(["departamentoId", "nombre", "revisionEsperada"]);
    const expected = { id, nombre, correo, departamentoId, rol, permisos };
    expect(await result.json()).toMatchObject(expected);
    expect(await (await updated).json()).toContainEqual(expect.objectContaining(expected));
    await expect(page.getByRole("heading", { name: nombre, exact: true })).toBeFocused();
  }
  expect(changes).toEqual(["PUT " + path, "PUT " + path]);
});

test("RF-003 · cambiar rol, leer como consultor, retirar permisos y bloquear", async ({ page, browser }, info) => {
  test.skip(mode !== "online", "Solo en el entorno desechable con Mailpit");
  const { button, detail, confirm, planner, consultant } = await open(page);
  await planner();
  await consultant();
  await expect(detail).toContainText("Consultor");
  const viewer = await browser.newPage();
  try {
    await viewer.goto(new URL("/#usuarios", page.url()).href);
    await access(viewer, "planificador-a", "USER_A", { open: "usuarios" });
    await expect(plannerRow(viewer)).toBeVisible();
    await expect(viewer.getByRole("button", { name: "Crear usuario" })).toHaveCount(0);
    await expect(viewer.getByRole("article", { name: "Paula Benítez" })).toHaveCount(0);
    await plannerRow(viewer).getByRole("button").click();
    await expect(viewer.locator("dl")).toContainText("D1 - Departamento A1");
    await expect(viewer.getByRole("button", { name: /Editar|Asignar|Bloquear|Desactivar|Retirar/ })).toHaveCount(0);
    await confirm("Retirar permisos");
    await expect(detail).toContainText("Sin rol");
    await viewer.getByRole("button", { name: "Actualizar" }).click();
    await expect(viewer.locator("h1")).toHaveText("Acceso denegado");
    await expect(viewer.getByRole("link", { name: "Usuarios y roles" })).toHaveCount(0);
    await expect(viewer.locator("dl")).toHaveCount(0);
  } finally {
    await viewer.close();
  }
  await consultant();
  await expect(detail).toContainText("Consultor");
  await button("Restablecer contraseña").click();
  await expect(page.getByRole("dialog")).toContainText("enlace para cambiar");
  await button("Cancelar").click();
  await confirm("Restablecer contraseña");
  await expect(detail).toContainText("Enlace de recuperación enviado");
  await confirm("Bloquear");
  await expect(detail).toContainText("Bloqueado");
  await expect(button("Asignar rol y permisos")).toHaveCount(0);
  await confirm("Retirar permisos");
  await expect(detail).toContainText("Sin rol");
  await expect(detail).toContainText("Bloqueado");
  await confirm("Desbloquear");
  await expect(detail).toContainText("Activo");
  await expect(detail).toContainText("Sin rol");
  await button("Asignar rol y permisos").click();
  await page.getByRole("combobox", { name: "Rol", exact: true }).selectOption("planificador");
  await page.getByRole("checkbox", { name: "Editar requerimientos", exact: true }).check();
  await expect(page.getByRole("checkbox", { name: "Consultar requerimientos", exact: true })).toBeChecked();
  await page.setViewportSize({ width: 320, height: 720 });
  await appearance(page, "dark");
  await inspect(page, info, "permisos-movil");
  await button("Seleccionar todos").click();
  const checks = page.locator(".permission-set input");
  await expect(page.locator(".permission-set input:checked")).toHaveCount(await checks.count());
  const labels = await page.locator(".permission-options label").allTextContents();
  await button("Guardar permisos").click();
  await expect(detail).toContainText("Editar requerimientos");
  await expect(detail).toContainText("Planificador");
  await expect(detail.getByRole("listitem")).toHaveText(labels);
  await inspect(page, info, "permisos-actuales-movil");
});

test("sin proveedor · 202, detalle, reintento y retirada con recuperación pendiente", async ({ page }, info) => {
  test.skip(mode !== "offline", "Solo en el entorno desechable con el cliente de usuarios deshabilitado");
  const { button, detail, confirm, planner, invite, reset } = await open(page);
  const read = page.waitForResponse(response => /\/usuarios\/\d+$/.test(response.url()) && response.request().method() === "GET");
  await invite("pendiente-" + Date.now() + "@example.invalid");
  expect((await read).status()).toBe(200);
  await expect(detail).toContainText("no está configurado");
  await expect(page.locator(".pending")).toContainText("contraseña temporal");
  await expect(button("Asignar rol y permisos")).toHaveCount(0);
  await expect(button("Reenviar invitación")).toHaveCount(0);
  const revision = await detail.locator("dd").nth(4).innerText();
  const action = page.waitForResponse(response => response.url().endsWith("/restablecer"));
  const prepared = page.waitForRequest(r => /\/usuarios\/\d+\/clave$/.test(r.url()));
  await reset();
  const pending = await action;
  expect(pending.status()).toBe(202);
  expect((await prepared).postDataJSON()).toEqual({ revisionEsperada: revision });
  expect(Object.keys(pending.request().postDataJSON()).sort()).toEqual(["guardada", "referencia"]);
  await expect(page.locator(".pending")).toBeVisible();
  await button("Volver a usuarios").click();
  await planner();
  await confirm("Restablecer contraseña");
  await expect(page.locator(".pending")).toContainText("Restablecer");
  await expect(button("Asignar rol y permisos")).toHaveCount(0);
  await confirm("Retirar permisos");
  await expect(detail).toContainText("Sin rol");
  await expect(page.locator(".pending")).toContainText("Restablecer");
  await inspect(page, info, "pendiente");
});

test("administrador departamental y rechazo de asignación", async ({ page }) => {
  await page.route("**/api/v1/sesion", async route => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), departamentoId: 11,
      departamento: "D1 - Departamento A1", permisos: ["sesion.consultar", "usuarios.administrar"] } });
  });
  await page.route("**/api/v1/usuarios", async route => {
    const response = await route.fetch();
    await route.fulfill({ response, json: (await response.json()).filter((user: { departamentoId: number }) =>
      user.departamentoId === 11) });
  });
  const { button, planner, consultant } = await open(page);
  await button("Crear usuario").click();
  await expect(page.getByRole("combobox", { name: "Departamento" })).toHaveValue("11");
  await expect(page.getByRole("combobox", { name: /^Rol(?: inicial)?$/ })).toHaveCount(0);
  await expect(page.getByRole("option", { name: "D1 - Departamento A1" })).toHaveCount(1);
  await expect(page.getByRole("option", { name: /Departamento 12|Departamento A2/ })).toHaveCount(0);
  await personName(page).fill("Propuesta de invitación");
  await answerExit(page, () => button("Cancelar").click());
  await expect(personName(page)).toHaveValue("Propuesta de invitación");
  await answerExit(page, () => button("Cancelar").click(), true);
  await planner();
  await expect(button("Asignar rol y permisos")).toHaveCount(0);
  await page.unrouteAll({ behavior: "wait" });
  await page.reload();
  const current = await planner();
  await page.route("**/api/v1/usuarios/*/permisos", route => route.fulfill({ status: 403 }), { times: 1 });
  await consultant();
  await expect(page.locator("h1")).toHaveText("Acceso denegado");
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await expect(page.getByText(current, { exact: true })).toHaveCount(0);
  await expect(page.getByText(plannerEmail, { exact: true })).toHaveCount(0);
});

test("una respuesta incierta conserva la edición sin reenviarla", async ({ page }, info) => {
  const { button, planner } = await open(page);
  const name = await planner();
  await button("Editar perfil").click();
  await personName(page).fill("Elena Alba");
  await page.route("**/api/v1/usuarios/*", route => route.abort(), { times: 1 });
  await button("Guardar perfil").click();
  await expect(page.getByRole("alert")).toContainText("No se pudo confirmar");
  await expect(button("Guardar perfil")).toBeDisabled();
  await expect(personName(page)).toHaveValue("Elena Alba");
  await inspect(page, info, "perfil");
  await button("Descartar y actualizar").click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await button("Editar perfil").click();
  await page.route("**/api/v1/usuarios/*", route =>
    route.fulfill({ status: 409, json: { code: "REVISION_OBSOLETA" } }), { times: 1 });
  await button("Guardar perfil").click();
  await expect(page.getByRole("alert")).toContainText("Otra persona");
  const refreshed = page.waitForResponse("**/api/v1/usuarios");
  await button("Cancelar").click();
  expect((await refreshed).status()).toBe(200);
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
});

test("12 · vista vencida conserva el alta y un fallo posterior retira la confirmación anterior", async ({ page }) => {
  test.skip(mode !== "online", "Requiere el proveedor de ensayo");
  const { button, issue, reset, detail } = await open(page);
  await button("Crear usuario").click();
  await personName(page).fill("David Carrasco");
  const correo = "expira-" + Date.now() + "@example.invalid";
  await page.getByLabel("Correo electrónico").fill(correo);
  await page.getByRole("combobox", { name: "Departamento" }).selectOption("11");
  const role = page.getByRole("combobox", { name: "Rol inicial", exact: true });
  await role.selectOption("consultor");
  const permission = page.getByRole("checkbox", { name: "Consultar usuarios" });
  await permission.check();
  await button("Generar contraseña temporal").click();
  await page.route("**/api/v1/usuarios", route =>
    route.fulfill({ status: 409, json: { code: "VISTA_CADUCADA" } }), { times: 1 });
  await page.getByLabel("He guardado la contraseña temporal").check();
  await button("Confirmar creación").click();
  await expect(page.getByRole("alert")).toContainText("caducó");
  await expect(page.getByLabel("Correo electrónico")).toHaveValue(correo);
  await expect(role).toHaveValue("consultor");
  await expect(permission).toBeChecked();
  await button("Generar contraseña temporal").click();
  await issue();
  await expect(detail).toContainText("Pendiente de activación");
  await reset();
  const success = page.getByText("Contraseña temporal restablecida.", { exact: true });
  await expect(success).toBeVisible();
  await page.route("**/api/v1/usuarios/*/restablecer", route =>
    route.fulfill({ status: 503, json: {} }), { times: 1 });
  await reset();
  await expect(page.getByRole("alert")).toContainText("No se pudo confirmar");
  await expect(success).toHaveCount(0);
  await expect(page.locator(".temporary")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("article").filter({ hasText: correo })).toBeVisible();
  await expect(page.locator(".temporary")).toHaveCount(0);
});
