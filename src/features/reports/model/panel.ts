import { departmentLabels } from "../../../shared/references";
import { id } from "../../../shared/api/contract/id";
import { numberLiteral } from "../../../shared/api/contract/numbers";
import type { components } from "../../../shared/api/contract/openapi";

type Schema = components["schemas"];
export type Indicators = Schema["Indicadores"] & { lineasPendientesInicio: number | null };
export type Metric = Exclude<keyof Indicators, "estado">;
export type Filters = { periodoId: string; departamentoId: string | null; trimestre: number | null; corte: string };
export type Options = ReturnType<typeof readOptions>;
export type PanelData = ReturnType<typeof readPanel>;
export type Breakdown = { label: string; total: Indicators };

export function check(condition: unknown): asserts condition {
  if (!condition) throw new Error("Respuesta del panel incompatible con la consulta");
}
export const key = (v: unknown) => id(numberLiteral(v));
export const date = (s: string) => typeof s === "string" && /^\d{4}-\d\d-\d\d$/.test(s) && !s.startsWith("0000") &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
export const unique = (ids: string[]) => new Set(ids).size === ids.length;

// Date.parse solo conserva milisegundos. La API identifica cada corte hasta el microsegundo.
export function instant(value: string) {
  if (typeof value !== "string") return;
  const match = /^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.(\d{1,6}))?(Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.exec(value);
  if (!match || !date(match[1])) return;
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds)) return;
  return BigInt(milliseconds) * 1000n + BigInt((match[3] ?? "").padEnd(6, "0").slice(3));
}

export function readPeriod(p: Schema["PeriodoReporte"]) {
  const anio = key(p.anio).padStart(4, "0");
  check(anio.length === 4 && typeof p.moneda === "string" && /^[A-Z]{3}$/.test(p.moneda) &&
    date(p.desde) && date(p.hasta) && p.desde <= p.hasta);
  return { periodoId: key(p.periodoId), ejercicioId: key(p.ejercicioId), anio, moneda: p.moneda,
    desde: p.desde, hasta: p.hasta };
}

export function readOptions(value: unknown, scope: string | null) {
  const row = value as Schema["OpcionesReporte"];
  check(Array.isArray(row?.periodos) && Array.isArray(row.departamentos));
  const periodos = row.periodos.map(readPeriod);
  const departamentos = row.departamentos.map(d => {
    check(typeof d.nombre === "string" && d.nombre.trim());
    return { departamentoId: key(d.departamentoId), nombre: d.nombre };
  });
  check(unique(periodos.map(p => p.periodoId)) && unique(departamentos.map(d => d.departamentoId)));
  if (scope !== null) check(departamentos.length === 1 && departamentos[0].departamentoId === scope);
  return { periodos, departamentos };
}

export function defaults(options: Options, scope: string | null): Filters {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Santo_Domingo" }).format(new Date());
  const current = options.periodos.find(p => p.desde <= today && p.hasta >= today) ?? options.periodos[0];
  return { periodoId: current.periodoId, departamentoId: scope, trimestre: null, corte: "" };
}

export function departmentTitles(options: Options) {
  return departmentLabels(options.departamentos.map(d => ({ departamentoId: d.departamentoId, departamento: d.nombre })));
}

export function selection(options: Options, scope: string | null, filters: Filters) {
  const period = options.periodos.find(p => p.periodoId === filters.periodoId);
  const departments = options.departamentos.filter(d =>
    filters.departamentoId === null || d.departamentoId === filters.departamentoId);
  const quarters = [1, 2, 3, 4].filter(q => filters.trimestre === null || q === filters.trimestre);
  check(period && (scope === null || filters.departamentoId === scope) &&
    (filters.departamentoId === null || departments.length === 1) && quarters.length &&
    (!filters.corte || instant(filters.corte) !== undefined));
  return { period, departments, quarters, title: departmentTitles(options) };
}

export function query(filters: Filters, currency: string) {
  const search = new URLSearchParams({ periodoId: filters.periodoId, moneda: currency });
  if (filters.departamentoId !== null) search.set("departamentoId", filters.departamentoId);
  if (filters.trimestre !== null) search.set("trimestre", String(filters.trimestre));
  if (filters.corte) search.set("corte", filters.corte);
  return search;
}

