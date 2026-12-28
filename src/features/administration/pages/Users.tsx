import { useFormDraft } from "../../../shared/ui/FormDraft";
import { departmentName } from "../../../shared/references";
import { References } from "../../../shared/ui/References";
import { SymbolIcon } from "../../../shared/ui/Symbol";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePortal } from "../../../shared/auth/context";
import { Badge, Dialog, type StatusTone } from "../../../shared/ui";
import { usersService, type Account, type Grant, type Profile, type Snapshot } from "../api/users";
import { UserEditor, type Editor } from "../components/UserEditor";
import { type Confirmation, type Preview } from "../api/temporary";
import { TemporaryPassword } from "../components/TemporaryPassword";
import { accountState, actionLabels, canDelegate, canManage, consequences, controls, display, grantLabel, outcome, problem,
  type Decision, type Problem } from "../model/users";
import "./users.css";

const accountTone: Record<Account["estado"], StatusTone> = {
  activo: "positive", invitado: "pending", bloqueado: "blocked", desactivado: "blocked",
};

const destructive = (action: Decision) => ["desactivar", "bloquear", "revocar", "retirarInicial"].includes(action);

function Permissions({ values }: { values: string[] }) {
  if (!values.length) return <>Sin permisos asignados</>;
  return <ul className="permission-list" role="list">
    {values.map(value => <li key={value}>{display(value)}</li>)}
  </ul>;
}

