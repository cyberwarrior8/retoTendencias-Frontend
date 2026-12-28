import type { ApiClient } from "../../../shared/api/client";
import { id } from "../../../shared/api/contract/id";
import type { components } from "../../../shared/api/contract/openapi";
import { readSession, type Session } from "../../../shared/api/contract/session";
import { readNode } from "./organization";
import { readPreview, type Confirmation } from "./temporary";
import { numberLiteral, parseExact } from "./parameters";

type Schema = components["schemas"];
export type Role = Schema["RolDelegable"];
export type Profile = Schema["AltaUsuario"] & { departamentoId: string };
export type Grant = Omit<Schema["AsignacionRol"], "revisionEsperada"> & { ambitoEsperado?: string };
const actions = ["temporal", "invitar", "recuperar", "bloquear", "desbloquear", "desactivar"] as const;
export type Action = (typeof actions)[number] | "reintentar";
const states = ["invitado", "activo", "bloqueado", "desactivado"] as const;
export type Account = Schema["Usuario"] & {
  id: string; tenantId: string; departamentoId: string; revision: string;
  estado: (typeof states)[number]; pendiente: (typeof actions)[number] | null;
};
export type Department = { id: string; label: string };
export type Snapshot = { users: Account[]; roles: Role[]; departments: Department[] };

function string(value: unknown): value is string {
  return typeof value === "string" && !!value.trim();
}
function permissions(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(string) && new Set(value).size === value.length;
}

export function readAccount(value: unknown, session: Session): Account {
  const row = value as Partial<Account> | null;
  if (!row || typeof row.altaTemporal !== "boolean" || !string(row.nombre) || !string(row.correo) || !string(row.rol) ||
      !row.estado || !states.includes(row.estado) || !string(row.resultado) ||
      !(row.pendiente === null || (row.pendiente && actions.includes(row.pendiente))) ||
      !permissions(row.permisos)) throw new Error("Cuenta incompatible");
  if ((row.pendiente === "temporal" && (!row.altaTemporal || row.estado !== "invitado")) ||
      (row.pendiente === "invitar" && row.altaTemporal)) throw new Error("Canal de alta incompatible");
  const initial = row.accesoInicial;
  if (initial != null && (row.estado !== "invitado" || row.rol !== "sin_rol" || row.permisos.length ||
      !string(initial.rol) || initial.rol === "sin_rol" || !permissions(initial.permisos) || !initial.permisos.length))
    throw new Error("Acceso inicial incompatible");
  const tenantId = id(numberLiteral(row.tenantId));
  const departamentoId = id(numberLiteral(row.departamentoId));
  if (tenantId !== session.tenantId || (session.departamentoId && session.departamentoId !== departamentoId))
    throw new Error("Ámbito incompatible");
  return {
    id: id(numberLiteral(row.id)), tenantId, departamentoId, revision: id(numberLiteral(row.revision)),
    nombre: row.nombre, correo: row.correo, rol: row.rol, permisos: row.permisos,
    ...(initial && { accesoInicial: { rol: initial.rol, permisos: initial.permisos } }),
    altaTemporal: row.altaTemporal, pendiente: row.pendiente, estado: row.estado, resultado: row.resultado,
  };
}

function readRole(value: unknown): Role {
  const row = value as Partial<Role> | null;
  if (!row || !string(row.rol) || !["institucion", "departamento"].includes(row.ambito ?? "") ||
      !permissions(row.permisos)) throw new Error("Matriz incompatible");
  return { rol: row.rol, ambito: row.ambito!, permisos: row.permisos };
}

function list<T>(read: (row: unknown) => T) {
  return (value: unknown) => {
    if (!Array.isArray(value)) throw new Error("Lista incompatible");
    return value.map(read);
  };
}

export function usersService(api: ApiClient, session: Session, lifetime: AbortSignal) {
  const options = () => ({
    signal: AbortSignal.any([lifetime, AbortSignal.timeout(20_000)]), parseJson: parseExact,
  });
  const read = (value: unknown) => readAccount(value, session);
  const route = "usuarios";
  const resource = (user: Account) => route + "/" + user.id;

  async function departments(): Promise<Department[]> {
    const current = session.departamentoId;
    if (current) return [{ id: current, label: "Departamento " + current }];
    if (!session.permisos.includes("organizacion.administrar")) return [];
    const nodes = await api("organizacion", list(readNode), options());
    return nodes.filter(node => node.activa && node.tipo === "departamento")
      .map(node => ({ id: node.nodoId, label: node.codigo + " - " + node.nombre }));
  }

  async function load(changed?: Account): Promise<Snapshot | null> {
    const latest = await api("sesion", value => readSession(value, session.sujeto), { signal: options().signal });
    if (latest.tenantId !== session.tenantId || latest.departamentoId !== session.departamentoId ||
        latest.rol !== session.rol || latest.institucion !== session.institucion ||
        latest.permisos.length !== session.permisos.length ||
        latest.permisos.some(permission => !session.permisos.includes(permission))) return null;

    const [users, roles, branches] = await Promise.all([
      api(route, list(read), options()), api("roles", list(readRole), options()), departments(),
    ]);
    if (changed) {
      const index = users.findIndex(user => user.id === changed.id);
      if (index < 0 || BigInt(users[index].revision) < BigInt(changed.revision)) throw new Error("Cuenta desactualizada");
      if (changed.pendiente) {
        const detail = await api(resource(changed), read, options());
        if (detail.id !== changed.id || BigInt(detail.revision) < BigInt(users[index].revision))
          throw new Error("Revisión desactualizada");
        users[index] = detail;
      }
    }
    return { users, roles, departments: branches };
  }

  function write(user: Account | null, path: string, method: "POST" | "PUT",
    input: Confirmation | Schema["EdicionUsuario"] | Schema["AccionUsuario"] | Schema["AsignacionRol"] | Schema["EdicionAccesoInicial"]) {
    return api(path, value => {
      const saved = read(value);
      if (user && (saved.id !== user.id || BigInt(saved.revision) <= BigInt(user.revision)))
        throw new Error("Cambio sin confirmar");
      return saved;
    }, {
      ...options(), method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
    });
  }
  return {
    load,
    prepare: (input: Profile) => api(route + "/clave", readPreview, {
      ...options(), method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
    }),
    prepareReset: (user: Account) => api(resource(user) + "/clave", readPreview, {
      ...options(), method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revisionEsperada: user.revision }),
    }),
    confirm: (user: Account | null, proof: Confirmation) =>
      write(user, user ? resource(user) + "/restablecer" : route, "POST", proof),
    profile: (user: Account, { nombre, departamentoId }: Profile) =>
      write(user, resource(user), "PUT", { nombre, departamentoId, revisionEsperada: user.revision }),
    action: (user: Account, accion: Exclude<Action, "temporal">) =>
      write(user, resource(user) + "/acciones", "POST", { accion, revisionEsperada: user.revision }),
    assign: (user: Account, { rol, permisos, ambitoEsperado }: Grant) =>
      user.estado === "invitado"
        ? write(user, resource(user) + "/acceso-inicial", "PUT",
          { rol, permisos, revisionEsperada: user.revision, ambitoEsperado: ambitoEsperado ?? null })
        : write(user, resource(user) + "/permisos", "PUT", { rol, permisos, revisionEsperada: user.revision }),
  };
}
