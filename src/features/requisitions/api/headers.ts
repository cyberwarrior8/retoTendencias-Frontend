import type { ApiClient } from "../../../shared/api/client";
import { id } from "../../../shared/api/contract/id";
import { numberLiteral, parseExact } from "../../../shared/api/contract/numbers";
import type { components } from "../../../shared/api/contract/openapi";
import type { Session } from "../../../shared/api/contract/session";
import { interval, validDate } from "../../periods";

type Schema = components["schemas"];
export type Data = Schema["DatosCabecera"];
export type Header = Schema["CabeceraBorrador"] & {
  requerimientoId: string; revision: string; ejercicioId: string; periodoId: string;
  departamentoId: string; anio: number; numeroLineas: number;
  proyectoId: string | null; fuenteId: string | null; areaId: string | null; responsableId: string | null;
};
export type Attempt = { id?: string; data: Data };
export type Choice = { id: string; label: string; parent?: string };
export type Options = {
  periodos: (Choice & { anio: number; moneda: string; parent: string })[];
  departamentos: Choice[]; proyectos: Choice[]; fuentes: Choice[]; areas: Choice[]; responsables: Choice[];
};

export function canWrite(session: Session) {
  return session.tenantId !== "0" && !!session.departamentoId && session.rol === "planificador" &&
    session.permisos.includes("requerimientos.consultar") && session.permisos.includes("requerimientos.editar");
}

function invalid(): never { throw new Error("Cabecera incompatible"); }
function text(value: unknown) {
  return typeof value === "string" && value.trim() ? value : invalid();
}
const key = (value: unknown) => id(numberLiteral(value));
const optional = (value: unknown) => value === null ? null : key(value);

function year(item: { anio: unknown; moneda: unknown }) {
  const anio = Number(key(item.anio));
  const moneda = text(item.moneda);
  if (anio > 9999 || !/^[A-Z]{3}$/.test(moneda)) invalid();
  return { anio, moneda };
}

export function readOptions(value: unknown, session: Session): Options {
  const refs = value as Schema["OpcionesCabecera"];
  if (!canWrite(session) || ![refs?.periodos, refs?.departamentos, refs?.proyectos,
    refs?.fuentes, refs?.areas, refs?.responsables].every(Array.isArray)) invalid();
  const department = (value: unknown) => key(value) === session.departamentoId ? session.departamentoId : invalid();
  const name = (row: { codigo: string; nombre: string }) => text(row.codigo) + " - " + text(row.nombre);
  return {
    periodos: refs.periodos.map(row => {
      const fiscal = year(row);
      if (!validDate(row.desde, fiscal.anio) || !validDate(row.hasta, fiscal.anio) || row.desde > row.hasta) invalid();
      return { ...fiscal, id: key(row.periodoId), parent: key(row.ejercicioId), label: interval(row) };
    }),
    departamentos: refs.departamentos.map(d => ({ id: department(d.departamentoId), label: name(d) })),
    proyectos: refs.proyectos.map(p => ({ id: key(p.proyectoId), parent: key(p.ejercicioId), label: name(p) })),
    fuentes: refs.fuentes.map(f => ({ id: key(f.fuenteId), parent: key(f.ejercicioId), label: name(f) })),
    areas: refs.areas.map(a => ({ id: key(a.areaId), parent: department(a.departamentoId), label: name(a) })),
    responsables: refs.responsables.map(r => ({ id: key(r.responsableId), parent: department(r.departamentoId), label: text(r.nombre) })),
  };
}

export function readHeader(value: unknown, session: Session, expected?: string, correction = false): Header {
  const item = value as Schema["CabeceraBorrador"];
  const requested = text(item?.requerimientoId);
  const department = key(item.departamentoId);
  const count = item.numeroLineas === 0 || item.numeroLineas === "0" ? 0 : Number(key(item.numeroLineas));
  if (session.tenantId === "0" || (session.departamentoId && department !== session.departamentoId) ||
      (expected && requested !== expected) || !/^[\w-]+$/.test(requested) ||
      (correction ? !["observado", "corregido"].includes(item.estado) : item.estado !== "borrador") ||
      !["abierto", "cerrado", "suspendido", "programado"].includes(item.estadoPeriodo) ||
      count > 2147483647 || !/^\d+\.\d{2}$/.test(text(item.montoAnual))) invalid();
  return {
    contexto: item.contexto, proyecto: item.proyecto, fuente: item.fuente, area: item.area, responsable: item.responsable,
    ...year(item), requerimientoId: requested, revision: key(item.revision), estado: item.estado, estadoPeriodo: item.estadoPeriodo,
    ejercicioId: key(item.ejercicioId), periodoId: key(item.periodoId), departamentoId: department,
    proyectoId: optional(item.proyectoId), fuenteId: optional(item.fuenteId), areaId: optional(item.areaId),
    responsableId: optional(item.responsableId), numeroLineas: count, montoAnual: item.montoAnual,
  };
}

export function confirmed(row: Header, attempt: Attempt) {
  const body = attempt.data;
  const same = (a: unknown, b: unknown) => String(a ?? "") === String(b ?? "");
  return (!attempt.id || row.requerimientoId === attempt.id) &&
    BigInt(row.revision) === BigInt(body.revisionEsperada ?? 0) + 1n &&
    (["ejercicioId", "anio", "periodoId", "departamentoId", "proyectoId", "fuenteId", "areaId", "responsableId"] as const)
      .every(field => same(row[field], body[field]));
}

export function headers(api: ApiClient, session: Session, lifetime: AbortSignal, correction = false) {
  const path = "requerimientos";
  const opts = () => ({ parseJson: parseExact, signal: AbortSignal.any([lifetime, AbortSignal.timeout(20_000)]) });
  const read = (value: unknown) => {
    const row = readHeader(value, session, undefined, correction);
    if (correction && row.estado !== "observado") invalid();
    return row;
  };
  return {
    list: () => api(path, value => Array.isArray(value) ? value.map(read) : invalid(), opts()),
    options: () => {
      if (!canWrite(session)) invalid();
      return api(path + "/opciones", value => readOptions(value, session), opts());
    },
    detail: (id: string) => api(path + "/" + encodeURIComponent(id), value => readHeader(value, session, id, correction), opts()),
    operation: (ref: string) => api(path + "/operaciones/" + encodeURIComponent(ref), read, opts()),
    save: (attempt: Attempt) => {
      if (!canWrite(session) || attempt.data.departamentoId !== session.departamentoId || (correction && !attempt.id)) invalid();
      return api(attempt.id ? path + "/" + encodeURIComponent(attempt.id) + "/cabecera" : path, read, {
        ...opts(), method: attempt.id ? "PUT" : "POST", body: JSON.stringify(attempt.data),
        headers: { "Content-Type": "application/json" },
      });
    },
  };
}

export type Service = ReturnType<typeof headers>;
