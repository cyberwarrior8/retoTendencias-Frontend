import { ApiError, type ApiClient } from "../../../shared/api/client";
import { id } from "../../../shared/api/contract/id";
import { numberLiteral, parseExact } from "../../../shared/api/contract/numbers";
import type { components } from "../../../shared/api/contract/openapi";
import { readSession, type Session } from "../../../shared/api/contract/session";
import { initial, instant, query, type FilterKey, type Filters, type Issue } from "../model/filters";
import { snapshot, type Snapshot } from "../model/visibility";

type Source = components["schemas"]["EventoAuditoria"];
export type Entry = Omit<Source, "eventoId" | "revision" | "anterior" | "posterior"> & {
  eventoId: string; revision: string; anterior: Snapshot | null; posterior: Snapshot | null;
  micros: bigint; utc: string;
};
export type Page = { rows: Entry[]; next: string | null };

export function auditor(session: Session) {
  return session.tenantId !== "0" && session.departamentoId === null && session.rol === "auditor" &&
    session.permisos.includes("auditoria.consultar");
}

function invalid(): never { throw new Error("Respuesta de auditoría incompatible"); }
function label(value: unknown) {
  if (typeof value === "string" && (value === "[restringido]" || /^[a-zA-Z0-9_.:/-]{1,255}$/.test(value))) return value;
  return invalid();
}

export function readPage(value: unknown, filters: Filters, preceding?: Page): Page {
  const data = value as components["schemas"]["PaginaAuditoria"];
  const next = data?.siguiente;
  const count = Number(filters.limite);
  if (!Array.isArray(data?.eventos) || data.eventos.length > count ||
      (next !== null && (typeof next !== "string" || !next || next.length > 40 || data.eventos.length !== count ||
        next === preceding?.next))) invalid();
  const start = instant(filters.desde);
  const end = instant(filters.hasta);
  const seen = new Set<string>();
  let previous = preceding?.rows.at(-1);
  const rows = data.eventos.map(row => {
    const eventoId = id(numberLiteral(row?.eventoId));
    const time = instant(row.instante);
    if (!time || (start && time.micros < start.micros) || (end && time.micros >= end.micros) ||
        (filters.actor && row.actor !== filters.actor.trim()) || (filters.accion && row.accion !== filters.accion.trim()) ||
        (previous && (time.micros > previous.micros ||
          time.micros === previous.micros && BigInt(eventoId) >= BigInt(previous.eventoId))) || seen.has(eventoId)) invalid();
    seen.add(eventoId);
    previous = { eventoId, revision: id(numberLiteral(row.revision)), instante: row.instante, ...time,
      actor: label(row.actor), accion: label(row.accion), entidad: label(row.entidad), clave: label(row.clave),
      correlacion: label(row.correlacion), anterior: snapshot(row.anterior), posterior: snapshot(row.posterior) };
    return previous;
  });
  return { rows, next };
}

export function audit(api: ApiClient, session: Session, lifetime: AbortSignal) {
  const options = () => ({ signal: AbortSignal.any([lifetime, AbortSignal.timeout(20_000)]), parseJson: parseExact });
  return {
    async verify() {
      if (!auditor(session)) return false;
      const current = await api("sesion", value => readSession(value, session.sujeto), options());
      return auditor(current) && current.tenantId === session.tenantId && current.institucion === session.institucion &&
        current.permisos.length === session.permisos.length &&
        current.permisos.every(permission => session.permisos.includes(permission));
    },
    list(filters: Filters, preceding?: Page) {
      if (!auditor(session) || preceding && !preceding.next) invalid();
      return api(query(filters, preceding?.next ?? undefined), value => readPage(value, filters, preceding), options());
    },
  };
}

export function problem(error: unknown): Issue {
  if (error instanceof ApiError && [400, 422].includes(error.status)) {
    const fields = (error.problem as { errors?: Record<string, unknown> } | null)?.errors;
    const field = Object.keys(fields ?? {}).find(key => Object.hasOwn(initial, key)) as FilterKey | undefined;
    return field ? { field, message: "El servidor rechazó el filtro. Revisa el valor indicado." } :
      { message: "La consulta o el cursor no son válidos. Aplica los filtros de nuevo desde la primera página." };
  }
  return { message: "No se pudo verificar la consulta. Revisa la conexión y vuelve a intentarlo." };
}
