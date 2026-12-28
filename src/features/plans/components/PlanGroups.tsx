import { useState } from "react";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import type { Snapshot } from "../api/consolidation";
import { cents } from "../api/values";
import { displayAmount, listed } from "../model/totals";

const fields = ["trimestre", "departamentoId", "codigoUnspsc", "rubro"] as const;
const labels = ["Trimestre", "Departamento", "UNSPSC", "Rubro"];
const empty = { trimestre: "", departamentoId: "", codigoUnspsc: "", rubro: "" };

export function PlanGroups({ groups, currency }: { groups: Snapshot["grupos"]; currency: string }) {
  const [filters, set] = useState(empty);
  const filtered = fields.some(field => filters[field]);
  const visible = groups.filter(group => fields.every(field => !filters[field] ||
    String(group[field]) === filters[field]));
  const total = visible.reduce((sum, row) => sum + cents(row.importe), 0n);

  return <>
    <h3>Grupos y procedencia</h3>
    <div className="plan-filters">
      {fields.map((field, index) => <label key={field}>{labels[index]}
        <WrappedSelect value={filters[field]} onChange={e => set({ ...filters, [field]: e.target.value })}>
          <option value="">Todos</option>
          {listed(groups.map(group => String(group[field]))).map(value =>
            <option key={value} value={value}>{field === "trimestre" ? "T" : ""}{value}</option>)}
        </WrappedSelect>
      </label>)}
      <button disabled={!filtered} onClick={() => set(empty)}>Limpiar filtros de grupos</button>
    </div>
    <p className="plan-subtotal" role="status">{filtered &&
      <>Subtotal de los grupos visibles <strong>{displayAmount(total, currency)}</strong>.
        Se muestran {visible.length} de {groups.length} grupos.</>}</p>
    {!visible.length && <p>No hay grupos que coincidan con los filtros.</p>}
    {visible.map(group => <details key={group.grupoId}>
      <summary>
        <strong>{displayAmount(cents(group.importe), currency)}</strong>{" "}
        T{group.trimestre} {group.rubro}
        <small>Departamento {group.departamentoId}, unidad {group.codigoUnidad}, auxiliar {group.codigoAuxiliar},
          UNSPSC {group.codigoUnspsc}</small>
        <small>{group.origenes.length === 1 ? "1 aporte" : group.origenes.length + " aportes"}</small>
      </summary>
      <ol>{group.origenes.map(row => <li key={row.requerimientoId + "/" + row.lineaId}>
        <b>{row.codigoInsumo}, revisión de insumo {row.revisionInsumo}</b>
        <p>{row.cantidad} {group.codigoUnidad} × {row.precioUnitario}</p>
        <p>Importe {displayAmount(cents(row.importe), currency)}</p>
        <small>Requerimiento {row.requerimientoId}, revisión {row.revision}</small>
        <small>Línea {row.lineaId}, T{row.trimestre}</small>
        <small>{row.proyectoId ? "Proyecto " + row.proyectoId : "Sin proyecto"}</small>
        <small>{row.fuenteId ? "Fuente " + row.fuenteId : "Sin fuente"}</small>
      </li>)}</ol>
    </details>)}
  </>;
}
