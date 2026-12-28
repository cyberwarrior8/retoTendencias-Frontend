import { civilInterval } from "../../../shared/references";
import { References } from "../../../shared/ui/References";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { Pager } from "../../../shared/ui";
import { pageSize, stages, type Criteria, type Dimensions, type Report, type Stage } from "../model/orders";

export function DimensionFilters({ value, choices, change, busy }: {
  value: Criteria; choices?: Dimensions; change: (filters: Criteria) => void; busy: boolean;
}) {
  return <>
    <label>Proyecto
      <WrappedSelect disabled={busy || !choices} value={value.proyectoId ?? ""}
        onChange={e => change({ ...value, proyectoId: e.target.value || null })}>
        <option value="">Todos los proyectos</option>
        {choices?.projects.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
      </WrappedSelect>
    </label>
    <label>Proveedor
      <WrappedSelect disabled={busy || !choices} value={value.proveedor ?? ""}
        onChange={e => change({ ...value, proveedor: e.target.value || null })}>
        <option value="">Todos los proveedores</option>
        {value.proveedor && choices && !choices.suppliers.includes(value.proveedor) &&
          <option value={value.proveedor}>{value.proveedor} (sin órdenes al corte)</option>}
        {choices?.suppliers.map(s => <option key={s} value={s}>{s}</option>)}
      </WrappedSelect>
    </label>
    <label>Partida
      <WrappedSelect disabled={busy || !choices} value={value.partidaId ?? ""}
        onChange={e => change({ ...value, partidaId: e.target.value || null })}>
        <option value="">Todas las partidas</option>
        {choices?.accounts.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
      </WrappedSelect>
    </label>
  </>;
}

export function Totals({ data }: { data: Report }) {
  const { proyectoId, partidaId, proveedor } = data.criteria;
  const labels = [
    data.choices.projects.find(p => p.id === proyectoId)?.label,
    proveedor,
    data.choices.accounts.find(p => p.id === partidaId)?.label,
  ].filter(Boolean);
  return <>
    <div className="panel-context">
      <strong>{data.count} {data.count === 1 ? "documento" : "documentos"}</strong>
      <strong>{data.period.anio} {data.period.moneda}</strong>
      <small>{civilInterval(data.period)}. {data.version ? "Versión publicada " + data.version : "Sin publicación al corte"}
        </small><small>Corte <time dateTime={data.criteria.corte}>{data.criteria.corte}</time></small>
      {labels.map((label, index) => <small key={index}>{label}</small>)}
      <References values={{ Periodo: data.period.periodoId, Departamento: data.criteria.departamentoId,
        Proyecto: proyectoId, Partida: partidaId }} />
    </div>
    <dl className="order-totals" aria-label="Totales del reporte">
      {(Object.keys(stages) as Stage[]).map(k => <div key={k}><dt>{stages[k]}</dt>
        <dd>{data.totals[k]} {data.period.moneda}</dd></div>)}
    </dl>
    <details className="calculation">
      <summary>Cómo se agrupan los importes</summary>
      <p>Cada etapa suma todas las páginas según la fecha del documento. Un documento puede corresponder a varios proyectos del plan.</p>
      <p>Para comparar los pagos con el panel, usa el mismo corte, periodo, departamento y trimestre, sin otros filtros.</p>
    </details>
  </>;
}

const kinds = { orden: "Orden", contrato: "Contrato", recepcion: "Recepción", factura: "Factura", pago: "Pago" };

export function Documents({ data, go }: { data: Report; go: (page: number) => void }) {
  if (!data.count) return <p role="status">Sin movimientos para esta selección. Puedes descargar el reporte vacío.</p>;
  const pages = Math.ceil(data.count / pageSize);
  return <section className="surface" aria-label="Documentos de compra">
    <div className="order-header">
      <h3>Documentos por fecha</h3>
      <small>{(data.page - 1) * pageSize + 1}–{Math.min(data.page * pageSize, data.count)} de {data.count}</small>
    </div>
    <ol className="order-rows" start={(data.page - 1) * pageSize + 1}>
      {data.rows.map(r => <li key={r.id}>
        <div>
          <small>{r.date} T{r.quarter}</small>
          <strong>{kinds[r.stage]} {r.number}</strong>
          <details>
            <summary>Origen del registro {r.id}</summary>
            <small>Solicitud SC-{r.request} del expediente {r.file}{r.origin && ". Registro anterior " + r.origin}</small>
            <small>Versión {r.version}, grupo {r.group}, departamento {r.departmentId}</small>
            <small>Rubro {r.category}, auxiliar {r.code}</small>
            {r.projects.length ? r.projects.map(p => <small key={p.id}>Proyecto {p.label}</small>) : <small>Sin proyecto</small>}
          </details>
        </div>
        <div>
          <small>{r.department}</small>
          {r.supplier ?? "Sin proveedor"}
          <small>{r.account ? "Partida " + r.account : "Sin partida"}</small>
        </div>
        <strong>{r.amount} {data.period.moneda}</strong>
      </li>)}
    </ol>
    {pages > 1 && <Pager page={data.page} total={pages} change={go} />}
  </section>;
}
