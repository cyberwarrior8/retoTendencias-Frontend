import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useUnsavedChanges } from "../../../shared/auth/context";
import { kinds, type Data, type Kind, type OrgNode } from "../api/organization";
import { conflict, draft, labels, parentType, validate, type Directory, type Issue } from "../model/organization";

export type Editor = { node: OrgNode | null; parent: OrgNode | null };
type Props = Editor & {
  tree: Directory;
  cancel: (reload: boolean) => void;
  save: (data: Data) => Promise<void>;
};

export function NodeForm({ tree, node, parent, cancel, save }: Props) {
  const [initialData] = useState(() => draft(node, parent));
  const [data, setData] = useState(initialData);
  const [issue, setIssue] = useState<Issue>();
  const [busy, setBusy] = useState(false);
  const confirmExit = useUnsavedChanges(busy || data.tipo !== initialData.tipo || data.codigo !== initialData.codigo ||
    data.nombre !== initialData.nombre || data.padreId !== initialData.padreId ||
    data.responsableId !== initialData.responsableId);
  const form = useRef<HTMLFormElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const parents = tree.parents(data.tipo);
  const managers = tree.managers(data, node);
  const unavailable = data.responsableId !== null &&
    !managers.some(user => user.usuarioId === data.responsableId);
  const chosen = data.padreId && tree.byId.get(data.padreId);

  useEffect(() => { title.current?.focus(); }, []);
  useEffect(() => {
    if (!issue) return;
    const target = issue.field ? form.current?.elements.namedItem(issue.field) : form.current?.querySelector("[role=alert]");
    if (target instanceof HTMLElement) target.focus();
  }, [issue]);

  function change(patch: Partial<Data>) {
    if (issue?.field && issue.field in patch) setIssue(undefined);
    setData({ ...data, ...patch });
  }
  function field(name: keyof Data) {
    return { name, "aria-invalid": issue?.field === name, "aria-describedby": issue?.field === name ? "node-error" : undefined };
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || issue?.reload) return;
    const input = { ...data, nombre: data.nombre.trim(), codigo: data.codigo.trim().toUpperCase() };
    const invalid = validate(input, tree, node);
    if (invalid) return setIssue(invalid);
    setBusy(true);
    setIssue(undefined);
    try {
      await save(input);
    } catch (error) {
      setBusy(false);
      setIssue(conflict(error));
    }
  }

  return <form ref={form} className="node-form" noValidate onSubmit={submit}>
    <h2 tabIndex={-1} ref={title}>{node ? "Editar " + node.codigo : "Nuevo nivel"}</h2>
    {node && <small>Ubicación actual · {tree.path(node).map(item => item.nombre).join(" › ")}</small>}
    {issue && <p id="node-error" className="error" role="alert" tabIndex={-1}>{issue.message}</p>}
    <fieldset disabled={busy}>
      <label>Tipo
        <WrappedSelect value={data.tipo} disabled={!!node} onChange={event => {
          const tipo = event.target.value as Kind;
          change({ tipo, padreId: parentType[tipo] === parentType[data.tipo] ? data.padreId : null });
        }}>
          {kinds.map(kind => <option key={kind} value={kind}>{labels[kind]}</option>)}
        </WrappedSelect>
      </label>
      <label>Código
        <input {...field("codigo")} required readOnly={!!node} value={data.codigo}
          onChange={event => change({ codigo: event.target.value })} />
      </label>
      <label>Nombre
        <input {...field("nombre")} required value={data.nombre}
          onChange={event => change({ nombre: event.target.value })} />
      </label>
      {data.tipo !== "direccion" && <div>
        <label>Nivel superior
          <WrappedSelect required {...field("padreId")} value={data.padreId ?? ""}
            onChange={event => change({ padreId: event.target.value || null })}>
            <option value="">Selecciona una opción</option>
            {parents.map(item => <option key={item.nodoId} value={item.nodoId}>
              {item.codigo} · {item.nombre}
            </option>)}
          </WrappedSelect>
        </label>
        <small>{chosen ? tree.path(chosen).map(item => item.nombre).join(" › ")
          : !parents.length && "Crea primero el nivel superior correspondiente."}</small>
      </div>}
      <div>
        <label>Responsable
          <WrappedSelect {...field("responsableId")} value={data.responsableId ?? ""}
            onChange={event => change({ responsableId: event.target.value || null })}>
            {unavailable && <option disabled value={data.responsableId!}>Asignación no disponible</option>}
            <option value="">Sin responsable</option>
            {managers.map(user => <option key={user.usuarioId} value={user.usuarioId}>
              {user.nombre} · {tree.byId.get(user.departamentoId)?.codigo} · ID {user.usuarioId}
            </option>)}
          </WrappedSelect>
        </label>
        {unavailable ? <small className="error">
          Reemplaza o retira la asignación de {node?.responsableId === data.responsableId
            ? node.responsableNombre : "ID " + data.responsableId} antes de guardar.
        </small>
          : !managers.length && <small>No hay responsables disponibles en este ámbito.</small>}
      </div>
      {node && (node.padreId !== data.padreId || node.nombre !== data.nombre.trim()) &&
        <small>Cambiar el nombre o el nivel superior crea una nueva versión. La anterior seguirá disponible en el historial.</small>}
      <div className="actions">
        <button type="button" onClick={() => { if (confirmExit()) cancel(false); }}>Cancelar</button>
        {issue && <button className="danger" type="button" onClick={() => cancel(true)}>Descartar y actualizar</button>}
        <button className="primary" disabled={issue?.reload}>{busy ? "Guardando…" : "Guardar cambios"}</button>
      </div>
    </fieldset>
  </form>;
}
