import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useUnsavedChanges } from "../../../shared/auth/context";
import type { Account, Grant, Profile, Snapshot } from "../api/users";
import { display, grantLabel, toggle, type Problem } from "../model/users";

export type Editor = { kind: "profile"; user: Account | null } | { kind: "grant"; user: Account };
type Props = {
  edit: Editor;
  allowInitial: boolean;
  data: Snapshot;
  issue?: Problem;
  clearIssue: () => void;
  busy: boolean;
  cancel: (reload: boolean) => void;
  save: (input: Profile | Grant) => void;
};

export function UserEditor({ edit, allowInitial, data, issue, clearIssue, busy, cancel, save }: Props) {
  const { user } = edit;
  const inviting = !user && allowInitial;
  const roles = data.roles.filter(item => item.rol !== "sin_rol");
  const initialProfile = {
    nombre: user?.nombre ?? "", correo: user?.correo ?? "",
    departamentoId: user?.departamentoId ?? (data.departments.length === 1 ? data.departments[0].id : ""),
  };
  const [profile, setProfile] = useState(initialProfile);
  const editingInvitation = edit.kind === "grant" && edit.user.estado === "invitado";
  const initial = editingInvitation ? edit.user.accesoInicial : null;
  const available = roles.find(item => item.rol === initial?.rol);
  const retained = initial?.permisos.filter(permission => available?.permisos.includes(permission)) ?? [];
  const adjusted = initial && (!available || retained.length !== initial.permisos.length);
  const [initialGrant] = useState<Grant>(() => editingInvitation
    ? { rol: available?.rol ?? "", permisos: retained }
    : { rol: user && user.rol !== "sin_rol" ? user.rol : "", permisos: user?.permisos ?? [] });
  const [grant, setGrant] = useState(initialGrant);
  const changedGrant = grant.rol !== initialGrant.rol || grant.permisos.length !== initialGrant.permisos.length ||
    grant.permisos.some(permission => !initialGrant.permisos.includes(permission));
  const changedProfile = profile.nombre !== initialProfile.nombre || profile.correo !== initialProfile.correo ||
    profile.departamentoId !== initialProfile.departamentoId;
  const confirmExit = useUnsavedChanges(changedGrant || changedProfile || busy);
  const role = roles.find(item => item.rol === grant.rol);
  const [local, invalid] = useState<Problem>();
  const failure = local ?? issue;
  const form = useRef<HTMLFormElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus(); }, []);
  useEffect(() => {
    if (!failure || busy) return;
    const field = failure.field === "permisos" ? form.current?.querySelector(".permission-set")
      : failure.field && form.current?.elements.namedItem(failure.field);
    const target = field instanceof HTMLElement && !field.matches(":disabled, [readonly]")
      ? field : form.current?.querySelector("[role=alert]");
    if (target instanceof HTMLElement) target.focus();
  }, [failure, busy]);

  function field(name: string) {
    return { name, "aria-invalid": failure?.field === name,
      "aria-describedby": failure?.field === name ? "user-error" : undefined };
  }
  function selectAccess(next: Grant) {
    if (local?.field === "permisos" || local?.field === "rol") invalid(undefined);
    if (!issue?.reload && (issue?.field === "permisos" || issue?.field === "rol")) clearIssue();
    setGrant(next);
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || issue?.reload) return;
    invalid(undefined);
    if (edit.kind === "profile") {
      const nombre = profile.nombre.trim();
      const correo = profile.correo.trim();
      if (!nombre || nombre.length > 150) return invalid({ message: "Escribe un nombre de hasta 150 caracteres.", field: "nombre" });
      if (!user && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo) || correo.length > 254))
        return invalid({ message: "Escribe un correo válido.", field: "correo" });
      if (!profile.departamentoId) return invalid({ message: "Elige un departamento vigente.", field: "departamentoId" });
    }
    if (edit.kind === "grant" || (inviting && grant.rol)) {
      if (!role) return invalid({ message: "Selecciona un rol.", field: "rol" });
      if (!grant.permisos.length || !grant.permisos.every(permission => role.permisos.includes(permission)))
        return invalid({ message: "Elige al menos un permiso de este rol.", field: "permisos" });
    }
    if (edit.kind === "grant") save(editingInvitation ? { ...grant, ambitoEsperado: role?.ambito } : grant);
    else save({ ...profile, nombre: profile.nombre.trim(), correo: profile.correo.trim(),
      ...(inviting && role && { accesoInicial: grant }) });
  }

  return <form className="user-editor surface" noValidate onSubmit={submit} ref={form}>
    <h2 tabIndex={-1} ref={title}>{edit.kind === "grant" ? grantLabel(edit.user)
      : user ? "Editar perfil" : "Crear usuario"}</h2>
    {user && <p>{user.nombre} · {user.correo}</p>}
    {failure && <p className="error" role="alert" id="user-error" tabIndex={-1}>{failure.message}</p>}
    <fieldset disabled={busy} className={inviting ? "invitation-fields" : undefined}>
      {edit.kind === "profile" && <>
        <label>Nombre
          <input {...field("nombre")} required value={profile.nombre}
            onChange={event => setProfile({ ...profile, nombre: event.target.value })} />
        </label>
        <label>Correo electrónico
          <input {...field("correo")} type="email" required readOnly={!!user} value={profile.correo}
            onChange={event => setProfile({ ...profile, correo: event.target.value })} />
        </label>
        <label>Departamento
          <WrappedSelect {...field("departamentoId")} required disabled={!!user?.accesoInicial && !allowInitial}
            value={profile.departamentoId}
            onChange={event => setProfile({ ...profile, departamentoId: event.target.value })}>
            <option value="">Elige un departamento</option>
            {data.departments.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
            {user && !data.departments.some(item => item.id === user.departamentoId) &&
              <option value={user.departamentoId}>Departamento {user.departamentoId}</option>}
          </WrappedSelect>
        </label>
        {!user && <small>El usuario ingresará con su correo y una contraseña temporal. No se enviará una invitación.</small>}
      </>}
      {edit.kind === "grant" && <p>{editingInvitation
        ? "Los permisos se aplicarán al activar la cuenta. No se cambiarán los datos de acceso ni se enviará otro correo."
        : "Se sustituirá la asignación actual. Para retirar todos los permisos usa «Retirar permisos» en la cuenta."}</p>}
      {adjusted && <p role="status">La matriz cambió. Se excluyeron las opciones que ya no están disponibles.
        Revisa el rol y los permisos antes de guardar.</p>}
      {(edit.kind === "grant" || inviting) && <>
        <label>Rol
          <WrappedSelect {...field("rol")} value={grant.rol} required={!inviting}
            onChange={event => selectAccess({ rol: event.target.value, permisos: [] })}>
            <option value="">{inviting ? "Asignar más adelante" : "Elige un rol"}</option>
            {roles.map(row => <option value={row.rol} key={row.rol}>{display(row.rol)}</option>)}
          </WrappedSelect>
        </label>
        {inviting && <small className="invitation-help">
          {role ? "Los permisos se activarán al cambiar la contraseña en el primer inicio de sesión."
            : "Puedes elegir un rol ahora o más adelante, incluso antes del primer acceso."}
        </small>}
        {role && <fieldset className="permission-set" tabIndex={-1} aria-describedby={failure?.field === "permisos" ? "user-error" : undefined}>
          <legend>Permisos de {display(role.rol)}</legend>
          <small>Alcance {role.ambito === "institucion" ? "de toda la institución" : "del departamento"}.
            Cada acción requiere la consulta del módulo. Si quitas la consulta, también quitas sus acciones.</small>
          <div className="permission-options">{role.permisos.map(permission =>
            <label key={permission}>
              <input type="checkbox" value={permission} checked={grant.permisos.includes(permission)}
                onChange={() => selectAccess({ ...grant, permisos: toggle(role, grant.permisos, permission) })} />
              {display(permission)}
            </label>)}</div>
        </fieldset>}
      </>}
      <div className="actions">
        <button type="button" onClick={() => { if (confirmExit()) cancel(false); }}>Cancelar</button>
        {issue && <button className="danger" type="button" onClick={() => cancel(true)}>Descartar y actualizar</button>}
        <button className="primary" disabled={issue?.reload}>{busy ? "Guardando…" :
          editingInvitation ? "Guardar acceso inicial" : edit.kind === "grant" ? "Guardar permisos" : user ? "Guardar perfil" : "Generar contraseña temporal"}</button>
      </div>
    </fieldset>
  </form>;
}
