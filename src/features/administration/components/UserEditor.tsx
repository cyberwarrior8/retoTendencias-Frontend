import { SaveForLater, type FormDraft } from "../../../shared/ui/FormDraft";
import { departmentName } from "../../../shared/references";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Account, Grant, Profile, Snapshot } from "../api/users";
import { display, grantLabel, toggle, type Problem } from "../model/users";

export type Editor = { kind: "profile"; user: Account | null } | { kind: "grant"; user: Account };
type Props = {
  edit: Editor;
  copy: FormDraft;
  allowInitial: boolean;
  data: Snapshot;
  issue?: Problem;
  clearIssue: () => void;
  busy: boolean;
  cancel: (reload: boolean) => void;
  save: (input: Profile | Grant) => void;
};

export function UserEditor({ edit, copy, allowInitial, data, issue, clearIssue, busy, cancel, save }: Props) {
  const { user } = edit;
  const inviting = !user && allowInitial;
  const roles = data.roles.filter(item => item.rol !== "sin_rol");
  const baseProfile = {
    nombre: user?.nombre ?? "", correo: user?.correo ?? "",
    departamentoId: user?.departamentoId ?? (data.departments.length === 1 ? data.departments[0].id : ""),
  };
  const editingInvitation = edit.kind === "grant" && edit.user.estado === "invitado";
  const initial = editingInvitation ? edit.user.accesoInicial : null;
  const available = roles.find(item => item.rol === initial?.rol);
  const retained = initial?.permisos.filter(permission => available?.permisos.includes(permission)) ?? [];
  const adjusted = initial && (!available || retained.length !== initial.permisos.length);
  const baseGrant: Grant = editingInvitation
    ? { rol: available?.rol ?? "", permisos: retained }
    : { rol: user && user.rol !== "sin_rol" ? user.rol : "", permisos: user?.permisos ?? [] };
  const [original] = useState({ profile: baseProfile, grant: baseGrant });
  const [profile, setProfile] = useState(() => {
    const f = copy.saved;
    if (edit.kind !== "profile" || !f) return baseProfile;
    const department = user?.accesoInicial && !allowInitial ? baseProfile.departamentoId : f.departamentoId;
    return { nombre: f.nombre ?? baseProfile.nombre, correo: user?.correo ?? f.correo ?? "",
      departamentoId: department === user?.departamentoId || data.departments.some(item => item.id === department)
        ? department ?? "" : "" };
  });
  const [grant, setGrant] = useState<Grant>(() => {
    const f = copy.saved;
    if (!f || !inviting && edit.kind !== "grant") return baseGrant;
    const role = roles.find(row => row.rol === f.rol && row.ambito === f.ambito);
    if (!role) return { rol: "", permisos: [] };
    const selected = new Set((f.permisos ?? "").split(" "));
    return { rol: role.rol, permisos: role.permisos.filter(p =>
      selected.has(p) && selected.has(p.split(".")[0] + ".consultar")) };
  });
  const changed = profile.nombre !== original.profile.nombre || profile.correo !== original.profile.correo ||
    profile.departamentoId !== original.profile.departamentoId || grant.rol !== original.grant.rol ||
    grant.permisos.length !== original.grant.permisos.length || grant.permisos.some(p => !original.grant.permisos.includes(p));
  const role = roles.find(item => item.rol === grant.rol);
  const allSelected = !!role?.permisos.length && role.permisos.every(permission => grant.permisos.includes(permission));
  const [local, invalid] = useState<Problem>();
  const failure = local ?? issue;
  const form = useRef<HTMLFormElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus(); }, []);
  useEffect(() => {
    if (!failure || busy) return;
    const field = failure.field === "permisos" ? form.current?.querySelector(".permission-set input:enabled")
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

  return <form data-unsaved={changed} className="user-editor surface" noValidate onSubmit={submit} ref={form}>
    <h2 tabIndex={-1} ref={title}>{edit.kind === "grant" ? grantLabel(edit.user)
      : user ? "Editar perfil" : "Crear usuario"}</h2>
    {user && <p><strong>{user.nombre}</strong><small>{user.correo}</small></p>}
    {failure && <p className="error" role="alert" id="user-error" tabIndex={-1}>{failure.message}</p>}
    <fieldset disabled={busy} className={inviting ? "invitation-fields" : undefined}>
      {edit.kind === "profile" && <>
        <label>Nombre de la persona
          <input {...field("nombre")} required value={profile.nombre}
            onChange={event => setProfile({ ...profile, nombre: event.target.value })} />
        </label>
        <label>Correo electrónico
          <input {...field("correo")} type="email" placeholder="nombre@institucion.gob.do" required readOnly={!!user} value={profile.correo}
            onChange={event => setProfile({ ...profile, correo: event.target.value })} />
        </label>
        <label>Departamento
          <WrappedSelect {...field("departamentoId")} required disabled={!!user?.accesoInicial && !allowInitial}
            value={profile.departamentoId}
            onChange={event => setProfile({ ...profile, departamentoId: event.target.value })}>
            <option value="">Elige un departamento</option>
            {data.departments.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
            {user && !data.departments.some(item => item.id === user.departamentoId) &&
              <option value={user.departamentoId}>{departmentName(user)}</option>}
          </WrappedSelect>
        </label>
        {!user && <small>Entrega la contraseña temporal directamente a la persona.</small>}
      </>}
      {edit.kind === "grant" && <p>{editingInvitation
        ? "Los permisos se aplicarán al activar la cuenta. No se cambiarán los datos de acceso ni se enviará otro correo."
        : "Se sustituirá la asignación actual. Para retirar todos los permisos usa «Retirar permisos» en la cuenta."}</p>}
      {adjusted && <p role="status">La matriz cambió. Se excluyeron las opciones que ya no están disponibles.
        Revisa el rol y los permisos antes de guardar.</p>}
      {(edit.kind === "grant" || inviting) && <>
        <label>{inviting ? "Rol inicial" : "Rol"}
          <WrappedSelect {...field("rol")} value={grant.rol} required={!inviting}
            onChange={event => selectAccess({ rol: event.target.value, permisos: [] })}>
            <option value="">{inviting ? "Asignar más adelante" : "Elige un rol"}</option>
            {roles.map(row => <option value={row.rol} key={row.rol}>{display(row.rol)}</option>)}
          </WrappedSelect>
        </label>
        {inviting && role && <small className="invitation-help">Los permisos se activarán al cambiar la contraseña inicial.</small>}
        {role && <fieldset className="permission-set" aria-describedby={failure?.field === "permisos" ? "user-error" : undefined}>
          <legend>Permisos de {display(role.rol)}</legend>
          <small>Alcance {role.ambito === "institucion" ? "de toda la institución" : "del departamento"}.
            Quitar la consulta desmarca las acciones del módulo.</small>
          {role.permisos.length > 0 && <div className="permission-actions">
            <button type="button" onClick={() => selectAccess({
              rol: role.rol, permisos: allSelected ? [] : [...role.permisos],
            })}>{allSelected ? "Quitar selección" : "Seleccionar todos"}</button>
            <small role="status">{role.permisos.filter(p => grant.permisos.includes(p)).length} de {role.permisos.length} seleccionados</small>
          </div>}
          <div className="permission-options">{role.permisos.map(permission =>
            <label key={permission}>
              <input type="checkbox" value={permission} checked={grant.permisos.includes(permission)}
                onChange={() => selectAccess({ ...grant, permisos: toggle(role, grant.permisos, permission) })} />
              {display(permission)}
            </label>)}</div>
        </fieldset>}
      </>}
      <div className="actions">
        <button type="button" onClick={() => cancel(false)}>Cancelar</button>
        {issue && <button className="danger" type="button" onClick={() => cancel(true)}>Descartar y actualizar</button>}
        {!issue?.reload && <SaveForLater draft={copy} leave={() => cancel(false)}
          fields={{ nombre: profile.nombre, correo: profile.correo, departamentoId: profile.departamentoId,
            rol: grant.rol, ambito: role?.ambito ?? "", permisos: grant.permisos.join(" ") }} />}
        <button className="primary" disabled={issue?.reload}>{busy ? "Guardando…" :
          editingInvitation ? "Guardar acceso inicial" : edit.kind === "grant" ? "Guardar permisos" : user ? "Guardar perfil" : "Generar contraseña temporal"}</button>
      </div>
    </fieldset>
  </form>;
}
