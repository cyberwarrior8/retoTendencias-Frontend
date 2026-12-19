import type { components } from "../../../shared/api/contract/openapi";
import { id } from "../../../shared/api/contract/id";
import { numberLiteral, parseExact } from "../../../shared/api/contract/numbers";
import type { ApiClient } from "../../../shared/api/client";
import type { Period } from "../../periods";

type Schema = components["schemas"];
type Scope = Pick<Period, "tenantId" | "ejercicioId" | "periodoId" | "moneda">;
export type Batch = Schema["GenerarConsolidacion"] & { ejercicioId: string; revisionEsperada: string };
export type Preview = ReturnType<typeof readPreview>;
export type Snapshot = ReturnType<typeof readSnapshot>;
export type Receipt = ReturnType<typeof readReceipt>;

function requireValue(ok: unknown): asserts ok {
  if (!ok) throw new Error("El resultado del corte no se pudo conciliar");
}
const key = (value: unknown) => id(numberLiteral(value));
const optional = (value: unknown) => value === null ? null : key(value);
const text = (value: string) => typeof value === "string" && !!value.trim();
const stamp = (value: string) => text(value) && Number.isFinite(Date.parse(value));
const uuid = (value: string) => text(value) &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const count = (value: unknown) => {
  requireValue(Number.isSafeInteger(value) && Number(value) >= 0);
  return Number(value);
};
function quarter(value: unknown) {
  const result = count(value);
  requireValue(result >= 1 && result <= 4);
  return result;
}
function cents(amount: string) {
  requireValue(typeof amount === "string" && /^\d{1,30}\.\d{2}$/.test(amount));
  return BigInt(amount.replace(".", ""));
}
const states = ["borrador", "en_revision", "observado", "corregido", "aprobado_area",
  "aprobado_presupuesto", "rechazado"];

export function readPreview(value: unknown, period: Scope) {
  const data = value as Schema["ElegibilidadPlan"];
  requireValue(key(data?.periodoId) === period.periodoId && key(data.ejercicioId) === period.ejercicioId &&
    data.moneda === period.moneda && ["creado", "abierto", "suspendido", "cerrado"].includes(data.estadoPeriodo) &&
    Array.isArray(data.requerimientos));
  const ids = new Set<string>();
  const requerimientos = data.requerimientos.map(row => {
    requireValue(text(row.requerimientoId) && !ids.has(row.requerimientoId) && states.includes(row.estado) &&
      row.elegible === (row.estado === "aprobado_presupuesto") &&
      (row.elegible ? row.montoAnual !== null && cents(row.montoAnual) >= 0n : row.montoAnual === null));
    ids.add(row.requerimientoId);
    return { ...row, revision: key(row.revision), departamentoId: key(row.departamentoId),
      numeroLineas: count(row.numeroLineas) };
  });
  return { ...period, estadoPeriodo: data.estadoPeriodo, revisionPeriodo: key(data.revisionPeriodo), requerimientos };
}

function identity(row: { requerimientoId: string; lineaId: string; trimestre: number | string }) {
  requireValue(text(row.requerimientoId) && uuid(row.lineaId));
  return JSON.stringify([row.requerimientoId, row.lineaId, quarter(row.trimestre)]);
}

