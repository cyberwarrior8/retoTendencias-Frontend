import { SaveQuery, useFormDraft } from "../../../shared/ui/FormDraft";
import { departmentLabels, shortKey } from "../../../shared/references";
import { RequestRefs } from "../../../shared/ui/References";
import { useEffect, useState, type ReactNode } from "react";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { reviewStates } from "../../requisitions";
import type { Preview } from "../api/consolidation";
import { displayAmount, exclusionReason, listed, summarize } from "../model/totals";
import { cents } from "../api/values";

type Props = { preview: Preview; year: number; frozen?: boolean; children?: ReactNode };

export function PlanPreview({ preview, year, frozen, children }: Props) {
  const copy = useFormDraft(["consulta", "vista-previa", preview.periodoId], preview.revisionPeriodo);
  const [department, selectDepartment] = useState(copy.saved?.departamento ?? "");
  const [state, selectState] = useState(copy.saved?.estado ?? "");
  const { requerimientos: rows, moneda } = preview;
  useEffect(() => {
    if (department && !rows.some(row => row.departamentoId === department)) selectDepartment("");
    if (state && !rows.some(row => row.estado === state)) selectState("");
  }, [rows, department, state]);
  const label = departmentLabels(rows);
  const total = summarize(rows);
  const visible = rows.filter(row => (!department || row.departamentoId === department) &&
    (!state || row.estado === state));
  const filtered = !!(department || state);
  const subtotal = filtered ? summarize(visible) : total;

  return <section className="surface plan-preview" aria-label="Vista previa">
    <h2>Vista previa del ejercicio {year}</h2>
    <p>{frozen ? "Periodo al preparar la operación" : "Periodo"} {preview.estadoPeriodo}, revisión {preview.revisionPeriodo}.</p>
    <dl className="plan-metrics">
      <div><dt>Monto elegible</dt><dd>{displayAmount(total.amount, moneda)}</dd></div>
      <div><dt>Elegibles</dt><dd>{total.approved} de {rows.length}</dd></div>
      <div><dt>Excluidos</dt><dd>{total.excluded}</dd></div>
      <div><dt>Líneas elegibles</dt><dd>{total.lines}</dd></div>
    </dl>
    <p>El corte incluirá todas las solicitudes aprobadas por Presupuesto en ese momento.</p>
    {children}
    <h3>Detalle por requerimiento</h3>
    {!rows.length ? <p>Este periodo no tiene requerimientos.</p> : <>
      <div className="plan-filters">
        <label>Departamento
          <WrappedSelect value={department} onChange={event => selectDepartment(event.target.value)}>
            <option value="">Todos</option>
            {listed(rows.map(row => row.departamentoId)).map(id =>
              <option key={id} value={id}>{label(id)}</option>)}
          </WrappedSelect>
        </label>
        <label>Estado del requerimiento
          <WrappedSelect value={state} onChange={event => selectState(event.target.value)}>
            <option value="">Todos</option>
            {listed(rows.map(row => row.estado)).map(key =>
              <option key={key} value={key}>{reviewStates[key]}</option>)}
          </WrappedSelect>
        </label>
        <button disabled={!filtered} onClick={() => { selectDepartment(""); selectState(""); }}>Limpiar filtros</button>
        <SaveQuery name="filtros de consolidación" draft={copy} fields={{ departamento: department, estado: state }} />
      </div>
      <p className="plan-subtotal" role="status">{filtered &&
        <>Subtotal elegible del filtro <strong>{displayAmount(subtotal.amount, moneda)}</strong>.
          Solicitudes visibles {visible.length} de {rows.length}. Los filtros no cambian el corte.</>}</p>
      {!visible.length ? <p>No hay solicitudes que coincidan con los filtros.</p> :
        <ul className="plan-rows">{visible.map(row => <li key={row.requerimientoId}>
          <div><strong>{label(row.departamentoId)}</strong>
            <small>Solicitud {shortKey(row.requerimientoId)}</small>
            <RequestRefs row={row} />
          </div>
          <div><span className={row.elegible ? "plan-eligible" : "plan-excluded"}>
            {reviewStates[row.estado]}</span>
            <small>Revisión {row.revision}, {row.numeroLineas === 1 ? "1 línea" : row.numeroLineas + " líneas"}</small>
          </div>
          <div>{row.elegible ? <strong>{displayAmount(cents(row.montoAnual!), moneda)}</strong> :
            <><strong>Excluido</strong><small>{exclusionReason(row.estado)}</small></>}</div>
        </li>)}</ul>}
    </>}
  </section>;
}
