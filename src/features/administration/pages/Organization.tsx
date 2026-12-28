import { References } from "../../../shared/ui/References";
import { SymbolIcon } from "../../../shared/ui/Symbol";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePortal } from "../../../shared/auth/context";
import { Badge, Dialog } from "../../../shared/ui";
import { organization, type OrgNode } from "../api/organization";
import { Hierarchy } from "../components/Hierarchy";
import { NodeForm, type Editor } from "../components/NodeForm";
import { conflict, directory, labels, type Directory, type Issue } from "../model/organization";
import "./organization.css";

export function Organization() {
  const { api } = usePortal();
  const [lifetime] = useState(() => new AbortController());
  const service = useMemo(() => organization(api, lifetime.signal), [api, lifetime]);
  const [tree, setTree] = useState<Directory>();
  const [request, reload] = useState(0);
  const [selection, setSelection] = useState("");
  const [history, setHistory] = useState(false);
  const [editor, edit] = useState<Editor>();
  const [notice, setNotice] = useState("");
  const [issue, setIssue] = useState<Issue>();
  const [closing, confirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const layout = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLHeadingElement>(null);
  const [focus, moveFocus] = useState(false);
  const selected = tree?.byId.get(selection);

  useEffect(() => () => lifetime.abort(), [lifetime]);
  useEffect(() => {
    let current = true;
    service.load().then(([nodes, users]) => {
      if (!current) return;
      const next = directory(nodes, users);
      setTree(next);
      setSelection(id => next.byId.has(id) ? id : next.children.get(null)?.find(item => item.activa)?.nodoId ?? "");
    }).catch(() => {
      if (current) setIssue({ message: "No se pudo cargar la estructura completa. Revisa tu conexión." });
    });
    return () => { current = false; };
  }, [service, request]);
  useEffect(() => {
    if (selected && !selected.activa) setHistory(true);
  }, [selected]);
  useLayoutEffect(() => {
    if (focus && tree && !editor) {
      detail.current?.focus();
      moveFocus(false);
    }
  }, [tree, focus, editor]);

  function reset() {
    setIssue(undefined);
    setNotice("");
  }
  function select(node: OrgNode) {
    reset();
    if (selected === node) {
      detail.current?.focus();
      return;
    }
    setSelection(node.nodoId);
    moveFocus(true);
  }
  function refresh(saved?: OrgNode) {
    reset();
    if (saved) {
      setSelection(saved.nodoId);
      setNotice(saved.nombre + (saved.activa ? ". Cambios guardados." : ". Nivel inactivado."));
    }
    edit(undefined);
    moveFocus(true);
    setTree(undefined);
    reload(n => n + 1);
  }
  function start(node: OrgNode | null) {
    reset();
    edit({ node, parent: selected?.activa && ["direccion", "departamento", "unidad"].includes(selected.tipo)
      ? selected : null });
  }
  async function close() {
    if (!selected || busy) return;
    setBusy(true);
    try {
      refresh(await service.close(selected));
    } catch (error) {
      setIssue(conflict(error));
    } finally {
      setBusy(false);
      confirm(false);
    }
  }

  return <div className="organization" ref={layout}>
    <div className="toolbar">
      <span>{tree && (tree.active.length === 1 ? "1 nivel vigente" : tree.active.length + " niveles vigentes")}</span>
      {tree && !editor && <div>
        <button onClick={() => refresh()}>Actualizar</button>
        <button className="primary" onClick={() => start(null)}><SymbolIcon name="plus" />Nuevo nivel</button>
      </div>}
    </div>
    {notice && <p role="status">{notice}</p>}
    {!tree && issue && <div role="alert">
      <p className="error">{issue.message}</p>
      <button onClick={() => refresh()}>Reintentar</button>
    </div>}
    {!tree && !issue && <p role="status">Consultando la estructura…</p>}
    {tree && <div className="org-columns">
      <Hierarchy tree={tree} selected={selected} select={select} disabled={!!editor} history={history}
        toggle={() => {
          setHistory(!history);
          if (history && !selected?.activa) {
            reset();
            setSelection(tree.children.get(null)?.find(item => item.activa)?.nodoId ?? "");
          }
        }} />
      <section className="surface org-detail">
        {editor ? <NodeForm {...editor} tree={tree}
          cancel={discard => {
            if (discard) refresh();
            else { edit(undefined); moveFocus(true); }
          }}
          save={async data => refresh(await service.save(editor.node, data))} />
        : selected ? <>
          <div className="toolbar">
            <small>{labels[selected.tipo]} {selected.codigo}</small>
            <Badge tone={selected.activa ? "positive" : "blocked"}>{selected.activa ? "Vigente" : "Inactivo"}</Badge>
          </div>
          <h2 tabIndex={-1} ref={detail}>{selected.nombre}</h2>
          {selected.padreId && <p>{tree.path(selected).map(item => item.nombre).join(" › ")}</p>}
          <dl className="scope">
            <dt>Revisión</dt><dd>{selected.revision}</dd>
            <dt>Responsable</dt><dd>{selected.responsableNombre ?? "Sin responsable"}</dd>
          </dl>
          <References key={selected.nodoId} values={{ Nivel: selected.nodoId, Responsable: selected.responsableId }} />
          {issue && <p className="error" role="alert">{issue.message}</p>}
          {selected.activa ? <div className="actions">
            <button className="danger" onClick={() => { reset(); confirm(true); }}>Inactivar</button>
            <button onClick={() => start(selected)}><SymbolIcon name="edit" />Editar</button>
          </div> : <p>Versión histórica de solo lectura.</p>}
          <Related tree={tree} selected={selected} select={select} />
          <button className="link" onClick={() =>
            layout.current?.querySelector<HTMLButtonElement>('[aria-current="location"]')?.focus()}>
            Volver al organigrama
          </button>
        </> : <>
          <h2 tabIndex={-1} ref={detail}>Sin selección</h2>
          <p>Selecciona un nivel del organigrama o crea una dirección.</p>
        </>}
      </section>
    </div>}
    {closing && selected && <Dialog title="¿Inactivar este nivel?" close={() => { if (!busy) confirm(false); }}>
      <p>{selected.codigo} - {selected.nombre}</p>
      <References values={{ Nivel: selected.nodoId }} />
      <p>El cierre es definitivo. El registro permanecerá disponible en el historial.</p>
      <div className="actions">
        <button disabled={busy} onClick={() => confirm(false)}>Cancelar</button>
        <button disabled={busy} className="danger" onClick={close}>Confirmar cierre</button>
      </div>
    </Dialog>}
  </div>;
}

function Related({ tree, selected, select }: {
  tree: Directory; selected: OrgNode; select: (node: OrgNode) => void;
}) {
  const children = tree.children.get(selected.nodoId) ?? [];
  const sameCode = tree.nodes.filter(n => n !== selected && n.tipo === selected.tipo && n.codigo === selected.codigo);
  function links(title: string, nodes: OrgNode[]) {
    return nodes.length > 0 && <div className="org-links">
      <h3>{title}</h3>
      {nodes.map(node => <button key={node.nodoId} className="link" onClick={() => select(node)}>
        {node.codigo} - {tree.title(node)} <small>{node.activa ? "Vigente" : "Inactivo"}</small>
      </button>)}
    </div>;
  }
  return <>
    {links("Niveles vinculados", children.filter(n => n.activa))}
    {links("Vínculos históricos", children.filter(n => !n.activa))}
    {links("Otros registros con el mismo código", sameCode)}
  </>;
}