export const cents = (s: string) => BigInt(s.replace(".", ""));
const amounts = ["planificado", "ejecutado", "desviacion", "pendientePago", "importePendienteInicio"] as const;
const ratios = ["porcentajeEjecucion", "variacion", "cumplimiento", "tiempoMedioDias"] as const;
function indicators(raw: Schema["Indicadores"]): Indicators {
  const count = raw.lineasPendientesInicio;
  if (typeof count === "string") check(/^(?:0|[1-9]\d{0,9})$/.test(count));
  const data = { ...raw, lineasPendientesInicio: typeof count === "string" ? Number(count) : count };
  const fields = [...amounts, ...ratios];
  if (data.estado === "sin_datos") check(data.lineasPendientesInicio === null && fields.every(k => data[k] === null));
  else {
    check(data.estado === "con_datos" && typeof data.lineasPendientesInicio === "number" &&
      Number.isSafeInteger(data.lineasPendientesInicio) && data.lineasPendientesInicio >= 0 &&
      data.lineasPendientesInicio <= 2147483647);
    for (const k of fields) {
      const v = data[k];
      check(v === null || typeof v === "string" && /^-?(?:0|[1-9]\d*)\.\d\d$/.test(v) &&
        (k === "desviacion" || k === "variacion" || !v.startsWith("-")));
    }
    check(amounts.every(k => data[k] !== null) &&
      cents(data.ejecutado!) - cents(data.planificado!) === cents(data.desviacion!) &&
      cents(data.importePendienteInicio!) <= cents(data.planificado!) &&
      (data.lineasPendientesInicio !== 0 || data.importePendienteInicio === "0.00") &&
      (data.porcentajeEjecucion === null) === (data.planificado === "0.00") &&
      (data.variacion === null) === (data.planificado === "0.00") &&
      (data.cumplimiento === null || cents(data.cumplimiento) <= 10000n));
  }
  return data;
}

function reconcile(rows: Breakdown[], total: Indicators) {
  check(rows.some(r => r.total.estado === "con_datos") === (total.estado === "con_datos"));
  check(rows.reduce((sum, r) => sum + (r.total.lineasPendientesInicio ?? 0), 0) === (total.lineasPendientesInicio ?? 0));
  for (const k of amounts) {
    check(rows.reduce((sum, r) => sum + cents(r.total[k] ?? "0.00"), 0n) === cents(total[k] ?? "0.00"));
  }
}

export function readPanel(value: unknown, selected: ReturnType<typeof selection>, filters: Filters) {
  const row = value as Schema["PanelEjecucion"];
  const { period, departments, quarters } = selected;
  const stamp = instant(row?.corte);
  check(stamp !== undefined && (!filters.corte || instant(filters.corte) === stamp) &&
    JSON.stringify(readPeriod(row.periodo)) === JSON.stringify(period) &&
    (row.departamentoId === null ? null : key(row.departamentoId)) === filters.departamentoId &&
    row.trimestre === filters.trimestre && Array.isArray(row.trimestres) && Array.isArray(row.departamentos) &&
    row.trimestres.length === quarters.length && row.departamentos.length === departments.length);
  const total = indicators(row.total);
  const version = row.versionId === null ? null : key(row.versionId);
  check(version !== null || total.estado === "sin_datos");
  const trimestres = row.trimestres.map((t, i) => {
    check(t.trimestre === quarters[i]);
    return { label: "T" + t.trimestre, total: indicators(t.total) };
  });
  const departamentos = row.departamentos.map((d, i) => {
    const expected = departments[i];
    check(key(d.departamentoId) === expected.departamentoId && d.nombre === expected.nombre);
    return { label: selected.title(expected.departamentoId), total: indicators(d.total) };
  });
  reconcile(trimestres, total);
  reconcile(departamentos, total);
  return { period, departmentId: filters.departamentoId, version, corte: row.corte, total, trimestres, departamentos,
    scope: filters.departamentoId === null ? "Toda la institución" : departamentos[0].label,
    quarter: filters.trimestre === null ? "Todos los trimestres" : trimestres[0].label };
}
