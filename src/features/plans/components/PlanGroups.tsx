import { catalogLabel, categoryLabel, categoryLabels } from "../../../shared/catalogLabels";
import { CategoryHelp } from "../../../shared/ui/PurchaseCategory";
import { SaveQuery, useFormDraft } from "../../../shared/ui/FormDraft";
import { displayQuantity } from "../../../shared/decimal";
import { departmentLabels, shortKey, titleOf } from "../../../shared/references";
import { RequestRefs } from "../../../shared/ui/References";
import { useState } from "react";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import type { Snapshot } from "../api/consolidation";
import { cents } from "../api/values";
import { displayAmount, listed, totalQuantity } from "../model/totals";

const fields = ["trimestre", "departamentoId", "codigoUnspsc", "rubro"] as const;
const labels = ["Trimestre", "Departamento", categoryLabel, "Rubro"];
const empty = { trimestre: "", departamentoId: "", codigoUnspsc: "", rubro: "" };

export function PlanGroups({ groups, currency, version }: { groups: Snapshot["grupos"]; currency: string; version: string }) {
  const copy = useFormDraft(["consulta", "grupos", version]);
  const [filters, set] = useState(() => {
    const selection = { ...empty };
    for (const field of fields) {
      const value = copy.saved?.[field];
      if (value && groups.some(group => String(group[field]) === value)) selection[field] = value;
    }
    return selection;
  });
  const department = departmentLabels(groups);
  const category = categoryLabels(groups);
  const filtered = fields.some(field => filters[field]);
  const visible = groups.filter(group => fields.every(field => !filters[field] ||
    String(group[field]) === filters[field]));
  const total = visible.reduce((sum, row) => sum + cents(row.importe), 0n);

  return <>
    <h3>Grupos y procedencia</h3>
    <CategoryHelp />
    <div className="plan-filters">
      {fields.map((field, index) => <label key={field}>{labels[index]}
        <WrappedSelect value={filters[field]} onChange={e => set({ ...filters, [field]: e.target.value })}>
          <option value="">Todos</option>
          {listed(groups.map(group => String(group[field]))).map(value =>
            <option key={value} value={value}>{field === "departamentoId" ? department(value)
              : field === "codigoUnspsc" ? category(value) : field === "trimestre" ? "T" + value : value}</option>)}
        </WrappedSelect>
      </label>)}
      <button disabled={!filtered} onClick={() => set(empty)}>Limpiar filtros de grupos</button>
      <SaveQuery name="filtros de grupos" draft={copy} fields={filters} />
    </div>
    <p className="plan-subtotal" role="status">{filtered &&
      <>Subtotal de los grupos visibles <strong>{displayAmount(total, currency)}</strong>.
        Grupos visibles {visible.length} de {groups.length}.</>}</p>
    {!visible.length && <p>No hay grupos que coincidan con los filtros.</p>}
    {visible.map(group => <details className="plan-group" key={group.grupoId}>
      <summary>
        <b>{department(group.departamentoId)} en T{group.trimestre}</b>
        <span className="plan-quantity">Cantidad {totalQuantity(group.origenes)}</span>
        <strong>{displayAmount(cents(group.importe), currency)}</strong>
        <small>{group.origenes.length === 1
          ? catalogLabel(group.origenes[0].nombreInsumo, group.origenes[0].codigoInsumo)
          : group.origenes.length + " líneas de origen"}</small>
        <small>{categoryLabel} {category(group.codigoUnspsc)}</small>
        <small>Unidad {catalogLabel(group.nombreUnidad, group.codigoUnidad)}, auxiliar {catalogLabel(group.nombreAuxiliar, group.codigoAuxiliar)}</small>
        <small>Rubro {group.rubro}</small>
      </summary>
      <ol>{group.origenes.map(row => <li key={row.requerimientoId + "/" + row.lineaId}>
        <b>{catalogLabel(row.nombreInsumo, row.codigoInsumo)}, revisión de insumo {row.revisionInsumo}</b>
        <p>{displayQuantity(row.cantidad)} × {row.precioUnitario} {currency}</p>
        <p>Importe {displayAmount(cents(row.importe), currency)}</p>
        <small>Solicitud {shortKey(row.requerimientoId)}, revisión {row.revision}, T{row.trimestre}</small>
        <small>{row.proyectoId ? titleOf(row.proyecto, "Proyecto " + row.proyectoId) : "Sin proyecto"}</small>
        <small>{row.fuenteId ? titleOf(row.fuente, "Fuente " + row.fuenteId) : "Sin fuente"}</small>
        <RequestRefs row={row} extra={{ Línea: row.lineaId, Grupo: group.grupoId, Departamento: group.departamentoId,
          Proyecto: row.proyectoId, Fuente: row.fuenteId }} />
      </li>)}</ol>
    </details>)}
  </>;
}
