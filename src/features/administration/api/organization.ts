import type { ApiClient } from "../../../shared/api/client";
import { id } from "../../../shared/api/contract/id";
import type { components } from "../../../shared/api/contract/openapi";
import { numberLiteral, parseExact } from "./parameters";

type Schema = components["schemas"];
export const kinds = ["direccion", "departamento", "unidad", "centro_costo", "area"] as const;
export type Kind = (typeof kinds)[number];
export type OrgNode = Schema["NodoOrganizacion"] & {
  nodoId: string;
  tipo: Kind;
  padreId: string | null;
  responsableId: string | null;
  revision: string;
};
export type Manager = Schema["ResponsableDisponible"] & { usuarioId: string; departamentoId: string };
export type Data = Pick<OrgNode, "tipo" | "codigo" | "nombre" | "padreId" | "responsableId">;

function key(value: unknown) {
  return id(numberLiteral(value));
}

function nullable(value: unknown) {
  return value === null ? null : key(value);
}

function label(value: unknown): value is string {
  return typeof value === "string" && !!value.trim();
}

export function readNode(value: unknown): OrgNode {
  const row = value as Partial<OrgNode> | null;
  if (!row?.tipo || !kinds.includes(row.tipo) || !label(row.nombre) || !label(row.codigo) ||
      typeof row.activa !== "boolean" ||
      !(row.responsableNombre === null || label(row.responsableNombre)) ||
      (row.responsableId === null) !== (row.responsableNombre === null))
    throw new Error("Nodo incompatible");
  return {
    nodoId: key(row.nodoId), tipo: row.tipo, nombre: row.nombre, codigo: row.codigo, activa: row.activa,
    padreId: nullable(row.padreId), revision: key(row.revision),
    responsableId: nullable(row.responsableId), responsableNombre: row.responsableNombre,
  };
}

function readManager(value: unknown): Manager {
  const item = value as Partial<Manager> | null;
  if (!item || !label(item.nombre)) throw new Error("Responsable incompatible");
  return { usuarioId: key(item.usuarioId), nombre: item.nombre, departamentoId: key(item.departamentoId) };
}

function list<T>(read: (value: unknown) => T) {
  return (values: unknown) => {
    if (!Array.isArray(values)) throw new Error("Listado incompatible");
    return values.map(read);
  };
}

export function organization(api: ApiClient, lifetime: AbortSignal) {
  const options = () => ({
    signal: AbortSignal.any([lifetime, AbortSignal.timeout(20_000)]), parseJson: parseExact,
  });
  const route = "organizacion";
  function write(node: OrgNode | null, input: Schema["DatosNodo"] | Schema["EstadoNodo"]) {
    const close = "activa" in input;
    if (node?.activa === false) throw new Error("Versión cerrada");
    const path = node ? route + "/" + node.nodoId + (close ? "/estado" : "") : route;
    return api(path, value => {
      const saved = readNode(value);
      if (close ? saved.activa || saved.nodoId !== node?.nodoId
        : !saved.activa || saved.codigo !== input.codigo || saved.tipo !== input.tipo ||
          saved.nombre !== input.nombre || saved.padreId !== input.padreId ||
          saved.responsableId !== input.responsableId)
        throw new Error("Operación no confirmada");
      return saved;
    }, {
      ...options(), method: node ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
    });
  }
  return {
    load: () => Promise.all([
      api(route + "?incluirInactivos=true", list(readNode), options()),
      api(route + "/responsables", list(readManager), options()),
    ]),
    save: (node: OrgNode | null, data: Data) =>
      write(node, node ? { ...data, revisionEsperada: node.revision } : data),
    close: (node: OrgNode) => write(node, { activa: false, revisionEsperada: node.revision }),
  };
}
