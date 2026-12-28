import { ApiError, type ApiClient } from "../../../shared/api/client";
import { id } from "../../../shared/api/contract/id";
import { numberLiteral, parseExact } from "../../../shared/api/contract/numbers";
import type { components } from "../../../shared/api/contract/openapi";
import type { Session } from "../../../shared/api/contract/session";
import { canSend, scaled } from "../model/lines";
import { canWrite } from "./headers";
import { readDetail } from "./lines";
import { readHistory } from "./reviews";

type Schema = components["schemas"];
export type Ticket = Schema["EnRevision"] & { departamentoId: string; periodoId: string; revisionActual: string };
export type Decision = Schema["AccionRequerimiento"] & {
  accion: "Corregir" | "EnviarRevision"; revisionEsperada: string;
};
type Update = Schema["Transicion"] & { revisionActual: string };
const key = (value: unknown) => id(numberLiteral(value));
function invalid(): never { throw new Error("Revisión incompatible"); }
const stages = ["observado", "corregido", "rechazado"];

export function canFollow(session: Session) {
  return session.tenantId !== "0" && !!session.departamentoId && session.rol === "planificador" &&
    session.permisos.includes("requerimientos.consultar");
}

export function nextAction(session: Session, state: string) {
  if (state === "observado" && canWrite(session)) return "Corregir";
  if (state === "corregido" && canSend(session)) return "EnviarRevision";
}

export function readCorrections(value: unknown, session: Session): Ticket[] {
  if (!canFollow(session) || !Array.isArray(value)) invalid();
  const seen = new Set<string>();
  return value.map((row: Ticket) => {
    const departamentoId = key(row?.departamentoId);
    const count = Number(row.numeroLineas);
    if (departamentoId !== session.departamentoId || typeof row.requerimientoId !== "string" ||
        !/^[\w-]+$/.test(row.requerimientoId) || seen.has(row.requerimientoId) ||
        !["abierto", "cerrado", "programado", "suspendido"].includes(row.estadoPeriodo) ||
        !stages.includes(row.estado) || !Number.isFinite(Date.parse(row.instante)) ||
        !Number.isInteger(count) || count < 0 || count > 5000 || !/^[A-Z]{3}$/.test(row.moneda) ||
        !/^\d{4}$/.test(String(row.anio)) || !/^\d+\.\d{2}$/.test(row.montoAnual) ||
        scaled(row.montoAnual, 2) === undefined) invalid();
    seen.add(row.requerimientoId);
    return { ...row, departamentoId, periodoId: key(row.periodoId), revisionActual: key(row.revisionActual) };
  });
}

export const destination = (decision: Decision) => decision.accion === "Corregir" ? "corregido" : "en_revision";

export function readUpdate(value: unknown, file: ReviewFile, decision: Decision): Update {
  const item = value as Update;
  if (item?.requerimientoId !== file.ticket.requerimientoId || item.accion !== decision.accion ||
      item.referenciaOperacion !== decision.referenciaOperacion || item.estado !== destination(decision) ||
      item.moneda !== file.currency || item.montoAnual !== file.annual || !Number.isFinite(Date.parse(item.instante)) ||
      BigInt(key(item.revisionActual)) !== BigInt(decision.revisionEsperada) + 1n) invalid();
  return { ...item, revisionActual: key(item.revisionActual) };
}

export type ReviewFile = ReturnType<typeof readDetail> & {
  ticket: Ticket; events: ReturnType<typeof readHistory>; state: string;
};

export function corrections(api: ApiClient, session: Session, lifetime: AbortSignal) {
  const options = () => ({ parseJson: parseExact, signal: AbortSignal.any([lifetime, AbortSignal.timeout(30_000)]) });
  function path(ticket: Ticket) {
    if (!canFollow(session) || ticket.departamentoId !== session.departamentoId ||
        !/^[\w-]+$/.test(ticket.requerimientoId)) invalid();
    return "requerimientos/" + encodeURIComponent(ticket.requerimientoId);
  }
  return {
    list() {
      if (!canFollow(session)) invalid();
      return api("requerimientos/correcciones", value => readCorrections(value, session), options());
    },
    async current(ticket: Ticket, minimum = ticket.revisionActual): Promise<ReviewFile> {
      const route = path(ticket);
      const events = await api(route + "/cronologia", readHistory, options());
      const latest = events.at(-1)!;
      if (latest.estado === "borrador" || BigInt(latest.revision) < BigInt(minimum)) invalid();
      const detail = await api(route + "/detalle-revision",
        v => readDetail(v, ticket.requerimientoId, latest.estado), options());
      if (detail.revision !== latest.revision || detail.currency !== ticket.moneda ||
          (detail.revision === ticket.revisionActual && (ticket.estado !== latest.estado ||
            ticket.montoAnual !== detail.annual || Number(ticket.numeroLineas) !== detail.lines.length))) invalid();
      return { ...detail, ticket, events, state: latest.estado };
    },
    execute(file: ReviewFile, decision: Decision, lookup = false) {
      if (decision.revisionEsperada !== file.revision || nextAction(session, file.state) !== decision.accion) invalid();
      const action = path(file.ticket) + "/acciones";
      return api(lookup ? action + "/" + decision.referenciaOperacion : action,
        value => readUpdate(value, file, decision), lookup ? options() : {
          ...options(), method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(decision),
        });
    },
  };
}

export type CorrectionsService = ReturnType<typeof corrections>;
export type Failure = { message: string; field?: boolean; stale?: boolean };

export function failure(error: unknown): Failure | undefined {
  if (!(error instanceof ApiError)) return;
  const problem = error.problem as { code?: string; errors?: Record<string, string[]> } | null;
  const code = problem?.code;
  if (code === "AUDITORIA_NO_DISPONIBLE")
    return { message: "No se pudo registrar la operación. Se revirtió el cambio. Inténtalo más tarde." };
  if (error.status >= 500) return;
  if (code === "MOTIVO_REQUERIDO")
    return { field: true, message: "Explica la corrección. Los datos no cambiaron respecto a la última observación." };
  if (error.status === 404 || ["REVISION_OBSOLETA", "TRANSICION_NO_DISPONIBLE", "CONFLICTO_IDEMPOTENCIA"].includes(code ?? ""))
    return { stale: true, message: "La revisión cambió. Consulta el historial vigente antes de continuar." };
  if (code === "PERIODO_NO_DISPONIBLE")
    return { message: "El periodo está cerrado, suspendido o fuera de plazo. Se conservó el comentario." };
  const details = Object.values(problem?.errors ?? {}).flat().find(value => typeof value === "string");
  return { field: !!problem?.errors?.motivo, message: details || "No se confirmó la acción. Revisa el expediente." };
}
