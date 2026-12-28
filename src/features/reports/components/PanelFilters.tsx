import { SaveQuery, type FormDraft } from "../../../shared/ui/FormDraft";
import { filterFields } from "../model/filterCopy";
import { civilInterval } from "../../../shared/references";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { departmentTitles, instant, type Filters, type Options } from "../model/panel";
import type { ReactNode } from "react";

type Props = {
  copy: FormDraft;
  options: Options;
  filters: Filters;
  change: (next: Filters) => void;
  apply: () => void;
  busy: boolean;
  scoped: boolean;
  lastCut?: string;
  dimensions?: ReactNode;
};

export function PanelFilters({ copy, options, filters, change, apply, busy, scoped, lastCut, dimensions }: Props) {
  const label = departmentTitles(options);
  const invalid = !!filters.corte && instant(filters.corte) === undefined;
  return <form className="surface panel-filters" aria-label={dimensions ? "Filtros de compras" : "Filtros del panel"} onSubmit={e => {
    e.preventDefault();
    if (!invalid && !busy) apply();
  }}>
    <label>Periodo y moneda
      <WrappedSelect value={filters.periodoId} disabled={busy}
        onChange={e => change({ ...filters, periodoId: e.target.value })}>
        {options.periodos.map(p => <option key={p.periodoId} value={p.periodoId}>
          {p.anio} {p.moneda}, {civilInterval(p)}
        </option>)}
      </WrappedSelect>
    </label>
    <label>Departamento
      <WrappedSelect value={filters.departamentoId ?? ""} disabled={busy || scoped}
        onChange={e => change({ ...filters, departamentoId: e.target.value || null })}>
        {!scoped && <option value="">Toda la institución</option>}
        {options.departamentos.map(d => <option value={d.departamentoId} key={d.departamentoId}>
          {label(d.departamentoId)}
        </option>)}
      </WrappedSelect>
    </label>
    <label>Trimestre
      <WrappedSelect value={filters.trimestre ?? ""} disabled={busy}
        onChange={e => change({ ...filters, trimestre: e.target.value ? Number(e.target.value) : null })}>
        <option value="">Todos los trimestres</option>
        {[1, 2, 3, 4].map(n => <option value={n} key={n}>T{n}</option>)}
      </WrappedSelect>
    </label>
    {dimensions}
    <div className="panel-cut">
      <label htmlFor="panel-cut">Corte con zona horaria (opcional)</label>
      <input id="panel-cut" value={filters.corte} disabled={busy} aria-describedby="cut-help"
        aria-invalid={invalid} autoComplete="off" spellCheck={false} placeholder="2026-03-31T23:59:59Z"
        onChange={e => change({ ...filters, corte: e.target.value })} />
      <small hidden={!invalid} id="cut-help" className={invalid ? "error" : ""}>
        {invalid ? "Revisa la fecha, la hora y la zona." : "Déjalo vacío para consultar hasta ahora."}
      </small>
    </div>
    <div className="actions">
      {filters.corte && <button type="button" disabled={busy}
        onClick={() => change({ ...filters, corte: "" })}>Quitar corte</button>}
      {lastCut && filters.corte !== lastCut && <button type="button" disabled={busy}
        onClick={() => change({ ...filters, corte: lastCut })}>Fijar último corte consultado</button>}
      <SaveQuery draft={copy} fields={filterFields(filters, options)} disabled={busy}
        name={dimensions ? "filtros del reporte de compras" : "filtros del panel"} />
      <button className="primary" disabled={busy || invalid}>{dimensions ? "Consultar compras" : "Consultar panel"}</button>
    </div>
  </form>;
}
