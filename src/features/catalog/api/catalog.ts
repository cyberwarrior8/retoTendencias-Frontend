import { ApiError, type ApiClient } from "../../../shared/api/client";
import type { components } from "../../../shared/api/contract/openapi";
import { id } from "../../../shared/api/contract/id";
import { numberLiteral, parseExact } from "../../../shared/api/contract/numbers";

type Schema = components["schemas"];
export type Item = Schema["InsumoCatalogo"] & { revision: string; revisionActual: string };
export type References = Schema["ReferenciasCatalogo"];
export type Data = Schema["DatosInsumo"];
export type Result = Schema["ResultadoCatalogo"];
export type Query = { texto: string; fecha: string; vista: "vigentes" | "historial"; estado: string; pagina: number };
export type Request = { path: string; method: "POST" | "PUT"; body: File | string; reference: string };

export const termError = "Usa hasta 200 caracteres sin caracteres de control.";
export function catalogTerm(value: string) {
  const term = value.trim();
  return [...term].length > 200 || /\p{Cc}/u.test(term) ? null : term;
}

function text(value: unknown): value is string {
  return typeof value === "string" && !!value.trim();
}
function invalid(): never { throw new Error("Respuesta de catálogo incompatible"); }
function readItem(value: unknown): Item {
  const item = value as Item;
  if (!item || ![item.codigo, item.nombre, item.codigoUnspsc, item.codigoAuxiliar, item.codigoUnidad,
    item.precioReferencia, item.vigenteDesde].every(text) || typeof item.vigente !== "boolean" ||
    !(item.descripcionTecnica === null || typeof item.descripcionTecnica === "string") ||
    !/^[A-Z0-9_-]{2,32}$/.test(item.codigo) || !/^\d{1,16}\.\d{2}$/.test(item.precioReferencia) ||
    !["ACTIVO", "INACTIVO"].includes(item.estado)) invalid();
  const revision = id(numberLiteral(item.revision));
  const revisionActual = id(numberLiteral(item.revisionActual));
  if (BigInt(revision) > BigInt(revisionActual)) invalid();
  return { ...item, revision, revisionActual };
}

export function readPage(value: unknown, query: Query) {
  const page = value as Schema["PaginaCatalogo"];
  if (!page || page.vista !== query.vista || !text(page.fecha) || (query.fecha && page.fecha !== query.fecha)
    || Number(page.pagina) !== query.pagina || Number(page.tamano) !== 20 ||
    !(page.moneda === null || text(page.moneda)) || !Array.isArray(page.items) || page.items.length > 20) invalid();
  const total = numberLiteral(page.total);
  return { ...page, items: page.items.map(readItem), total: total === 0 || total === "0" ? "0" : id(total) };
}
function readReferences(value: unknown): References {
  const refs = value as References;
  for (const list of [refs?.unspsc, refs?.auxiliares, refs?.unidades]) {
    if (!Array.isArray(list) || !list.every(r => text(r?.codigo) && text(r?.nombre))) invalid();
  }
  return refs;
}
export function readResult(value: unknown, reference: string): Result {
  const result = value as Result;
  if (result?.estado !== "CONFIRMADO" || result.referenciaOperacion !== reference || !text(result.importacionId)
      || !Array.isArray(result.filas) || !result.filas.length || result.filas.length > 5000) invalid();
  return { ...result, filas: result.filas.map(row => {
    if (!text(row?.codigo) || !Number.isSafeInteger(Number(row.fila))) invalid();
    return { ...row, revision: id(numberLiteral(row.revision)) };
  }) };
}

const items = "catalogo/insumos";
const uploads = "catalogo/importaciones";
export function change(data: Data): Request {
  const editing = data.revisionEsperada != null;
  return { path: editing ? items + "/" + encodeURIComponent(data.codigo) : items,
    method: editing ? "PUT" : "POST", body: JSON.stringify(data), reference: data.referenciaOperacion };
}
export function upload(file: File, reference: string): Request {
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (!file.size || file.size > 5_000_000 || !["csv", "xlsx"].includes(extension ?? ""))
    throw new Error("Elige un CSV o XLSX con datos, de hasta 5 000 000 bytes.");
  return { path: uploads + "?" + new URLSearchParams({ formato: extension!, referenciaOperacion: reference }),
    method: "POST", body: file, reference };
}

export function catalogService(api: ApiClient, lifetime: AbortSignal) {
  const options = () => ({ signal: AbortSignal.any([lifetime, AbortSignal.timeout(45_000)]), parseJson: parseExact });
  return {
    references(signal: AbortSignal) {
      const opts = options();
      return api("catalogo/referencias", readReferences,
        { ...opts, signal: AbortSignal.any([signal, opts.signal]) });
    },
    async load(query: Query) {
      const params = new URLSearchParams({ vista: query.vista, pagina: String(query.pagina), tamano: "20" });
      if (query.texto) params.set("texto", query.texto);
      if (query.fecha) params.set("fecha", query.fecha);
      if (query.estado) params.set("estado", query.estado);
      const [page, refs] = await Promise.all([
        api(items + "?" + params, value => readPage(value, query), options()),
        api("catalogo/referencias", readReferences, options()),
      ]);
      return { page, refs };
    },
    send({ path, body, method, reference }: Request) {
      return api(path, value => readResult(value, reference), {
        ...options(), method, body,
        headers: { "Content-Type": typeof body === "string" ? "application/json" : "application/octet-stream" },
      });
    },
    lookup(reference: string) {
      return api(uploads + "?" + new URLSearchParams({ referenciaOperacion: reference }),
        value => readResult(value, reference), options());
    },
  };
}

export function rejection(error: unknown) {
  if (!(error instanceof ApiError)) return;
  const problem = error.problem as Partial<Schema["ProblemaCatalogo"]> | null;
  if (error.status === 409 && problem?.code === "MONEDA_PENDIENTE")
    return { message: "Activa el ejercicio preparado en otra moneda en Instituciones antes de cargar el primer precio.", errors: [] };
  if (error.status === 409) return { message: problem?.code === "CODIGO_OCUPADO"
    ? "El código ya existe. Consulta su historial para editarlo."
    : "Hay una revisión o una operación en conflicto. Actualiza la lista antes de continuar.", errors: [] };
  if (error.status !== 422 || problem?.estado !== "RECHAZADO" || Number(problem.confirmadas) !== 0) return;
  const errors = Array.isArray(problem.errores) ? problem.errores.filter(x => text(x?.campo) && text(x?.codigo)
    && Number.isSafeInteger(Number(x.fila)) && typeof x.valor === "string") : [];
  return { message: (problem.nivel === "archivo" ? "Archivo rechazado" : "Datos rechazados")
    + ". No se aplicaron filas. " + (text(problem.code) ? problem.code : ""), errors };
}
