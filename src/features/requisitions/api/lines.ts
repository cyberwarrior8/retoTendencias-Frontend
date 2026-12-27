import { ApiError, type ApiClient } from "../../../shared/api/client";
import { id } from "../../../shared/api/contract/id";
import { numberLiteral, parseExact } from "../../../shared/api/contract/numbers";
import type { components } from "../../../shared/api/contract/openapi";
import type { Session } from "../../../shared/api/contract/session";
import { readPage } from "../../catalog";
import { readPeriod } from "../../periods";
import { amount, calculate, canSend, preview, quarters, scaled, type Intent, type Line, type Snapshot } from "../model/lines";
import { canWrite, type Header, type Service } from "./headers";
import { imports } from "./imports";

type Schema = components["schemas"];
type Receipt = Schema["Transicion"] & { revisionActual: string };
type Submitted = Schema["EnRevision"] & { revisionActual: string; departamentoId: string; periodoId: string };
export type Result = { type: "send"; receipt: Receipt } | { type: "save"; revision: string; lines: Line[] };
function invalid(): never { throw new Error("Detalle incompatible"); }
const key = (value: unknown) => id(numberLiteral(value));
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
function text(value: unknown) { return typeof value === "string" && !!value.trim(); }

export function readDetail(value: unknown, expected: string, state = "borrador") {
  const data = value as Schema["DetalleBorrador"];
  if (data?.requerimientoId !== expected || data.estado !== state ||
      typeof data.moneda !== "string" || !/^[A-Z]{3}$/.test(data.moneda) ||
      !Array.isArray(data.lineas) || data.lineas.length > 5000) invalid();
  const ids = new Set<string>();
  const lines: Line[] = data.lineas.map(item => {
    if (!text(item?.lineaId) || !uuid.test(item.lineaId) || ids.has(item.lineaId) ||
        ![item.codigoInsumo, item.nombreInsumo, item.codigoAuxiliar, item.codigoUnidad, item.codigoUnspsc].every(text) ||
        !(item.rubro === null || text(item.rubro)) ||
        !(item.descripcionTecnica === null || typeof item.descripcionTecnica === "string")) invalid();
    ids.add(item.lineaId);
    const line = { ...item, revisionInsumo: key(item.revisionInsumo) };
    const result = calculate(line);
    if (result.field || amount(result.annual) !== line.importeAnual ||
        quarters.some(q => line[`importeT${q}`] !== result.parts[q - 1])) invalid();
    return line;
  });
  if (typeof data.montoAnual !== "string" || preview(lines).annual !== data.montoAnual) invalid();
  return { revision: key(data.revision), lines, annual: data.montoAnual, currency: data.moneda };
}

export function checkResult(value: unknown, source: Header, action: Intent): Result {
  const revision = BigInt(source.revision) + 1n;
  if (action.type === "send") {
    const receipt = value as Receipt;
    if (receipt?.requerimientoId !== source.requerimientoId || receipt.estado !== "en_revision" ||
        receipt.accion !== "EnviarRevision" || receipt.referenciaOperacion !== action.data.referenciaOperacion ||
        receipt.montoAnual !== source.montoAnual || receipt.moneda !== source.moneda ||
        !text(receipt.instante) || BigInt(key(receipt.revisionActual)) !== revision) invalid();
    return { type: "send", receipt: { ...receipt, revisionActual: revision.toString() } };
  }
  const result = readDetail(value, source.requerimientoId, source.estado === "borrador" ? "borrador" : "observado");
  if (BigInt(result.revision) !== revision || result.currency !== source.moneda ||
      result.lines.length !== action.data.lineas.length) invalid();
  result.lines.forEach((line, index) => {
    const input = action.data.lineas[index];
    if ((input.lineaId && input.lineaId !== line.lineaId) || input.rubro !== line.rubro ||
        input.descripcionTecnica !== line.descripcionTecnica || input.codigoInsumo !== line.codigoInsumo ||
        String(input.revisionInsumo) !== line.revisionInsumo || scaled(input.precioUnitario, 2) !== scaled(line.precioUnitario, 2)
        || quarters.some(q => scaled(input[`cantidadT${q}`], 4) !== scaled(line[`cantidadT${q}`], 4))) invalid();
  });
  return { type: "save", revision: result.revision, lines: result.lines };
}