// Reconciliar centavos sin convertir importes a punto flotante ni sumar dos veces un mismo origen.
export function readSnapshot(value: unknown, scope: Scope) {
  const data = value as Schema["VersionPlan"];
  requireValue(key(data?.tenantId) === scope.tenantId && key(data.periodoId) === scope.periodoId &&
    key(data.ejercicioId) === scope.ejercicioId && data.moneda === scope.moneda &&
    stamp(data.corte) && stamp(data.creada) && text(data.criterios) && uuid(data.referenciaOperacion) &&
    Array.isArray(data.grupos) && data.grupos.length && Array.isArray(data.exclusiones) &&
    Array.isArray(data.duplicados));
  const contributions = new Set<string>();
  const revisions = new Map<string, string>();
  const keys = new Set<string>();
  let total = 0n;
  const grupos = data.grupos.map(group => {
    const grupoId = key(group.grupoId);
    const trimestre = quarter(group.trimestre);
    requireValue(!keys.has(grupoId) && scope.moneda === group.moneda && text(group.rubro) &&
      text(group.codigoUnspsc) && text(group.codigoUnidad) && text(group.codigoAuxiliar) &&
      Array.isArray(group.origenes) && group.origenes.length);
    keys.add(grupoId);
    let amount = 0n;
    const origenes = group.origenes.map(source => {
      const item = identity(source);
      const revision = key(source.revision);
      const prior = revisions.get(source.requerimientoId);
      requireValue(!contributions.has(item) && (!prior || prior === revision) &&
        quarter(source.trimestre) === trimestre && text(source.codigoInsumo) &&
        typeof source.cantidad === "string" && /^\d+(\.\d+)?$/.test(source.cantidad) &&
        typeof source.precioUnitario === "string" && /^\d+(\.\d+)?$/.test(source.precioUnitario));
      contributions.add(item);
      revisions.set(source.requerimientoId, revision);
      amount += cents(source.importe);
      return { ...source, revision, trimestre, revisionInsumo: key(source.revisionInsumo),
        proyectoId: optional(source.proyectoId), fuenteId: optional(source.fuenteId) };
    });
    requireValue(amount === cents(group.importe));
    total += amount;
    return { ...group, grupoId, trimestre, departamentoId: key(group.departamentoId), origenes };
  });
  requireValue(total === cents(data.total));
  const exclusiones = data.exclusiones.map(row => {
    requireValue(text(row.requerimiento) && !revisions.has(row.requerimiento) && states.includes(row.estado) &&
      row.estado !== "aprobado_presupuesto");
    revisions.set(row.requerimiento, "");
    return { ...row, revision: key(row.revision), lineas: count(row.lineas) };
  });
  const duplicados = data.duplicados.map(row => {
    requireValue(contributions.delete(identity(row)) && revisions.get(row.requerimientoId) === key(row.revision));
    return { ...row, revision: key(row.revision), trimestre: quarter(row.trimestre),
      repeticiones: key(row.repeticiones) };
  });
  return { versionId: key(data.versionId), tenantId: scope.tenantId, ejercicioId: scope.ejercicioId,
    periodoId: scope.periodoId, referenciaOperacion: data.referenciaOperacion, corte: data.corte,
    creada: data.creada, criterios: data.criterios, recuperadaDe: optional(data.recuperadaDe),
    moneda: data.moneda, total: data.total, grupos, exclusiones, duplicados };
}

export function readReceipt(value: unknown, scope: Scope, batch: Batch) {
  const data = value as Schema["ResultadoConsolidacion"];
  requireValue(key(data?.ejercicioId) === scope.ejercicioId && key(data.periodoId) === scope.periodoId &&
    key(data.revisionEsperada) === batch.revisionEsperada && data.referenciaOperacion === batch.referenciaOperacion &&
    stamp(data.iniciada) && ["en_proceso", "sin_confirmar", "fallido", "consolidado"].includes(data.estado) &&
    (data.estado === "fallido" ? typeof data.codigoError === "string" && text(data.codigoError) : data.codigoError === null));
  const version = data.version === null ? null : readSnapshot(data.version, scope);
  requireValue(data.estado === "consolidado" ? version?.referenciaOperacion === batch.referenciaOperacion &&
    !version.recuperadaDe : version === null);
  return { estado: data.estado, codigoError: data.codigoError, iniciada: data.iniciada, version };
}

export function consolidation(api: ApiClient, scope: Scope, signal: AbortSignal) {
  const path = "periodos/" + scope.periodoId;
  const root = path + "/consolidaciones";
  const options = () => ({ signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]), parseJson: parseExact });
  return {
    preview: () => api(root + "/elegibilidad", value => readPreview(value, scope), options()),
    run: (batch: Batch) => api(root, value => readReceipt(value, scope, batch), {
      ...options(), method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(batch),
    }),
    status: (batch: Batch) => api(root + "/" + batch.referenciaOperacion,
      value => readReceipt(value, scope, batch), options()),
    version: (versionId: string) => api(path + "/versiones/" + id(versionId), value => {
      const result = readSnapshot(value, scope);
      requireValue(result.versionId === versionId);
      return result;
    }, options()),
  };
}
