import { type ApiClient } from "../../../shared/api/client";
import { numberLiteral, parseExact } from "../../../shared/api/contract/numbers";
import { id } from "../../../shared/api/contract/id";
import type { components } from "../../../shared/api/contract/openapi";
import { readSession, type Session } from "../../../shared/api/contract/session";
import { readDetail, readHistory } from "../../requisitions";
import { allowed, locationIssue, rules, stage, validateReason, type Command } from "../model/decisions";

type Schema = components["schemas"];
export type Entry = Schema["EnRevision"] & {
  revisionActual: string; departamentoId: string; periodoId: string; numeroLineas: number; anio: number;
};
export type Receipt = Schema["Transicion"] & { revisionActual: string };

function invalid(): never { throw new Error("Datos de la bandeja incompatibles"); }
const key = (value: unknown) => id(numberLiteral(value));
const date = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value));
const resource = (value: unknown) => typeof value === "string" && /^[A-Za-z0-9_-]+$/.test(value);
const base = "requerimientos/";

function validate(row: Entry, session: Session) {
  const queue = stage(session);
  if (!queue || row.estado !== queue.state ||
      !["abierto", "suspendido", "programado", "cerrado"].includes(row.estadoPeriodo) ||
      (session.departamentoId !== null && row.departamentoId !== session.departamentoId) ||
      !resource(row.requerimientoId) || !date(row.instante) ||
      typeof row.moneda !== "string" || !/^[A-Z]{3}$/.test(row.moneda) ||
      typeof row.montoAnual !== "string" || !/^(?:0|[1-9]\d{0,15})\.\d{2}$/.test(row.montoAnual) ||
      !Number.isSafeInteger(row.anio) || row.anio < 1 || row.anio > 9999 ||
      !Number.isSafeInteger(row.numeroLineas) || row.numeroLineas < 1 || row.numeroLineas > 5000) invalid();
}

export function readQueue(value: unknown, session: Session): Entry[] {
  if (!stage(session) || !Array.isArray(value)) invalid();
  const seen = new Set<string>();
  return value.map((item: Entry) => {
    const row = { ...item, departamentoId: key(item?.departamentoId),
      revisionActual: key(item.revisionActual), periodoId: key(item.periodoId) };
    validate(row, session);
    if (seen.has(row.requerimientoId)) invalid();
    seen.add(row.requerimientoId);
    return row;
  });
}

export function readFile(entry: Entry, history: unknown, detail: unknown) {
  const events = readHistory(history);
  const last = events.at(-1)!;
  const current = readDetail(detail, entry.requerimientoId, last.estado);
  if (last.revision !== current.revision || current.currency !== entry.moneda ||
      BigInt(current.revision) < BigInt(entry.revisionActual)) invalid();
  const stale = current.revision !== entry.revisionActual;
  if (!stale && (last.estado !== entry.estado || current.annual !== entry.montoAnual ||
      current.lines.length !== entry.numeroLineas)) invalid();
  return { ...current, events, last, stale };
}
export type Dossier = ReturnType<typeof readFile>;

export function readReceipt(value: unknown, entry: Entry, data: Command): Receipt {
  const receipt = value as Schema["Transicion"];
  if (receipt?.requerimientoId !== entry.requerimientoId || receipt.accion !== data.accion ||
      receipt.referenciaOperacion !== data.referenciaOperacion || receipt.estado !== rules[data.accion].state ||
      receipt.montoAnual !== entry.montoAnual || receipt.moneda !== entry.moneda || !date(receipt.instante) ||
      data.revisionEsperada !== entry.revisionActual ||
      BigInt(key(receipt.revisionActual)) !== BigInt(entry.revisionActual) + 1n) invalid();
  return { ...receipt, revisionActual: key(receipt.revisionActual) };
}

export function approvals(api: ApiClient, session: Session, signal: AbortSignal) {
  const options = () => ({ signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]), parseJson: parseExact });
  return {
    async verify() {
      const latest = await api("sesion", value => readSession(value, session.sujeto), options());
      return latest.tenantId === session.tenantId && latest.departamentoId === session.departamentoId &&
        latest.rol === session.rol && latest.institucion === session.institucion &&
        latest.permisos.length === session.permisos.length &&
        latest.permisos.every(permission => session.permisos.includes(permission));
    },
    queue() {
      const queue = stage(session);
      if (!queue) invalid();
      return api(base + queue.route, data => readQueue(data, session), options());
    },
    async dossier(row: Entry) {
      validate(row, session);
      if (session.rol === "consultor") invalid();
      const path = base + row.requerimientoId;
      const [history, detail] = await Promise.all([
        api(path + "/cronologia", v => v, options()), api(path + "/detalle-revision", v => v, options()),
      ]);
      return readFile(row, history, detail);
    },
    async decide(row: Entry, data: Command, lookup = false) {
      validate(row, session);
      if (!allowed(session).includes(data.accion) || data.revisionEsperada !== row.revisionActual ||
          (!lookup && row.estadoPeriodo !== "abierto") || locationIssue(data.accion, data.ubicacion, row.numeroLineas) ||
          validateReason(data.accion, data.motivo ?? "") ||
          !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(data.referenciaOperacion)) invalid();
      const path = base + row.requerimientoId + "/acciones";
      return api(lookup ? path + "/" + data.referenciaOperacion : path, v => readReceipt(v, row, data),
        lookup ? options() : { ...options(), method: "POST", body: JSON.stringify(data),
          headers: { "Content-Type": "application/json" } });
    },
  };
}

export type Service = ReturnType<typeof approvals>;
