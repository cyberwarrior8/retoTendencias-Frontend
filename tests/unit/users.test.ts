import { afterEach, expect, it, vi } from "vitest";
import { navigation } from "../../src/app/routes/protected";
import { readAccount, usersService, type Account } from "../../src/features/administration/api/users";
import { canDelegate, controls, problem, toggle } from "../../src/features/administration/model/users";
import { ApiError, createClient } from "../../src/shared/api/client";

const admin = {
  sujeto: "demo", institucion: "A", tenantId: "101", departamentoId: null,
  rol: "administrador", permisos: ["sesion.consultar", "usuarios.administrar", "roles.administrar"],
};
const planner: Account = {
  id: "123", tenantId: "101", departamentoId: "11", revision: "5", nombre: "Persona",
  correo: "cuenta@example.invalid", altaTemporal: false, estado: "activo", pendiente: null, resultado: "PERMISOS_ASIGNADOS",
  rol: "planificador", permisos: ["requerimientos.consultar"],
};
const role = {
  rol: "planificador", ambito: "departamento",
  permisos: ["requerimientos.consultar", "requerimientos.editar", "requerimientos.enviar", "catalogo.consultar"],
};
function service() {
  const api = createClient("https://example.invalid/api/v1", "demo", new AbortController().signal, vi.fn());
  return usersService(api, admin, new AbortController().signal);
}
afterEach(() => vi.unstubAllGlobals());

it("habilita la consulta sin edición y separa la delegación de la gestión de usuarios", () => {
  const viewer = { ...admin, rol: "consultor", permisos: ["usuarios.consultar"] };
  expect(navigation(viewer.permisos, "#usuarios").current).toBeDefined();
  expect(navigation(viewer.permisos, "#usuarios", true).current).toBeUndefined();
  expect(controls(viewer, planner)).toEqual({ assign: false, edit: false, actions: [] });
  expect(controls({ ...admin, departamentoId: "11" }, planner)).toEqual({
    edit: true, assign: false, actions: ["recuperar", "bloquear", "desactivar"],
  });
  expect(controls({ ...admin, permisos: ["roles.administrar"] }, planner)).toEqual({
    edit: false, assign: true, actions: ["revocar"],
  });
});

it("limita la revocación con operaciones pendientes y respeta estados terminales", () => {
  expect(controls(admin, { ...planner, estado: "invitado", rol: "sin_rol" }).actions).toEqual(["invitar", "desactivar"]);
  expect(controls(admin, { ...planner, pendiente: "recuperar" })).toEqual({
    edit: false, assign: false, actions: ["reintentar", "bloquear", "desactivar", "revocar"],
  });
  expect(controls(admin, { ...planner, estado: "bloqueado", pendiente: "bloquear" }).actions)
    .toEqual(["reintentar", "desactivar", "revocar"]);
  expect(controls(admin, { ...planner, estado: "bloqueado", rol: "sin_rol" }).actions)
    .toEqual(["desbloquear", "desactivar"]);
  expect(controls(admin, { ...planner, estado: "desactivado", pendiente: "desactivar" }).actions).toEqual(["reintentar"]);
  expect(controls(admin, { ...planner, estado: "desactivado" })).toEqual({ edit: false, assign: false, actions: [] });
});

it("rechaza cuentas ajenas y datos incompatibles antes de mostrarlos", () => {
  expect(() => readAccount(planner, { ...admin, departamentoId: "12" })).toThrow();
  for (const patch of [{ tenantId: 202 }, { estado: "otro" }, { pendiente: "otra" },
    { revision: 9007199254740992 }, { permisos: ["leer", "leer"] }])
    expect(() => readAccount({ ...planner, ...patch }, admin)).toThrow();
  expect(controls(admin, { ...planner, tenantId: "202" })).toEqual({ assign: false, edit: false, actions: [] });
});

