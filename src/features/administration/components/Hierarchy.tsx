import { useEffect, useState } from "react";
import type { OrgNode } from "../api/organization";
import { labels, type Directory } from "../model/organization";

type Props = {
  tree: Directory;
  selected?: OrgNode;
  select: (node: OrgNode) => void;
  history: boolean;
  toggle: () => void;
  disabled: boolean;
};

export function Hierarchy({ tree, selected, select, history, toggle, disabled }: Props) {
  const [query, search] = useState("");
  const [results, show] = useState<OrgNode[]>();
  const missing = results?.length === 0;
  useEffect(() => { show(undefined); }, [selected, tree]);

  function branch(id: string | null) {
    const group = tree.children.get(id)?.filter(node => history || node.activa);
    return group?.length ? <ul>{group.map(node => (
      <li key={node.nodoId}>
        <button aria-current={node === selected ? "location" : undefined}
          onClick={() => select(node)}>
          <small>{labels[node.tipo]} {node.codigo}</small>
          <strong>{node.nombre}</strong>
          {!node.activa && <small>Inactivo</small>}
        </button>
        {branch(node.nodoId)}
      </li>
    ))}</ul> : null;
  }

  return <fieldset disabled={disabled} className="hierarchy surface">
    <h2>Organigrama</h2>
    <form onSubmit={event => {
      event.preventDefault();
      const term = query.trim().toLocaleLowerCase("es");
      const byId = tree.byId.get(term);
      const matches = byId ? [byId] : !term ? [] : tree.nodes.filter(node =>
        [node.codigo, node.nombre].some(value => value.toLocaleLowerCase("es").includes(term)));
      if (matches.length === 1) {
        show(undefined);
        select(matches[0]);
      } else show(matches);
    }}>
      <label htmlFor="record">Buscar nivel</label>
      <small id="record-help">Por código, nombre o ID, incluido el historial.</small>
      <div>
        <input id="record" aria-describedby="record-help" value={query} required aria-invalid={missing}
          onChange={event => { search(event.target.value); show(undefined); }} />
        <button>Buscar</button>
      </div>
      {missing && <small role="alert" className="error">No se encontró el nivel en esta estructura.</small>}
    </form>
    {results && results.length > 1 && <>
      <p role="status">Hay varias coincidencias. Selecciona el nivel.</p>
      <ul>{results.map(node => <li key={node.nodoId}>
        <button onClick={() => { show(undefined); select(node); }}>
          <strong>{node.codigo} - {node.nombre}</strong>
          <small>{node.activa ? "Vigente" : "Inactivo"}, ID {node.nodoId}</small>
        </button>
      </li>)}</ul>
    </>}
    <label><input type="checkbox" checked={history} onChange={toggle} />Mostrar inactivos</label>
    {branch(null) ?? <p>Sin niveles {history ? "registrados" : "vigentes"}.</p>}
  </fieldset>;
}
