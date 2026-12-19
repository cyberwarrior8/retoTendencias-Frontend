import { ApiError, type ApiClient } from "../../../shared/api/client";
import { id } from "../../../shared/api/contract/id";
import { numberLiteral, parseExact } from "../../../shared/api/contract/numbers";
import type { components } from "../../../shared/api/contract/openapi";
import type { Session } from "../../../shared/api/contract/session";
import { amount, scaled, type Snapshot } from "../model/lines";
import { canWrite, type Header } from "./headers";

type Schema = components["schemas"];
export type Format = "csv" | "xlsx";
export type Reference = { header: Header; reference: string };
export type Upload = Reference & { format: Format; file: File };
export type ImportedRow = Omit<Schema["FilaImportada"], "fila" | "revisionInsumo"> & {
  fila: number; revisionInsumo: string;
};
export type Report = {
  format: Format; previous: number; expected: string; revision: string | null;
  annual: string; fingerprint: string; rows: ImportedRow[];
};

export const template = "PACC-REQ-V1";
export function validReference(value: string) {
  return /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value) &&
    value !== "00000000-0000-0000-0000-000000000000";
}

export function fileError(file: File, format: Format) {
  if (!file.name.toLowerCase().endsWith("." + format)) return "El archivo no corresponde al formato seleccionado.";
  if (!file.size) return "El archivo está vacío. Selecciona uno con datos.";
  if (file.size > 5_000_000) return "El archivo supera el límite de 5 000 000 bytes.";
}

function invalid(): never { throw new Error("Resultado de importación incompatible"); }
const key = (value: unknown) => id(numberLiteral(value));
const text = (value: unknown) => typeof value === "string" && !!value.trim();
function count(value: unknown) {
  return value === 0 || value === "0" ? 0 : Number(key(value));
}

type Attributes = Pick<ImportedRow, "codigoInsumo" | "revisionInsumo" | "nombreInsumo" | "codigoUnspsc" |
  "codigoAuxiliar" | "codigoUnidad" | "importeAnual">;
function matches(row: ImportedRow, item: Attributes) {
  return row.codigoInsumo === item.codigoInsumo && row.revisionInsumo === item.revisionInsumo &&
    row.nombreInsumo === item.nombreInsumo && row.codigoUnspsc === item.codigoUnspsc &&
    row.codigoAuxiliar === item.codigoAuxiliar && row.codigoUnidad === item.codigoUnidad &&
    row.importeAnual === item.importeAnual;
}

export function readReport(value: unknown, request: Reference | Upload, preview?: Report): Report {
  const result = value as Schema["ResultadoImportacion"];
  const { header } = request;
  const confirmed = result?.estado === "CONFIRMADO";
  if ((!confirmed && result?.estado !== "VALIDADO") || result.estrategia !== "REEMPLAZO_TOTAL" ||
      result.versionPlantilla !== template || result.requerimientoId !== header.requerimientoId ||
      result.referenciaOperacion !== request.reference || result.moneda !== header.moneda ||
      key(result.ejercicioId) !== header.ejercicioId || key(result.periodoId) !== header.periodoId ||
      count(result.anio) !== header.anio || !["csv", "xlsx"].includes(result.formato) ||
      !/^[0-9A-F]{64}$/.test(result.huellaValidacion) || !Array.isArray(result.filas) ||
      !result.filas.length || result.filas.length > 5000 || count(result.validadas) !== result.filas.length ||
      count(result.confirmadas) !== (confirmed ? result.filas.length : 0)) invalid();
  const expected = key(result.revisionEsperada);
  const previous = count(result.lineasAnteriores);
  const revision = result.revision === null ? null : key(result.revision);
  if (previous > 5000 || revision !== (confirmed ? (BigInt(expected) + 1n).toString() : null)) invalid();
  // La consulta por UUID también admite una revisión histórica, sin volver a cargar el archivo.
  if ("file" in request) {
    if (request.format !== result.formato || header.revision !== expected || header.numeroLineas !== previous) invalid();
  } else if (!confirmed) invalid();
  if (preview && (!confirmed || preview.fingerprint !== result.huellaValidacion ||
      preview.rows.length !== result.filas.length || preview.annual !== result.montoAnual)) invalid();

  const ids = new Set<string>();
  let last = 1;
  let total = 0n;
  const rows = result.filas.map((item, index) => {
    const line = count(item?.fila);
    if (line <= last || !Number.isSafeInteger(line) || ![item.codigoInsumo, item.nombreInsumo,
      item.codigoUnspsc, item.codigoAuxiliar, item.codigoUnidad].every(text)) invalid();
    last = line;
    if (confirmed) {
      if (item.estado !== "CONFIRMADA" || !item.lineaId || !validReference(item.lineaId) || ids.has(item.lineaId)) invalid();
      ids.add(item.lineaId);
    } else if (item.estado !== "VALIDADA" || item.lineaId !== null) invalid();
    const cents = scaled(item.importeAnual, 2);
    if (cents === undefined || amount(cents) !== item.importeAnual) invalid();
    total += cents;
    const row = { ...item, fila: line, revisionInsumo: key(item.revisionInsumo) };
    if (preview && (preview.rows[index].fila !== line || !matches(preview.rows[index], row))) invalid();
    return row;
  });
  if (amount(total) !== result.montoAnual || scaled(result.montoAnual, 2) === undefined) invalid();
  return { format: result.formato as Format, previous, expected, revision, annual: result.montoAnual,
    fingerprint: result.huellaValidacion, rows };
}

