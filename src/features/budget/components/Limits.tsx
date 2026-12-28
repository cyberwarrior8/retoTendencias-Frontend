import { LimitEditor } from "./LimitEditor";
import { Badge } from "../../../shared/ui";
import type { Balance, Filters } from "../api/budget";
import { caption, money, states } from "../model/budget";

export function Limits({ rows, filters, institution, refresh }: {
  refresh: () => void; rows: Balance[]; filters: Filters; institution: string }) {
  return <>
    <p role="status">Consulta de {rows.length} {rows.length === 1 ? "nivel" : "niveles"}. La reserva se registra una sola vez y debe caber en todos los límites.</p>
    {rows.map(row => {
      const [level, scope] = caption(row, filters, institution);
      return <article key={level} aria-label={level} className="budget-limit">
        <div>
          <h3>{level}</h3>
          <small>{scope}</small>
        </div>
        <Badge tone={row.condicion === "DISPONIBLE" ? "positive" : "blocked"}>{states[row.condicion]}</Badge>
        {row.monto === null || row.disponible === null
          ? <p className="budget-missing">Falta configurar este límite para el ejercicio {filters.year.anio}.</p>
          : <dl>
            <div><dt>Techo</dt><dd>{row.moneda} {money(row.monto)}</dd></div>
            <div><dt>Disponible</dt><dd><strong>{row.moneda} {money(row.disponible)}</strong></dd></div>
          </dl>}
        <LimitEditor row={row} year={filters.year} level={level} scope={scope} refresh={refresh} />
      </article>;
    })}
  </>;
}
