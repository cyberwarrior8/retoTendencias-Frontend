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
  const [missing, setMissing] = useState(false);
  useEffect(() => { setMissing(false); }, [selected]);

  function branch(id: string | null) {
    const group = tree.children.get(id)?.filter(node => history || node.activa);
    return group?.length ? <ul>{group.map(node => (
      <li key={node.nodoId}>
        <button aria-current={node === selected ? "location" : undefined}
          onClick={() => select(node)}>
          <small>{labels[node.tipo]} · {node.codigo}</small>
          <strong>{node.nombre}</strong>
          {!node.activa && <small>Inactivo · ID {node.nodoId}</small>}
        </button>
        {branch(node.nodoId)}
      </li>
    ))}</ul> : null;
  }

  return <fieldset disabled={disabled} className="hierarchy surface">
    <h2>Organigrama</h2>
    <form onSubmit={event => {
      event.preventDefault();
      const node = tree.byId.get(query.trim());
      if (!node) return setMissing(true);
      setMissing(false);
      select(node);
    }}>
      <label htmlFor="record">Buscar por ID, incluido el historial</label>
      <div>
        <input id="record" value={query} inputMode="numeric" required aria-invalid={missing}
          onChange={event => { search(event.target.value); setMissing(false); }} />
        <button>Buscar</button>
      </div>
      {missing && <small role="alert" className="error">No se encontró el ID en esta estructura.</small>}
    </form>
    <label><input type="checkbox" checked={history} onChange={toggle} />Mostrar inactivos</label>
    {branch(null) ?? <p>Sin niveles {history ? "registrados" : "vigentes"}.</p>}
  </fieldset>;
}
