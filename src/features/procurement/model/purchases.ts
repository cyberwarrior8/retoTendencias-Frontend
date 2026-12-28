import type { components } from "../../../shared/api/contract/openapi";
import { id } from "../../../shared/api/contract/id";
import { numberLiteral } from "../../../shared/api/contract/numbers";
import type { Session } from "../../../shared/api/contract/session";

type Schema = components["schemas"];
export type Method = Schema["ModalidadCompra"];
export type Line = ReturnType<typeof readLine>;
export type Purchase = ReturnType<typeof readPurchase>;
export type PurchaseRecord = ReturnType<typeof readRecord>;
export type Workspace = { lines: Line[]; methods: Method[]; records: PurchaseRecord[] };

export function canConsult(session: Session) {
  return session.tenantId !== "0" && session.departamentoId === null && session.rol === "compras" &&
    session.permisos.includes("compras.consultar");
}

export function canStart(session: Session) {
  return canConsult(session) && session.permisos.includes("compras.iniciar");
}

export function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("Respuesta de compras incompatible");
}
const key = (v: unknown) => id(numberLiteral(v));
const label = (s: string) => typeof s === "string" && !!s.trim();
const code = (s: string) => typeof s === "string" && /^[A-Z0-9_-]{1,40}$/.test(s);
const date = (s: string) => label(s) && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s;
const stamp = (s: string) => label(s) && s.includes("T") && Number.isFinite(Date.parse(s));
const uuid = (s: string) => label(s) && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(s) && /[1-9a-f]/i.test(s);
const unique = (rows: readonly string[]) => new Set(rows).size === rows.length;

export function readMethods(value: unknown) {
  check(Array.isArray(value));
  const methods = value.map((m: Method) => {
    check(code(m?.codigo) && label(m.nombre) && date(m.desde) &&
      (m.hasta === null || date(m.hasta) && m.hasta >= m.desde));
    return m;
  });
  check(unique(methods.map(m => m.codigo)));
  return methods;
}

export function fiscalYear(value: unknown) {
  const year = key(value).padStart(4, "0");
  check(year.length === 4);
  return year;
}

function origin(item: Schema["ProcesoCompra"] | Schema["LineaCompra"]) {
  check(label(item?.moneda) && /^[A-Z]{3}$/.test(item.moneda) &&
    label(item.importe) && /^\d{1,16}\.\d{2}$/.test(item.importe));
  return { ejercicioId: key(item.ejercicioId), anio: fiscalYear(item.anio), periodoId: key(item.periodoId), versionId: key(item.versionId),
    grupoId: key(item.grupoId), moneda: item.moneda, importe: item.importe };
}

export function readLine(value: unknown) {
  const row = value as Schema["LineaCompra"];
  const base = origin(row);
  check(stamp(row.corte) && key(row.revisionPublicada) === "3" &&
    [row.codigoUnspsc, row.rubro, row.codigoUnidad, row.codigoAuxiliar].every(label) &&
    Number.isInteger(row.trimestre) && Number(row.trimestre) >= 1 && Number(row.trimestre) <= 4 &&
    Number.isSafeInteger(row.origenes) && Number(row.origenes) >= 0 && Array.isArray(row.procesosActivos));
  const procesosActivos = row.procesosActivos.map(key);
  check(unique(procesosActivos) && row.elegible === (row.bloqueo === null) &&
    (procesosActivos.length > 0 ? row.bloqueo === "PROCESO_ACTIVO" && procesosActivos.length <= Number(row.origenes)
      : row.bloqueo === "ORIGEN_INDETERMINADO" || row.elegible && Number(row.origenes) > 0));
  return { ...base, revisionPublicada: "3", corte: row.corte, departamentoId: key(row.departamentoId),
    contexto: row.contexto,
    trimestre: Number(row.trimestre), codigoUnspsc: row.codigoUnspsc, rubro: row.rubro, codigoUnidad: row.codigoUnidad,
    codigoAuxiliar: row.codigoAuxiliar, elegible: row.elegible, bloqueo: row.bloqueo,
    origenes: Number(row.origenes), procesosActivos };
}

