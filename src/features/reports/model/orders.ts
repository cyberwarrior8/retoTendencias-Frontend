import type { components } from "../../../shared/api/contract/openapi";
import { validSupplier } from "../../../shared/api/contract/supplier";
import { cents, check, date, instant, key, query, readPeriod, selection, unique, type Filters } from "./panel";

type Schema = components["schemas"];
export const stages = { orden: "Órdenes", contrato: "Contratos", recepcion: "Recepciones", factura: "Facturas", pago: "Pagos" };
export type Stage = keyof typeof stages;
export const pageSize = 5;
export const all = { proveedor: null, proyectoId: null, partidaId: null };
export type Criteria = Filters & { proveedor: string | null; proyectoId: string | null; partidaId: string | null };
export type Report = ReturnType<typeof readReport>;
export type Dimensions = Report["choices"];

const optional = (v: unknown) => v === null ? null : key(v);
const money = (v: unknown): v is string => typeof v === "string" && /^(?:0|[1-9]\d*)\.\d{2}$/.test(v);
const text = (v: unknown) => typeof v === "string" && v.trim().length > 0;
const project = (p: Schema["ProyectoReporte"]) => {
  check(text(p.codigo) && text(p.nombre));
  return { id: key(p.proyectoId), label: p.codigo + " · " + p.nombre };
};

function choicesOf(d: Schema["DimensionesCompra"]) {
  const projects = d.proyectos.map(project);
  const accounts = d.partidas.map(p => {
    check(text(p.codigo) && text(p.nombre));
    return { id: key(p.partidaId), label: p.codigo + " · " + p.nombre, code: p.codigo };
  });
  check(Array.isArray(d.proveedores) && d.proveedores.every(validSupplier) && unique(d.proveedores) &&
    unique(projects.map(p => p.id)) && unique(accounts.map(p => p.id)));
  return { projects, accounts, suppliers: d.proveedores };
}

export function parameters(criteria: Criteria, currency: string) {
  const q = query(criteria, currency);
  if (criteria.proyectoId !== null) q.set("proyectoId", key(criteria.proyectoId));
  if (criteria.partidaId !== null) q.set("partidaId", key(criteria.partidaId));
  if (criteria.proveedor !== null) {
    check(validSupplier(criteria.proveedor));
    q.set("proveedor", criteria.proveedor);
  }
  return q;
}

export function readReport(value: unknown, selected: ReturnType<typeof selection>, criteria: Criteria, page: number) {
  const data = value as Schema["ReporteCompras"];
  const { period, departments, quarters } = selected;
  const stamp = instant(data?.corte);
  check(stamp !== undefined && (!criteria.corte || instant(criteria.corte) === stamp) &&
    JSON.stringify(readPeriod(data.periodo)) === JSON.stringify(period) &&
    optional(data.departamentoId) === criteria.departamentoId && data.trimestre === criteria.trimestre &&
    optional(data.proyectoId) === criteria.proyectoId && data.proveedor === criteria.proveedor &&
    optional(data.partidaId) === criteria.partidaId && data.pagina === page && data.limite === pageSize);
  const count = data.totalFilas;
  check(typeof count === "number" && Number.isSafeInteger(count) && count >= 0 && Array.isArray(data.filas) &&
    page <= Math.max(1, Math.ceil(count / pageSize)) && data.filas.length === Math.min(count - (page - 1) * pageSize, pageSize));
  const choices = choicesOf(data.opciones);
  // El proveedor es un filtro de texto exacto. Al anticipar el corte puede quedar sin órdenes.
  check((!criteria.proyectoId || choices.projects.some(p => p.id === criteria.proyectoId)) &&
    (!criteria.partidaId || choices.accounts.some(p => p.id === criteria.partidaId)) &&
    (criteria.proveedor === null || validSupplier(criteria.proveedor) &&
      (count === 0 || choices.suppliers.includes(criteria.proveedor))));
  const totals = data.totales;
  const sums = { orden: 0n, contrato: 0n, recepcion: 0n, factura: 0n, pago: 0n };
  let lastDate = "", lastId = 0n;
  const rows = data.filas.map(r => {
    const id = key(r.registroId);
    const department = key(r.departamentoId);
    const quarter = Math.ceil(Number(r.fecha.slice(5, 7)) / 3);
    check(date(r.fecha) && r.fecha.slice(0, 4) === period.anio && quarter === r.trimestre && quarters.includes(quarter) &&
      departments.some(d => d.departamentoId === department && d.nombre === r.departamento) &&
      (r.fecha > lastDate || r.fecha === lastDate && BigInt(id) > lastId));
    lastDate = r.fecha;
    lastId = BigInt(id);
    check(text(r.numero) && text(r.codigoAuxiliar) && text(r.rubro) && typeof r.tipo === "string" &&
      Object.hasOwn(stages, r.tipo) && money(r.importe) && cents(r.importe) > 0n);
    const stage = r.tipo as Stage;
    sums[stage] += cents(r.importe);
    const origin = optional(r.origenId);
    const account = optional(r.partidaId);
    const projects = r.proyectos.map(project);
    check((stage === "orden") === (origin === null) &&
      (r.proveedor === null || choices.suppliers.includes(r.proveedor)) &&
      (criteria.proveedor === null || criteria.proveedor === r.proveedor) &&
      (account === null ? r.partida === null : choices.accounts.some(p => p.id === account && p.code === r.partida)) &&
      (criteria.partidaId === null || criteria.partidaId === account) &&
      projects.every(p => choices.projects.some(q => p.id === q.id && p.label === q.label)) &&
      (criteria.proyectoId === null || projects.some(p => p.id === criteria.proyectoId)));
    return { id, stage, origin, quarter, amount: r.importe, date: r.fecha, number: r.numero,
      file: key(r.expedienteId), request: key(r.solicitudId), version: key(r.versionId), group: key(r.grupoId),
      department: r.departamento, departmentId: department, projects, supplier: r.proveedor, account: r.partida,
      code: r.codigoAuxiliar, category: r.rubro };
  });
  check(unique(rows.map(r => r.id)));
  for (const stage of Object.keys(stages) as Stage[]) {
    check(money(totals[stage]) && (count <= pageSize ? cents(totals[stage]) === sums[stage] : cents(totals[stage]) >= sums[stage]));
  }
  return { criteria: { ...criteria, corte: data.corte }, period, version: optional(data.versionId),
    page, count, choices, rows, totals };
}
