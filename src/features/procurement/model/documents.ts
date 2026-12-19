import { id } from "../../../shared/api/contract/id";
import { numberLiteral } from "../../../shared/api/contract/numbers";
import type { components } from "../../../shared/api/contract/openapi";
import type { Session } from "../../../shared/api/contract/session";
import { canConsult, check } from "./purchases";

type Schema = components["schemas"];
export type Entry = ReturnType<typeof readEntry>;
export type History = ReturnType<typeof readHistory>;
export type Registration = { document: string; body: Schema["RegistrarCarga"] };
export const pageSize = 6;
export const canAttach = (session: Session) => canConsult(session) && session.permisos.includes("compras.adjuntar");
const filename = (s: string) => typeof s === "string" && s.length >= 5 && s.length <= 120 &&
  /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _()-]*\.(pdf|txt)$/iu.test(s);
const stamp = (s: string) => typeof s === "string" && s.includes("T") && Number.isFinite(Date.parse(s));
const uuid = (s: string) => typeof s === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(s) && /[1-9a-f]/i.test(s);
const revision = (v: unknown) => numberLiteral(v) === 0 || v === "0" ? "0" : id(numberLiteral(v));
const date = (s: string | null) => s === null || (typeof s === "string" && /^\d{4}-\d\d-\d\d$/.test(s) &&
  s >= "0001-01-01" && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s);

export function invalidDates(from: string | null, to: string | null) {
  return !date(from) || !date(to) || !!(from && to && from > to);
}

export function readEntry(raw: unknown, folder: string) {
  const row = raw as Schema["Documento"];
  check(id(numberLiteral(row?.expedienteId)) === folder && uuid(row.documentoId) && uuid(row.referenciaOperacion) &&
    filename(row.nombre) && Number.isSafeInteger(row.longitud) && +row.longitud > 0 && +row.longitud <= 5_000_000 &&
    typeof row.sha256 === "string" && /^[A-F0-9]{64}$/.test(row.sha256) && stamp(row.registrada) &&
    !invalidDates(row.vigenteDesde, row.vigenteHasta));
  const expected = revision(row.revisionEsperada);
  const current = revision(row.revisionActual);
  const version = row.version === null ? null : id(numberLiteral(row.version));
  const state = row.estadoCarga;
  const object = row.estadoObjeto;
  check(BigInt(current) >= BigInt(expected));
  if (state === "confirmada") {
    check(version && BigInt(version) === BigInt(expected) + 1n && BigInt(current) >= BigInt(version) &&
      row.confirmada && stamp(row.confirmada) && ["vigente", "vencida", "futura"].includes(row.vigencia) &&
      ["disponible", "ausente", "no_disponible"].includes(object) && row.descargable === (object === "disponible"));
  } else {
    check(version === null && row.confirmada === null && row.descargable === false && row.vigencia === "sin_confirmar");
    check(((state === "pendiente" || state === "transfiriendo") && object === "pendiente") ||
      (state === "incompleta" && object === "sin_referencia") ||
      (state === "por_confirmar" && ["verificado", "ausente", "no_disponible"].includes(object)));
  }
  return { ...row, expedienteId: folder, revisionEsperada: expected, revisionActual: current, version,
    longitud: Number(row.longitud) };
}

export function readHistory(raw: unknown, folder: string, cursor?: string) {
  const data = raw as Schema["HistorialDocumental"];
  check(Array.isArray(data?.documentos) && data.documentos.length <= pageSize);
  const items = data.documentos.map(item => readEntry(item, folder));
  const next = data.siguiente === null ? null : id(numberLiteral(data.siguiente));
  check(!next || items.length === pageSize && (!cursor || BigInt(next) < BigInt(cursor)));
  const versions = items.filter(i => i.version).map(i => i.documentoId + "/" + i.version);
  check(new Set(items.map(i => i.referenciaOperacion)).size === items.length && new Set(versions).size === versions.length);
  return { items, next };
}

export function registration(row: Entry): Registration {
  const { documentoId, nombre, longitud, sha256, vigenteDesde, vigenteHasta, referenciaOperacion, revisionEsperada } = row;
  return { document: documentoId, body: { nombre, longitud, sha256, vigenteDesde, vigenteHasta, referenciaOperacion, revisionEsperada } };
}

export function sameAttempt(row: Entry, request: Registration) {
  const body = request.body;
  return row.documentoId === request.document && row.referenciaOperacion === body.referenciaOperacion &&
    row.nombre === body.nombre && row.sha256 === body.sha256 && row.longitud === body.longitud &&
    row.revisionEsperada === body.revisionEsperada && row.vigenteDesde === body.vigenteDesde &&
    row.vigenteHasta === body.vigenteHasta;
}

export const obsolete = (row: Entry) => !row.version && row.revisionEsperada !== row.revisionActual;
export function description(row: Entry) {
  if (row.estadoObjeto === "ausente") return "Objeto ausente";
  if (row.estadoObjeto === "no_disponible") return "Almacén no disponible";
  if (row.descargable) return "Disponible";
  if (row.estadoCarga === "por_confirmar") return "Falta confirmar";
  if (row.estadoCarga === "incompleta") return "Transferencia fallida";
  if (row.estadoCarga === "transfiriendo") return "En transferencia";
  return "Carga pendiente";
}

export class InputError extends Error {}

export async function sha256(bytes: ArrayBuffer) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("").toUpperCase();
}

export async function inspect(file: File) {
  if (!filename(file.name)) throw new InputError("Usa un nombre sencillo de hasta 120 caracteres con extensión PDF o TXT.");
  if (!file.size || file.size > 5_000_000) throw new InputError("El archivo debe tener entre 1 y 5 000 000 bytes.");
  const bytes = await file.arrayBuffer();
  if (/\.pdf$/i.test(file.name)) {
    const data = new Uint8Array(bytes);
    let end = data.length;
    while (end && [9, 10, 12, 13, 32].includes(data[end - 1])) end--;
    if (end <= 13 || !/^%PDF-(1\.[0-7]|2\.0)[\r\n]/.test(new TextDecoder().decode(data.slice(0, 9))) ||
      new TextDecoder().decode(data.slice(end - 5, end)) !== "%%EOF") throw new InputError("Revisa la cabecera y el cierre del PDF.");
  } else {
    let text: string;
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
    catch { throw new InputError("El texto debe estar codificado en UTF-8."); }
    if (text.startsWith("%PDF-") || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/u.test(text))
      throw new InputError("El contenido no corresponde a un archivo de texto.");
  }
  return { nombre: file.name, longitud: file.size, sha256: await sha256(bytes) };
}