export function readPurchase(value: unknown) {
  const p = value as Schema["ProcesoCompra"];
  const base = origin(p);
  const procesoId = key(p.procesoId);
  check(p.numero === "PC-" + procesoId && p.estado === "iniciado" && code(p.modalidad) &&
    uuid(p.referenciaOperacion) && stamp(p.creado));
  return { ...base, procesoId, numero: p.numero, expedienteId: key(p.expedienteId), revision: key(p.revision),
    estado: p.estado, modalidad: p.modalidad, referenciaOperacion: p.referenciaOperacion, creado: p.creado };
}

export function readRecord(value: unknown) {
  const row = value as Schema["FichaCompra"];
  const proceso = readPurchase(row?.proceso);
  const s = row.solicitud;
  if (s === null) return { proceso, solicitud: null };
  const solicitudId = key(s?.solicitudId);
  check(s.numero === "SC-" + solicitudId && uuid(s.referenciaOperacion) && stamp(s.creada));
  return { proceso, solicitud: { solicitudId, numero: s.numero, referenciaOperacion: s.referenciaOperacion, creada: s.creada } };
}

export function readRecords(value: unknown) {
  check(Array.isArray(value));
  const rows = value.map(readRecord);
  check(unique(rows.map(r => r.proceso.procesoId)) && unique(rows.map(r => r.proceso.expedienteId)) &&
    unique(rows.map(r => r.proceso.referenciaOperacion)) &&
    unique(rows.flatMap(r => r.solicitud ? [r.solicitud.solicitudId] : [])) &&
    unique(rows.flatMap(r => r.solicitud ? [r.solicitud.referenciaOperacion] : [])));
  return rows;
}

export const lineId = (r: Line | Purchase) => r.versionId + "/" + r.grupoId;
export function sameLine(row: Purchase, line: Line) {
  return lineId(row) === lineId(line) && row.ejercicioId === line.ejercicioId && row.periodoId === line.periodoId &&
    row.anio === line.anio && row.moneda === line.moneda && row.importe === line.importe;
}

export function readLines(value: unknown) {
  check(Array.isArray(value));
  const rows = value.map(readLine);
  check(unique(rows.map(lineId)));
  return rows;
}

// El PACC puede cambiar de versión después de abrir un expediente. El vínculo de origen permanece.
export function consistent(lines: Line[], records: PurchaseRecord[]) {
  const byProcess = new Map(records.map(({ proceso: p }) => [p.procesoId, p]));
  const byOrigin = new Map(records.map(({ proceso: p }) => [lineId(p), p]));
  return byOrigin.size === records.length && lines.every(line => {
    const original = byOrigin.get(lineId(line));
    return (!original || sameLine(original, line) && line.procesosActivos.includes(original.procesoId)) &&
      line.procesosActivos.every(id => {
        const p = byProcess.get(id);
        return !!p && p.periodoId === line.periodoId && p.ejercicioId === line.ejercicioId && p.moneda === line.moneda &&
          p.anio === line.anio && (p.versionId !== line.versionId || sameLine(p, line));
      });
  });
}

export type Intent =
  | { kind: "open"; line: Line; data: Schema["IniciarCompra"] }
  | { kind: "request"; purchase: Purchase; data: Schema["GenerarSolicitud"] };

export function openPurchase(line: Line, method: string, methods: Method[]): Intent {
  check(line.elegible && methods.some(m => m.codigo === method));
  return { kind: "open", line, data: { versionId: line.versionId, grupoId: line.grupoId,
    revisionEsperada: line.revisionPublicada, modalidad: method, referenciaOperacion: crypto.randomUUID() } };
}

export function requestPurchase(row: PurchaseRecord): Intent {
  check(!row.solicitud && row.proceso.estado === "iniciado");
  return { kind: "request", purchase: row.proceso, data: {
    revisionEsperada: row.proceso.revision, referenciaOperacion: crypto.randomUUID(),
  } };
}

export function matches(record: PurchaseRecord, intent: Intent) {
  const { proceso: p, solicitud: s } = record;
  if (intent.kind === "open")
    return p.referenciaOperacion === intent.data.referenciaOperacion &&
      sameLine(p, intent.line) && p.modalidad === intent.data.modalidad;
  return JSON.stringify(p) === JSON.stringify(intent.purchase) &&
    s?.referenciaOperacion === intent.data.referenciaOperacion;
}