export function compareSaved(report: Report, latest: Snapshot) {
  if (!report.revision || BigInt(latest.header.revision) < BigInt(report.revision)) invalid();
  if (latest.header.revision !== report.revision) return "newer";
  if (latest.header.montoAnual !== report.annual || latest.lines.length !== report.rows.length ||
      report.rows.some((row, i) => latest.lines[i].lineaId !== row.lineaId || !matches(row, latest.lines[i]))) invalid();
  return "same";
}

export function imports(api: ApiClient, session: Session, signal: AbortSignal) {
  function path({ header, reference }: Reference) {
    if (!canWrite(session) || !validReference(reference) || header.departamentoId !== session.departamentoId) invalid();
    return "requerimientos/" + encodeURIComponent(header.requerimientoId) + "/importaciones";
  }
  const options = () => ({ signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]), parseJson: parseExact });
  return {
    post(request: Upload, preview?: Report) {
      if (fileError(request.file, request.format) || preview?.revision) invalid();
      const query = new URLSearchParams({ formato: request.format, referenciaOperacion: request.reference,
        revisionEsperada: request.header.revision });
      if (preview) {
        query.set("huellaValidacion", preview.fingerprint);
        query.set("confirmarReemplazo", "true");
      }
      const route = path(request) + (preview ? "?" : "/prevalidar?") + query;
      return api(route, value => readReport(value, request, preview), {
        ...options(), method: "POST", body: request.file, headers: { "Content-Type": "application/octet-stream" },
      });
    },
    lookup(request: Reference | Upload, preview?: Report) {
      return api(path(request) + "/" + request.reference, value => {
        const result = readReport(value, request, preview);
        if (!result.revision) invalid();
        return result;
      }, options());
    },
  };
}

export type Rejection = {
  message: string; errors?: Schema["ErrorImportacion"][]; valid?: (string | number)[]; refresh?: boolean;
};

export function refused(error: unknown): Rejection | undefined {
  if (!(error instanceof ApiError)) return;
  const problem = error.problem as Partial<Schema["ProblemaImportacion"]> | null;
  if (problem?.code === "AUDITORIA_NO_DISPONIBLE")
    return { message: "El servidor revirtió el lote por un error de auditoría. Intenta prevalidar más tarde." };
  if (error.status === 422 && problem?.estado === "RECHAZADO" && Number(problem.confirmadas) === 0 &&
      Array.isArray(problem.errores) && Array.isArray(problem.filasValidadas)) {
    const title = problem.nivel === "archivo" ? "Archivo rechazado" :
      problem.nivel === "fila" ? "Filas con errores" : "Solicitud rechazada";
    const errors = problem.errores.filter(e => text(e?.campo) && text(e.codigo) && typeof e.valor === "string" &&
      Number.isSafeInteger(Number(e.fila)) && Number(e.fila) >= 0);
    return { message: title + ". Ninguna fila aplicada.", errors,
      valid: problem.filasValidadas.filter(f => Number.isSafeInteger(Number(f)) && Number(f) > 1) };
  }
  if (problem?.code === "PREVALIDACION_OBSOLETA")
    return { message: "Cambió el catálogo o el archivo. Prevalida otra vez y revisa la propuesta." };
  if (problem?.code === "PERIODO_NO_DISPONIBLE")
    return { message: "El periodo está cerrado, suspendido o fuera de plazo. Se conservó el archivo." };
  if (error.status === 409 || error.status === 404) return { refresh: true, message:
    problem?.code === "CONFLICTO_IDEMPOTENCIA" ? "La referencia identifica otra operación. Consulta la versión actual." :
      "El borrador cambió o ya no está disponible. Consulta la versión actual y vuelve a prevalidar." };
  if (error.status === 400) return { message: "Solicitud inválida. Revisa el formato y el archivo." };
}
