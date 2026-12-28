import { civilInterval } from "../../../shared/references";
import { References } from "../../../shared/ui/References";
import { cents, type Breakdown, type Indicators, type Metric, type PanelData } from "../model/panel";

type Definition = { key: Metric; label: string; unit: "" | "money" | "%" | "días"; meaning: string };
const definitions: Definition[] = [
  { key: "planificado", label: "Planificado", unit: "money",
    meaning: "Suma de las líneas de la versión publicada, según el trimestre del plan." },
  { key: "ejecutado", label: "Ejecutado", unit: "money",
    meaning: "Suma de los pagos según la fecha del documento de pago." },
  { key: "desviacion", label: "Desviación", unit: "money",
    meaning: "Importe ejecutado menos importe planificado." },
  { key: "pendientePago", label: "Pendiente de pago", unit: "money",
    meaning: "Facturas del trimestre menos todos sus pagos al corte, incluso los de otros trimestres." },
  { key: "lineasPendientesInicio", label: "Líneas pendientes de iniciar", unit: "",
    meaning: "Líneas publicadas sin proceso iniciado al corte para los filtros y departamentos visibles. El conteo es independiente del importe por pagar y del permiso para iniciar compras. Se excluye la línea si algún origen ya se vinculó, incluso en otra versión." },
  { key: "importePendienteInicio", label: "Importe pendiente de iniciar", unit: "money",
    meaning: "Suma del plan de esas líneas, incluidas las que requieren conciliar sus orígenes antes de iniciar. Se calcula aparte de las facturas pendientes de pago." },
  { key: "porcentajeEjecucion", label: "Ejecución", unit: "%",
    meaning: "Pagos divididos entre el plan, en porcentaje. Requiere un plan mayor que cero." },
  { key: "variacion", label: "Variación", unit: "%",
    meaning: "Desviación dividida entre el plan, en porcentaje. Requiere un plan mayor que cero." },
  { key: "cumplimiento", label: "Cumplimiento", unit: "%",
    meaning: "Porcentaje de órdenes del trimestre recibidas por completo en cantidad e importe, con o sin contrato." },
  { key: "tiempoMedioDias", label: "Tiempo medio", unit: "días",
    meaning: "Promedio de días naturales hasta la primera recepción. Solo incluye órdenes del trimestre con entregas." },
];

function value(data: Indicators, { key, unit }: Definition, currency: string) {
  if (data.estado === "sin_datos") return "Sin datos";
  if (data[key] === null) return "No aplica";
  const suffix = unit === "money" ? currency : unit;
  return data[key] + (suffix ? " " + suffix : "");
}

function Comparison({ rows, currency }: { rows: Breakdown[]; currency: string }) {
  const keys = ["planificado", "ejecutado"] as const;
  const max = rows.reduce((peak, r) => keys.reduce((n, k) => {
    const amount = cents(r.total[k] ?? "0.00");
    return amount > n ? amount : n;
  }, peak), 0n);
  return <section className="surface panel-comparison">
    <h3>Plan y pagos por trimestre en {currency}</h3>
    <div aria-hidden="true">
      {rows.map(r => <div key={r.label} className="panel-pair">
        <b>{r.label}</b>
        {r.total.estado === "sin_datos" ? <small>Sin datos</small> : <div>
          {keys.map(k => {
            const amount = cents(r.total[k]!);
            const width = max ? Number(amount * 10000n / max) / 100 : 0;
            return <div className="panel-strip" key={k}>
              <span>{k === "planificado" ? "Plan" : "Pagos"}</span>
              <span className="panel-track"><span data-series={k} style={{ width: width + "%" }} /></span>
              <b>{r.total[k]}</b>
            </div>;
          })}
        </div>}
      </div>)}
    </div>
  </section>;
}

function Detail({ rows, currency, name }: { rows: Breakdown[]; currency: string; name: string }) {
  const title = "Desglose por " + name.toLowerCase();
  return <>
    <section className="surface compact" aria-label={title}>
      <h3>{title} en {currency}</h3>
      {rows.map(row => row.total.estado === "sin_datos" ? <p key={row.label}>{row.label} sin datos</p> :
        <details key={row.label}>
          <summary>{row.label}</summary>
          <dl>{definitions.map(d => <div key={d.key}>
            <dt>{d.label}</dt><dd>{value(row.total, d, currency)}</dd>
          </div>)}</dl>
        </details>)}
    </section>
    <div className="surface panel-detail" role="region" aria-label={title} tabIndex={0}>
    <table>
      <caption>{title}. Importes en {currency}</caption>
      <thead><tr><th scope="col">{name}</th>
        {definitions.map(d => <th key={d.key} scope="col">{d.label}</th>)}
      </tr></thead>
      <tbody>
        {rows.map(row => <tr key={row.label}>
          <th scope="row">{row.label}</th>
          {row.total.estado === "sin_datos" ? <td colSpan={definitions.length}>Sin datos</td> :
            definitions.map(d => <td key={d.key}>{value(row.total, d, "")}</td>)}
        </tr>)}
      </tbody>
    </table>
    </div>
  </>;
}

export function Results({ data }: { data: PanelData }) {
  const { total, period, trimestres, departamentos } = data;
  return <>
    <div className="panel-context">
      <strong>{data.scope}</strong> <strong>{data.quarter}</strong>
      <small>Ejercicio {period.anio} {period.moneda}. {civilInterval(period)}</small>
      <small>{data.version ? "Versión publicada " + data.version : "Sin publicación al corte"}
        </small><small>Corte inclusivo <time dateTime={data.corte}>{data.corte}</time></small>
      <References values={{ Periodo: period.periodoId, Departamento: data.departmentId }} />
    </div>
    {total.estado === "sin_datos" && <p className="surface" role="status">
      Sin datos para esta selección. No hay líneas publicadas ni movimientos que mostrar.
    </p>}
    <dl className="panel-totals">
      {definitions.map(d => <div key={d.key}>
        <dt>{d.label}</dt>
        <dd>
          <strong aria-describedby={"meaning-" + d.key}>{value(total, d, period.moneda)}</strong>
          <span hidden id={"meaning-" + d.key}>{d.meaning}</span>
        </dd>
      </div>)}
    </dl>
    <details className="calculation">
      <summary>Cómo se calculan los indicadores</summary>
      <dl>{definitions.map(d => <div key={d.key}>
        <dt>{d.label}</dt>
        <dd>{d.meaning}</dd>
      </div>)}</dl>
      <small>«Sin datos» indica que faltan registros. «No aplica» indica que falta el denominador del cálculo.
        Se usa la moneda del ejercicio, sin conversiones.</small>
    </details>
    {total.estado === "con_datos" && <Comparison rows={trimestres} currency={period.moneda} />}
    <Detail name="Trimestre" rows={trimestres} currency={period.moneda} />
    {departamentos.length > 0 && <Detail name="Departamento" rows={departamentos} currency={period.moneda} />}
  </>;
}
