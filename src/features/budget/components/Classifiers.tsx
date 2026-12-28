import { SaveQuery, useFormDraft } from "../../../shared/ui/FormDraft";
import { usePortal } from "../../../shared/auth/context";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { useState } from "react";
import { dimensions, type Catalog, type Year } from "../api/budget";
import { hierarchy, labels, name } from "../model/budget";

export function Classifiers({ catalog, year }: { catalog: Catalog; year: Year }) {
  const { session } = usePortal();
  const canManage = session.departamentoId === null && session.permisos.includes("techos.administrar");
  const copy = useFormDraft(["consulta", "clasificadores", year.ejercicioId]);
  const [kind, select] = useState<string>(() =>
    [...dimensions, "auxiliar"].find(k => k === copy.saved?.tipo) ?? "partida");
  const [search, change] = useState(copy.saved?.texto ?? "");
  const parent = kind === "actividad" ? "subprograma" : kind === "subprograma" ? "programa" : null;
  const parents = new Map(catalog.items.filter(item => item.tipo === parent).map(item => [item.id, hierarchy(catalog.items, item)]));
  const rows = kind === "auxiliar"
    ? catalog.auxiliaries.map(item => ({ ...item, id: item.codigo, padreId: null }))
    : catalog.items.filter(item => item.tipo === kind);
  const text = search.trim().toLocaleLowerCase("es");
  const filtered = rows.filter(row => name(row).toLocaleLowerCase("es").includes(text));
  return <details className="surface budget-catalog">
    <summary>Clasificadores del ejercicio {year.anio}</summary>
    <div className="budget-filters">
      <label>Tipo de clasificador
        <WrappedSelect value={kind} onChange={event => { select(event.target.value); change(""); }}>
          {[...dimensions, "auxiliar" as const].map(value =>
            <option key={value} value={value}>{labels[value]}</option>)}
        </WrappedSelect>
      </label>
      <div className="query-field">
        <input type="search" aria-label="Buscar por código o nombre" placeholder="Código o nombre"
          value={search} onChange={event => change(event.target.value)} />
        <SaveQuery name="búsqueda de clasificadores" draft={copy} fields={{ texto: search, tipo: kind }} />
      </div>
    </div>
    {!rows.length ? <p role="status">
      {kind === "auxiliar"
        ? "No hay auxiliares disponibles. La administración institucional los registra en Catálogo."
        : canManage
          ? "No hay registros de este tipo. Abre «Gestionar clasificadores» para crear el primero."
          : "No hay registros de este tipo. Solicita el alta a la administración institucional o a Presupuesto con permiso de gestión."}
    </p> : !filtered.length ? <p role="status">No hay clasificadores que coincidan con la búsqueda. Prueba otro código o nombre.</p> :
      <ul>{filtered.map(row => <li key={row.id}>
        <strong>{row.codigo}</strong> - {row.nombre}
        {row.padreId && <small>{parents.get(row.padreId)}</small>}
      </li>)}</ul>}
  </details>;
}
