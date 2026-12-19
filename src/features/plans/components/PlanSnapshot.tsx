import type { Snapshot } from "../api/consolidation";

export function PlanSnapshot({ plan }: { plan: Snapshot }) {
  const sources = plan.grupos.reduce((sum, group) => sum + group.origenes.length, 0);
  return <section className="surface plan-result" aria-label="Versión consolidada">
    <h2>Versión {plan.versionId} · {plan.total} {plan.moneda}</h2>
    <p>Corte <time dateTime={plan.corte}>{plan.corte}</time> · {plan.criterios}</p>
    <p>Periodo {plan.periodoId} · Ejercicio {plan.ejercicioId}</p>
    <p>Grupos · {plan.grupos.length} / Aportes de origen · {sources} / Exclusiones · {plan.exclusiones.length}</p>
    <h3>Duplicados técnicos</h3>
    {!plan.duplicados.length ? <p>Sin repeticiones.</p> : <>
      <p>Cada aporte repetido se sumó una sola vez.</p>
      <ul>{plan.duplicados.map(row => <li key={row.lineaId + "/" + row.trimestre}>
        {row.requerimientoId} · Revisión {row.revision} · Línea {row.lineaId} · T{row.trimestre}
        {" · Repeticiones adicionales "}{row.repeticiones}
      </li>)}</ul>
    </>}
    <h3>Exclusiones al corte</h3>
    {!plan.exclusiones.length ? <p>Sin exclusiones.</p> : <ul>
      {plan.exclusiones.map(row => <li key={row.requerimiento}>
        {row.requerimiento} · Revisión {row.revision} · {row.estado.replaceAll("_", " ")} · Líneas {row.lineas}
      </li>)}
    </ul>}
    <h3>Grupos y procedencia</h3>
    {plan.grupos.map(group => <details key={group.grupoId}>
      <summary>
        <strong>{group.importe} {group.moneda}</strong> · T{group.trimestre} · {group.rubro}
        {" · Departamento "}{group.departamentoId} · {group.codigoUnidad} · Auxiliar {group.codigoAuxiliar}
        {" · UNSPSC "}{group.codigoUnspsc} · Aportes {group.origenes.length}
      </summary>
      <ol>{group.origenes.map(row => <li key={row.requerimientoId + "/" + row.lineaId}>
        <b>{row.codigoInsumo} · Revisión de insumo {row.revisionInsumo}</b>
        <p>{row.cantidad} {group.codigoUnidad} × {row.precioUnitario} · Importe {row.importe} {group.moneda}</p>
        <small>Requerimiento {row.requerimientoId} · Revisión {row.revision}</small>
        <small>Línea {row.lineaId} · T{row.trimestre}</small>
        <small>Proyecto {row.proyectoId ?? "Sin proyecto"} · Fuente {row.fuenteId ?? "Sin fuente"}</small>
      </li>)}</ol>
    </details>)}
  </section>;
}
