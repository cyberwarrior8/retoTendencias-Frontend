import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useUnsavedChanges } from "../../../shared/auth/context";
import type { Account, Grant, Profile, Snapshot } from "../api/users";
import { display, toggle, type Problem } from "../model/users";

export type Editor = { kind: "profile"; user: Account | null } | { kind: "grant"; user: Account };
type Props = {
  edit: Editor;
  data: Snapshot;
  issue?: Problem;
  busy: boolean;
  cancel: (reload: boolean) => void;
  save: (input: Profile | Grant) => void;
};

export function UserEditor({ edit, data, issue, busy, cancel, save }: Props) {
  const { user } = edit;
  const roles = data.roles.filter(item => item.rol !== "sin_rol");
  const initialProfile = {
    nombre: user?.nombre ?? "", correo: user?.correo ?? "",
    departamentoId: user?.departamentoId ?? (data.departments.length === 1 ? data.departments[0].id : ""),
  };
  const [profile, setProfile] = useState(initialProfile);
  const initialGrant = {
    rol: user && user.rol !== "sin_rol" ? user.rol : "", permisos: user?.permisos ?? [],
  };
  const [grant, setGrant] = useState(initialGrant);
  const dirty = edit.kind === "grant"
    ? grant.rol !== initialGrant.rol || grant.permisos.length !== initialGrant.permisos.length ||
        grant.permisos.some(permission => !initialGrant.permisos.includes(permission))
    : profile.nombre !== initialProfile.nombre || profile.correo !== initialProfile.correo ||
        profile.departamentoId !== initialProfile.departamentoId;
  const confirmExit = useUnsavedChanges(dirty || busy);
  const role = roles.find(item => item.rol === grant.rol);
  const [local, invalid] = useState<Problem>();
  const failure = local ?? issue;
  const form = useRef<HTMLFormElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus(); }, []);
  useEffect(() => {
    if (!failure || busy) return;
    const field = failure.field && form.current?.elements.namedItem(failure.field);
    const target = field instanceof HTMLElement && !field.matches(":disabled, [readonly]")
      ? field : form.current?.querySelector("[role=alert]");
    if (target instanceof HTMLElement) target.focus();
  }, [failure, busy]);

  function field(name: string) {
    return { name, "aria-invalid": failure?.field === name,
      "aria-describedby": failure?.field === name ? "user-error" : undefined };
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || issue?.reload) return;
    invalid(undefined);
    if (edit.kind === "grant") {
      if (!role) return invalid({ message: "Selecciona un rol.", field: "rol" });
      if (!grant.permisos.length || !grant.permisos.every(permission => role.permisos.includes(permission)))
        return invalid({ message: "Elige al menos un permiso de este rol." });
      save(grant);
    } else {
      const nombre = profile.nombre.trim();
      const correo = profile.correo.trim();
      if (!nombre || nombre.length > 150) return invalid({ message: "Escribe un nombre de hasta 150 caracteres.", field: "nombre" });
      if (!user && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo) || correo.length > 254))
        return invalid({ message: "Escribe un correo válido.", field: "correo" });
      if (!profile.departamentoId) return invalid({ message: "Elige un departamento vigente.", field: "departamentoId" });
      save({ ...profile, nombre, correo });
    }
  }

  return <form className="user-editor surface" noValidate onSubmit={submit} ref={form}>
    <h2 tabIndex={-1} ref={title}>{edit.kind === "grant" ? "Asignar rol y permisos"
      : user ? "Editar perfil" : "Invitar usuario"}</h2>
    {user && <p>{user.nombre} · {user.correo}</p>}
    {failure && <p className="error" role="alert" id="user-error" tabIndex={-1}>{failure.message}</p>}
    <fieldset disabled={busy}>
      {edit.kind === "grant" ? <>
        <p>Se sustituirá la asignación actual. Para retirar todos los permisos usa «Retirar permisos» en la cuenta.</p>
        <label>Rol
          <WrappedSelect {...field("rol")} value={grant.rol} required
            onChange={event => setGrant({ rol: event.target.value, permisos: [] })}>
            <option value="">Elige un rol</option>
            {roles.map(row => <option value={row.rol} key={row.rol}>{display(row.rol)}</option>)}
          </WrappedSelect>
        </label>
        {role && <fieldset className="permission-set">
          <legend>Permisos de {display(role.rol)}</legend>
          <small>Alcance {role.ambito === "institucion" ? "de toda la institución" : "del departamento"}.
            Cada acción incluye la consulta del módulo. Si quitas la consulta, también quitas sus acciones.</small>
          {role.permisos.map(permission =>
            <label key={permission}>
              <input type="checkbox" value={permission} checked={grant.permisos.includes(permission)}
                onChange={() => setGrant({ ...grant, permisos: toggle(role, grant.permisos, permission) })} />
              {display(permission)}
            </label>)}
        </fieldset>}
      </> : <>
        <label>Nombre
          <input {...field("nombre")} required value={profile.nombre}
            onChange={event => setProfile({ ...profile, nombre: event.target.value })} />
        </label>
        <label>Correo electrónico
          <input {...field("correo")} type="email" required readOnly={!!user} value={profile.correo}
            onChange={event => setProfile({ ...profile, correo: event.target.value })} />
        </label>
        <label>Departamento
          <WrappedSelect {...field("departamentoId")} required value={profile.departamentoId}
            onChange={event => setProfile({ ...profile, departamentoId: event.target.value })}>
            <option value="">Elige un departamento</option>
            {data.departments.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
            {user && !data.departments.some(item => item.id === user.departamentoId) &&
              <option value={user.departamentoId}>Departamento {user.departamentoId}</option>}
          </WrappedSelect>
        </label>
        {!user && <small>El proveedor enviará un enlace al correo indicado. Podrás asignar el rol después del primer acceso.</small>}
      </>}
      <div className="actions">
        <button type="button" onClick={() => { if (confirmExit()) cancel(false); }}>Cancelar</button>
        {issue && <button className="danger" type="button" onClick={() => cancel(true)}>Descartar y actualizar</button>}
        <button className="primary" disabled={issue?.reload}>{busy ? "Guardando…" :
          edit.kind === "grant" ? "Guardar permisos" : user ? "Guardar perfil" : "Enviar invitación"}</button>
      </div>
    </fieldset>
  </form>;
}