export function canViewQueue(session: Session) {
  return session.tenantId !== "0" && session.permisos.includes("requerimientos.consultar") &&
    (!!session.departamentoId || session.rol === "presupuesto") &&
    (session.rol === "planificador" || session.permisos.includes("aprobaciones.consultar"));
}

export function detailService(api: ApiClient, session: Session, lifetime: AbortSignal, headers: Service) {
  const options = () => ({ signal: AbortSignal.any([lifetime, AbortSignal.timeout(30_000)]), parseJson: parseExact });
  const path = (id: string) => "requerimientos/" + encodeURIComponent(id);
  return {
    imports: imports(api, session, lifetime),
    async snapshot(id: string): Promise<Snapshot> {
      const header = await headers.detail(id);
      const detail = await api(path(id) + "/lineas", value => readDetail(value, id, header.estado), options());
      if (header.revision !== detail.revision || header.montoAnual !== detail.annual ||
          header.moneda !== detail.currency || header.numeroLineas !== detail.lines.length)
        throw new ApiError(409, { code: "REVISION_OBSOLETA" });
      return { header, lines: detail.lines };
    },
    async periodOpen(source: Header) {
      if (session.permisos.includes("periodos.consultar")) {
        return api("periodos/" + source.periodoId, value => {
          const period = readPeriod(value, session);
          if (period.periodoId !== source.periodoId || period.ejercicioId !== source.ejercicioId) invalid();
          return period.admiteCaptura;
        }, options());
      }
      const current = await headers.detail(source.requerimientoId);
      if (current.periodoId !== source.periodoId || current.ejercicioId !== source.ejercicioId) invalid();
      return current.estadoPeriodo === "abierto";
    },
    catalog(texto: string, pagina: number, signal: AbortSignal) {
      if (!canWrite(session) || !session.permisos.includes("catalogo.consultar")) invalid();
      const query = { texto, pagina, vista: "vigentes" as const, estado: "", fecha: "" };
      const params = new URLSearchParams({ vista: query.vista, tamano: "20", pagina: String(pagina) });
      if (texto) params.set("texto", texto);
      const opts = options();
      return api("catalogo/insumos?" + params, value => {
        const page = readPage(value, query);
        if (page.items.some(item => !item.vigente || item.estado !== "ACTIVO")) invalid();
        return page;
      }, { ...opts, signal: AbortSignal.any([signal, opts.signal]) });
    },
    execute(source: Header, action: Intent, lookup = false) {
      if (action.data.revisionEsperada !== source.revision || source.departamentoId !== session.departamentoId ||
          !(action.type === "save" ? canWrite(session) : canSend(session))) invalid();
      const write = path(source.requerimientoId) + (action.type === "send" ? "/acciones" : "/lineas");
      const read = write + (action.type === "send" ? "/" : "/operaciones/") + action.data.referenciaOperacion;
      return api(lookup ? read : write, value => checkResult(value, source, action), lookup ? options() : {
        ...options(), method: action.type === "send" ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(action.data),
      });
    },
    queue() {
      if (!canViewQueue(session)) invalid();
      return api("requerimientos/en-revision", value => {
        if (!Array.isArray(value)) invalid();
        return value.map((item: Submitted) => {
          const departamentoId = key(item?.departamentoId);
          if ((session.departamentoId && departamentoId !== session.departamentoId) || !text(item.requerimientoId) ||
              item.estado !== "en_revision" || !text(item.instante) || !text(item.moneda) ||
              scaled(item.montoAnual, 2) === undefined || typeof item.anio !== "number" ||
              typeof item.numeroLineas !== "number") invalid();
          return { ...item, departamentoId, periodoId: key(item.periodoId), revisionActual: key(item.revisionActual) };
        });
      }, options());
    },
  };
}

export type Details = ReturnType<typeof detailService>;