export function Users({ refreshAccess }: { refreshAccess: () => void }) {
  const { api, session } = usePortal();
  const [lifetime] = useState(() => new AbortController());
  const service = useMemo(() => usersService(api, session, lifetime.signal), [api, session, lifetime]);
  const [request, reload] = useState<{ changed?: Account; created?: boolean }>({});
  const [completed, note] = useState(false);
  const [preview, show] = useState<{ value: Preview; user: Account | null; correo: string }>();
  const [data, setData] = useState<Snapshot>();
  const [selection, select] = useState("");
  const [editor, edit] = useState<Editor>();
  const copy = useFormDraft(["usuario", editor?.kind, editor?.user?.id], editor?.user?.revision);
  const [decision, confirm] = useState<Decision>();
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<Problem>();
  const [moveFocus, focus] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const user = data?.users.find(item => item.id === selection);
  const capabilities = user && controls(session, user);

  useEffect(() => () => lifetime.abort(), [lifetime]);
  useEffect(() => {
    let active = true;
    service.load(request.changed).then(next => {
      if (!active) return;
      if (!next) refreshAccess();
      else setData(next);
    }).catch(() => {
      if (active) setIssue({ message: request.changed
        ? "La API recibió el cambio, pero no se pudo actualizar la cuenta. Consulta el estado antes de repetir la acción."
        : "No se pudieron consultar las cuentas y los permisos. Revisa la conexión." });
    });
    return () => { active = false; };
  }, [request, service, refreshAccess]);
  useEffect(() => {
    if (moveFocus && data && !editor) {
      title.current?.focus();
      focus(false);
    }
  }, [data, editor, moveFocus]);

  function view(id: string) {
    note(false);
    setIssue(undefined);
    select(id);
    focus(true);
  }
  function refresh(changed?: Account, id = selection, created = false) {
    show(undefined);
    edit(undefined);
    view(changed?.id ?? id);
    setData(undefined);
    note(!!changed);
    reload({ changed, created });
  }
  async function apply(send: () => Promise<Account>, created = false) {
    if (busy) return;
    note(false);
    setBusy(true);
    setIssue(undefined);
    try {
      const result = await send();
      if (editor) copy.forget();
      refresh(result, selection, created);
    } catch (error) {
      setIssue(problem(error));
    } finally {
      setBusy(false);
      confirm(undefined);
    }
  }
  async function prepare(person: Profile | Account) {
    if (busy || preview) return;
    note(false);
    setBusy(true);
    setIssue(undefined);
    try {
      const user = "id" in person ? person : null;
      const value = await (user ? service.prepareReset(user) : service.prepare(person));
      show({ value, user, correo: person.correo });
    } catch (error) {
      setIssue(problem(error));
    } finally {
      setBusy(false);
      confirm(undefined);
    }
  }
  function submit(proof: Confirmation) {
    if (!preview || busy) return;
    const { user } = preview;
    show(undefined);
    void apply(() => service.confirm(user, proof), !user);
  }

  function save(input: Profile | Grant) {
    if (!editor) return;
    if ("rol" in input && editor.kind === "grant") void apply(() => service.assign(editor.user, input));
    if ("nombre" in input && editor.kind === "profile") {
      const account = editor.user;
      if (account) void apply(() => service.profile(account, input));
      else void prepare(input);
    }
  }
  function execute(user: Account, action: Decision) {
    if (action === "temporal") return void prepare(user);
    void apply(() => action === "revocar" || action === "retirarInicial"
      ? service.assign(user, { rol: "sin_rol", permisos: [] })
      : service.action(user, action));
  }

  if (!data) return issue
    ? <section className="surface"><p className="error" role="alert">{issue.message}</p>
        <button onClick={() => refresh()}>Reintentar consulta</button></section>
    : <p role="status">Consultando cuentas y permisos…</p>;
  const credential = preview && <section className="surface" data-unsaved="true">
    <h2>{preview.user ? "Restablecer contraseña temporal" : "Crear usuario"}</h2>
    <p>{preview.correo}</p>
    <TemporaryPassword preview={preview.value} label={preview.user ? "Confirmar restablecimiento" : "Confirmar creación"}
      submit={submit} cancel={expired => {
        show(undefined);
        if (expired) setIssue({ message: "La vista previa caducó. Genera otra contraseña." });
        if (preview.user) focus(true);
        else requestAnimationFrame(() => document.querySelector<HTMLElement>(".user-editor h2")?.focus());
      }} />
  </section>;
  if (editor) return <>
    <div hidden={!!preview}><UserEditor copy={copy} allowInitial={canManage(session) && canDelegate(session)}
    data={data} edit={editor} issue={issue} busy={busy} save={save} clearIssue={() => setIssue(undefined)}
    cancel={discard => {
      if (discard || issue?.reload) refresh();
      else { edit(undefined); view(selection); }
    }} /></div>
    {credential}
  </>;
  if (credential) return credential;

  function department(account: Account) {
    if (account.departamento) return departmentName(account);
    return data?.departments.find(row => row.id === account.departamentoId)?.label ??
      departmentName(account);
  }
  const changed = request.changed;
  return <section className="surface users">
    <div className="toolbar">
      <h2 ref={title} tabIndex={-1}>{user?.nombre ?? "Cuentas"}</h2>
      <div className="actions">
        {user && <button onClick={() => issue?.reload ? refresh(undefined, "") : view("")}>Volver a usuarios</button>}
        <button onClick={() => refresh()}>Actualizar</button>
        {!user && canManage(session) && <button className="primary" disabled={!data.departments.length}
          onClick={() => edit({ kind: "profile", user: null })}><SymbolIcon name="plus" />Crear usuario</button>}
      </div>
    </div>
    {user && capabilities ? <>
      <p>{user.correo}</p>
      {completed && !issue && !busy && !preview && !decision && changed?.id === user.id && <p role="status">{changed.revision !== user.revision
        ? "La cuenta volvió a cambiar. Se muestra la revisión más reciente."
        : changed.pendiente ? "Cambio registrado. Hay una acción pendiente del proveedor."
        : changed.resultado === "CAMBIO_REQUERIDO" ? (request.created
          ? "Usuario creado. Pendiente de cambio de contraseña." : "Contraseña temporal restablecida.")
        : outcome(user) + "."}</p>}
      <dl className="scope">
        <dt>Estado</dt><dd><Badge tone={accountTone[user.estado]}>{accountState(user)}</Badge></dd>
        <dt>Departamento</dt><dd>{department(user)}</dd>
        {user.accesoInicial ? <>
          <dt>Rol al activar</dt><dd>{display(user.accesoInicial.rol)}</dd>
          <dt>Permisos al activar</dt><dd><Permissions values={user.accesoInicial.permisos} /></dd>
        </> : <>
          <dt>Rol</dt><dd>{display(user.rol)}</dd>
          <dt>Permisos</dt><dd><Permissions values={user.permisos} /></dd>
        </>}
        <dt>Revisión</dt><dd>{user.revision}</dd>
        <dt>Último resultado</dt><dd>{outcome(user)}</dd>
      </dl>
      <References values={{ Usuario: user.id, Departamento: user.departamentoId }} />
      {user.pendiente && <p className="pending">{actionLabels[user.pendiente]} pendiente de confirmación</p>}
      {issue && <p className="error" role="alert">{issue.message}</p>}
      <div className="user-operations">
        {capabilities.edit && <button disabled={busy || issue?.reload}
          onClick={() => { setIssue(undefined); edit({ kind: "profile", user }); }}>Editar perfil</button>}
        {capabilities.assign && <button disabled={busy || issue?.reload}
          onClick={() => { setIssue(undefined); edit({ kind: "grant", user }); }}>{grantLabel(user)}</button>}
        {capabilities.actions.map(action =>
          <button key={action} disabled={busy || issue?.reload}
            className={destructive(action) ? "danger" : ""}
            onClick={() => { note(false); confirm(action); }}>{actionLabels[action]}</button>)}
      </div>
      {decision && <Dialog title={actionLabels[decision]} close={() => { if (!busy) confirm(undefined); }}>
        <p><strong>{user.nombre}</strong><small>{user.correo}</small></p>
        <p>{consequences[decision]}</p>
        {user.pendiente && <p>{actionLabels[user.pendiente]} pendiente</p>}
        <div className="actions">
          <button disabled={busy} onClick={() => confirm(undefined)}>Cancelar</button>
          <button className={destructive(decision) ? "danger" : "primary"}
            disabled={busy} onClick={() => execute(user, decision)}>
            {busy ? "Procesando…" : decision === "temporal" ? "Generar contraseña temporal" : "Confirmar"}
          </button>
        </div>
      </Dialog>}
    </> : <>
      {!canManage(session) && <p>Consulta de usuarios de tu ámbito.</p>}
      {canManage(session) && !data.departments.length &&
        <p>No hay departamentos disponibles para crear usuarios.</p>}
      {!data.users.length && <p>No hay usuarios en este ámbito.</p>}
      {data.users.map(row => <article key={row.id} className="user-row" aria-label={row.nombre}>
        <div><h3>{row.nombre}</h3><small>{row.correo}</small></div>
        <div>{row.accesoInicial ? display(row.accesoInicial.rol) + " al activar" : display(row.rol)}
          <small>{department(row)}</small></div>
        <div>
          <Badge tone={accountTone[row.estado]}>{accountState(row)}</Badge>
          {row.pendiente && <small>{actionLabels[row.pendiente]} pendiente</small>}
        </div>
        <button onClick={() => view(row.id)}>Ver cuenta</button>
      </article>)}
      <details>
        <summary>Roles y permisos disponibles</summary>
        {data.roles.map(role => <div key={role.rol}>
          <strong>{display(role.rol)}</strong> <small>{role.ambito === "institucion" ? "Institución" : "Departamento"}</small>
          <Permissions values={role.permisos} />
        </div>)}
      </details>
    </>}
  </section>;
}
