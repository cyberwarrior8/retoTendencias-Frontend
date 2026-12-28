import { useEffect, useRef } from "react";
import { reviewStates } from "../../requisitions";
import type { Snapshot } from "../api/consolidation";
import { cents } from "../api/values";
import { displayAmount } from "../model/totals";
import { PlanGroups } from "./PlanGroups";

export function PlanSnapshot({ plan, year, estimate }: { plan: Snapshot; year: string | number; estimate?: bigint }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (estimate !== undefined) title.current?.focus();
  }, [estimate, plan.versionId]);
  const sources = plan.grupos.reduce((sum, group) => sum + group.origenes.length, 0);
  const amount = cents(plan.total);
  return <section className="surface plan-result" aria-label="Versión consolidada">
    <h2 ref={title} tabIndex={-1}>Versión consolidada {plan.versionId}</h2>
    <dl className="plan-metrics">
      <div><dt>Monto confirmado</dt><dd>{displayAmount(amount, plan.moneda)}</dd></div>
      <div><dt>Grupos</dt><dd>{plan.grupos.length}</dd></div>
      <div><dt>Aportes de origen</dt><dd>{sources}</dd></div>
      <div><dt>Exclusiones</dt><dd>{plan.exclusiones.length}</dd></div>
    </dl>
    {estimate !== undefined && estimate !== amount && <p className="plan-difference">
      El monto de la vista previa era {displayAmount(estimate, plan.moneda)}.
      El monto confirmado corresponde a las aprobaciones registradas al corte.
    </p>}
    <p>Corte <time dateTime={plan.corte}>{plan.corte}</time></p>
    <small>Ejercicio fiscal {year}, periodo {plan.periodoId}</small>
    <small>{plan.criterios}</small>
    <PlanGroups key={plan.versionId} groups={plan.grupos} currency={plan.moneda} />
    <h3>Duplicados técnicos</h3>
    {!plan.duplicados.length ? <p>Sin repeticiones.</p> : <>
      <p>Cada aporte repetido se sumó una sola vez.</p>
      <ul>{plan.duplicados.map(row => <li key={row.requerimientoId + "/" + row.lineaId + "/" + row.trimestre}>
        Requerimiento {row.requerimientoId}, revisión {row.revision}
        <small>Línea {row.lineaId}, T{row.trimestre}</small>
        <small>Repeticiones adicionales {row.repeticiones}</small>
      </li>)}</ul>
    </>}
    <h3>Exclusiones al corte</h3>
    {!plan.exclusiones.length ? <p>Sin exclusiones.</p> : <ul>
      {plan.exclusiones.map(row => <li key={row.requerimiento}>
        {row.requerimiento}
        <small>Revisión {row.revision}, {reviewStates[row.estado]}</small>
        <small>{row.lineas === 1 ? "1 línea" : row.lineas + " líneas"}</small>
      </li>)}
    </ul>}
  </section>;
}
