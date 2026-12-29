import { civilInterval, departmentLabels, shortKey } from "../../../shared/references";
import { References, RequestRefs } from "../../../shared/ui/References";
import { useEffect, useRef } from "react";
import { reviewStates } from "../../requisitions";
import type { Snapshot } from "../api/consolidation";
import { cents } from "../api/values";
import { displayAmount, exclusionReason } from "../model/totals";
import { PlanGroups } from "./PlanGroups";

export function PlanSnapshot({ plan, period, estimate }: {
  plan: Snapshot; period: { anio: string | number; desde: string; hasta: string }; estimate?: bigint;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (estimate !== undefined) title.current?.focus();
  }, [estimate, plan.versionId]);
  const sources = plan.grupos.reduce((sum, group) => sum + group.origenes.length, 0);
  const amount = cents(plan.total);
  const department = departmentLabels(plan.exclusiones.flatMap(row => row.departamentoId
    ? [{ departamentoId: row.departamentoId, departamento: row.departamento }] : []));
  return <section className="surface plan-result" aria-label="Versión consolidada">
    <h2 ref={title} tabIndex={-1}>Versión consolidada {plan.versionId}</h2>
    <dl className="plan-metrics">
      <div><dt>Monto confirmado</dt><dd>{displayAmount(amount, plan.moneda)}</dd></div>
      <div><dt>Grupos</dt><dd>{plan.grupos.length}</dd></div>
      <div><dt>Líneas de origen por trimestre</dt><dd>{sources}</dd></div>
      <div><dt>Exclusiones</dt><dd>{plan.exclusiones.length}</dd></div>
    </dl>
    {estimate !== undefined && estimate !== amount && <p className="plan-difference">
      El monto de la vista previa era {displayAmount(estimate, plan.moneda)}.
      El monto confirmado corresponde a las aprobaciones registradas al corte.
    </p>}
    <p>Corte <time dateTime={plan.corte}>{plan.corte}</time></p>
    <small>Ejercicio fiscal {period.anio}, {civilInterval(period)}</small>
    <small>Cada insumo conserva su revisión. Los nombres de los clasificadores y del directorio son los actuales.</small>
    <small>{plan.criterios}</small>
    <PlanGroups key={plan.versionId} version={plan.versionId} groups={plan.grupos} currency={plan.moneda} />
    <References label="Referencias del plan" values={{ Periodo: plan.periodoId, Operación: plan.referenciaOperacion }} />
    <h3>Exclusiones al corte</h3>
    {!plan.exclusiones.length ? <p>Sin exclusiones.</p> : <ul>
      {plan.exclusiones.map(row => <li key={row.requerimiento}>
        <strong>{row.departamentoId ? department(row.departamentoId) : "Departamento no disponible"}</strong>
        <p>{exclusionReason(row.estado)}</p>
        <small>Solicitud {shortKey(row.requerimiento)}</small>
        <small>Revisión {row.revision}, {reviewStates[row.estado]}</small>
        <small>{row.lineas === 1 ? "1 línea" : row.lineas + " líneas"}</small>
        <References values={{ Requerimiento: row.requerimiento, Departamento: row.departamentoId }} />
      </li>)}
    </ul>}
    <h3>Duplicados técnicos</h3>
    {!plan.duplicados.length ? <p>Sin repeticiones.</p> : <>
      <p>Cada aporte repetido se sumó una sola vez.</p>
      <ul>{plan.duplicados.map(row => <li key={row.requerimientoId + "/" + row.lineaId + "/" + row.trimestre}>
        Solicitud {shortKey(row.requerimientoId)}, revisión {row.revision}, T{row.trimestre}
        <RequestRefs row={row} extra={{ Línea: row.lineaId }} />
        <small>Repeticiones adicionales {row.repeticiones}</small>
      </li>)}</ul>
    </>}
  </section>;
}