it("activa la consulta del módulo y retira sus acciones al quitarla", () => {
  const compras = { rol: "compras", ambito: "institucion", permisos: [
    "compras.consultar", "compras.iniciar", "compras.adjuntar",
  ] };
  expect(toggle(compras, [], "compras.iniciar")).toEqual(["compras.consultar", "compras.iniciar"]);
  expect(toggle(compras, compras.permisos, "compras.consultar")).toEqual([]);
  const enabled = toggle(role, ["catalogo.consultar"], "requerimientos.editar");
  expect(enabled).toEqual(["requerimientos.consultar", "requerimientos.editar", "catalogo.consultar"]);
  expect(toggle(role, enabled, "requerimientos.consultar")).toEqual(["catalogo.consultar"]);
});

it("una pérdida de permisos obliga a reconstruir la sesión antes de leer datos", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ ...admin, permisos: ["sesion.consultar"] }));
  vi.stubGlobal("fetch", fetch);
  expect(await service().load()).toBeNull();
  expect(fetch).toHaveBeenCalledOnce();
});

it("tras un 202 consulta el detalle y usa la última revisión para reintentar", async () => {
  const pending = { ...planner, revision: "6", pendiente: "recuperar", resultado: "IDP_NO_DISPONIBLE" };
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json(pending, { status: 202 }))
    .mockResolvedValueOnce(Response.json(admin))
    .mockResolvedValueOnce(Response.json([pending]))
    .mockResolvedValueOnce(Response.json([role]))
    .mockResolvedValueOnce(Response.json({ ...pending, revision: "7" }))
    .mockResolvedValueOnce(Response.json({ ...planner, revision: "8", resultado: "RECUPERACION_ENVIADA" }));
  vi.stubGlobal("fetch", fetch);
  const endpoint = service();
  const saved = await endpoint.action(planner, "recuperar");
  const data = await endpoint.load(saved);
  const confirmed = await endpoint.action(data!.users[0], "reintentar");
  expect(confirmed.pendiente).toBeNull();
  expect(fetch.mock.calls[4][0].pathname).toBe("/api/v1/usuarios/123");
  expect(JSON.parse(fetch.mock.calls[5][1].body)).toEqual({ accion: "reintentar", revisionEsperada: "7" });
});

it("separa los cuerpos de edición y retirada de permisos, y rechaza una revisión anterior", async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ ...planner, revision: "6" }))
    .mockResolvedValueOnce(Response.json({ ...planner, revision: "7", rol: "sin_rol", permisos: [] }))
    .mockResolvedValueOnce(Response.json(planner));
  vi.stubGlobal("fetch", fetch);
  const endpoint = service();
  const updated = await endpoint.profile(planner, planner);
  const revoked = await endpoint.assign(updated, { rol: "sin_rol", permisos: [] });
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
    nombre: planner.nombre, departamentoId: "11", revisionEsperada: "5",
  });
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
    rol: "sin_rol", permisos: [], revisionEsperada: "6",
  });
  await expect(endpoint.action(revoked, "bloquear")).rejects.toThrow();
});

it("conserva el motivo de los conflictos y distingue una respuesta incierta", () => {
  expect(problem(new ApiError(409, { code: "RESPONSABLE_ASIGNADO" })).message).toContain("Organización");
  expect(problem(new ApiError(409, { code: "REVISION_OBSOLETA" })).reload).toBe(true);
  expect(problem(new Error()).reload).toBe(true);
});

it("reserva la delegación al administrador institucional con el permiso correspondiente", () => {
  expect(canDelegate(admin)).toBe(true);
  expect(canDelegate({ ...admin, departamentoId: "11" })).toBe(false);
  expect(canDelegate({ ...admin, rol: "consultor" })).toBe(false);
  expect(canDelegate({ ...admin, tenantId: "0" })).toBe(false);
  expect(canDelegate({ ...admin, permisos: ["usuarios.administrar"] })).toBe(false);
});

it("distingue la selección futura de los permisos efectivos y solo la envía al preparar el alta", async () => {
  const accesoInicial = { rol: "consultor", permisos: ["usuarios.consultar"] };
  const invited = { ...planner, accesoInicial, rol: "sin_rol", permisos: [], estado: "invitado" };
  const account = readAccount(invited, admin);
  expect(account.accesoInicial).toEqual(accesoInicial);
  expect(() => readAccount({ ...invited, estado: "activo" }, admin)).toThrow();
  expect(() => readAccount({ ...invited, permisos: ["usuarios.consultar"] }, admin)).toThrow();
  const view = { referencia: "12345678-1234-4321-8123-123456789abc", segundos: 300, claveTemporal: "muestra" };
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(view))
    .mockResolvedValueOnce(Response.json({ ...invited, altaTemporal: true }, { status: 201 }))
    .mockResolvedValueOnce(Response.json({ ...invited, revision: "6" }));
  vi.stubGlobal("fetch", fetch);
  const input = { nombre: planner.nombre, correo: planner.correo, departamentoId: planner.departamentoId, accesoInicial };
  await service().prepare(input);
  const proof = { guardada: true, referencia: view.referencia };
  await service().confirm(null, proof);
  await service().profile(account, input);
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual(input);
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual(proof);
  expect(JSON.parse(fetch.mock.calls[2][1].body)).not.toHaveProperty("accesoInicial");
});

it("limita la edición de invitaciones enviadas a quien puede gestionar y delegar", () => {
  const invited: Account = { ...planner, estado: "invitado", rol: "sin_rol", permisos: [] };
  expect(controls(admin, invited).assign).toBe(true);
  const selected = { ...invited, accesoInicial: { rol: planner.rol, permisos: planner.permisos } };
  expect(controls(admin, selected).actions).toContain("retirarInicial");
  expect(controls(admin, { ...selected, pendiente: "invitar" }).assign).toBe(false);
  for (const session of [{ ...admin, permisos: ["usuarios.administrar"] },
    { ...admin, permisos: ["roles.administrar"] }, { ...admin, departamentoId: "11" },
    { ...admin, tenantId: "202" }]) {
    const access = controls(session, selected);
    expect(access.assign).toBe(false);
    expect(access.actions).not.toContain("retirarInicial");
  }
});

it("escribe el acceso inicial por separado y conserva la revisión al asignar y retirar", async () => {
  const invited: Account = { ...planner, estado: "invitado", rol: "sin_rol", permisos: [] };
  const access = { rol: "consultor", permisos: ["usuarios.consultar"] };
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ ...invited, revision: "6", accesoInicial: access }))
    .mockResolvedValueOnce(Response.json({ ...invited, revision: "7" }))
    .mockResolvedValueOnce(Response.json({ ...planner, ...access, revision: "6" }));
  vi.stubGlobal("fetch", fetch);
  const endpoint = service();
  const revised = await endpoint.assign(invited, { ...access, ambitoEsperado: "departamento" });
  await endpoint.assign(revised, { rol: "sin_rol", permisos: [] });
  await endpoint.assign(planner, access);
  expect(fetch.mock.calls.map(([url]) => url.pathname.split("/").pop()))
    .toEqual(["acceso-inicial", "acceso-inicial", "permisos"]);
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ ...access, revisionEsperada: "5", ambitoEsperado: "departamento" });
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ rol: "sin_rol", permisos: [], revisionEsperada: "6", ambitoEsperado: null });
  expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ ...access, revisionEsperada: "5" });
});

it("no ofrece invitaciones para altas con contraseña ni emite nuevas claves para cuentas activas", () => {
  const pending: Account = { ...planner, rol: "sin_rol", permisos: [], estado: "invitado", altaTemporal: true };
  expect(controls(admin, pending).actions).toEqual(["temporal", "desactivar"]);
  expect(controls(admin, { ...pending, pendiente: "temporal" }).actions).toEqual(["temporal", "desactivar"]);
  expect(controls(admin, { ...pending, estado: "activo" }).actions).not.toContain("temporal");
  expect(() => readAccount({ ...pending, pendiente: "invitar" }, admin)).toThrow();
  expect(() => readAccount({ ...pending, altaTemporal: false, pendiente: "temporal" }, admin)).toThrow();
});
