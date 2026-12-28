import { SymbolIcon } from "../../../shared/ui/Symbol";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePortal } from "../../../shared/auth/context";
import { Badge, Dialog, Notice } from "../../../shared/ui";
import { PrecisionError } from "../api/parameters";
import { FiscalYear } from "../components/FiscalYear";
import { nextYear, registry, type Institution } from "../api/institutions";
import { FirstAdmin } from "../components/FirstAdmin";
import { InstitutionForm } from "../components/InstitutionForm";
import { accessConflicts, failure } from "../model/institutions";
import "./institutions.css";

const status: Record<string, string> = {
  sin_administrador: "Sin administrador", pendiente: "Pendiente de activación", activo: "Activo",
};

export function Institutions({ refreshAccess }: { refreshAccess: () => void }) {
  const { session, api } = usePortal();
  const [lifetime] = useState(() => new AbortController());
  const service = useMemo(() => registry(api, session, lifetime.signal), [api, session, lifetime]);
  const [rows, setRows] = useState<Institution[]>();
  const [request, reload] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editor, edit] = useState<{ row: Institution | null }>();
  const [fiscal, chooseYear] = useState<Institution>();
  const [initial, start] = useState<Institution>();
  const [created, offer] = useState<string>();
  const [target, confirm] = useState<Institution>();
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLHeadingElement>(null);
  const focusList = useRef(false);
  const retry = useRef<HTMLButtonElement>(null);
  const offerAction = useRef<HTMLButtonElement>(null);

  useEffect(() => () => lifetime.abort(), [lifetime]);
  useEffect(() => {
    let current = true;
    service.list().then(value => {
      if (current) setRows(value);
    }).catch(error => {
      if (current) setError(error instanceof PrecisionError ? error.message
        : "No se pudieron cargar las instituciones. Revisa tu conexión.");
    });
    return () => { current = false; };
  }, [service, request]);

  useEffect(() => {
    if (!editor && !initial && (rows || error) && focusList.current) {
      (retry.current ?? offerAction.current ?? list.current)?.focus();
      focusList.current = false;
    }
  }, [editor, initial, rows, created, error]);

  function refresh() {
    focusList.current = true;
    offer(undefined);
    setError("");
    setNotice("");
    setRows(undefined);
    reload(n => n + 1);
  }

  function apply(saved: Institution, isNew = false) {
    offer(isNew ? saved.tenantId : undefined);
    if (lifetime.signal.aborted) return;
    if (saved.tenantId === session.tenantId && (!saved.activa || saved.nombre !== session.institucion)) {
      refreshAccess();
      return;
    }
    const next = (rows ?? []).filter(row => row.tenantId !== saved.tenantId);
    setRows([...next, saved].sort((a, b) => a.codigo.localeCompare(b.codigo, "es")));
    setNotice(saved.nombre + ". " + (saved.activa ? "Activa" : "Inactiva") + ". Cambios guardados.");
    focusList.current = true;
    edit(undefined);
  }

  async function toggle(row: Institution) {
    if (busy) return;
    setBusy(true);
    try {
      apply(await service.toggle(row));
    } catch (error) {
      setError(failure(error).message);
    } finally {
      setBusy(false);
      confirm(undefined);
    }
  }

  const directory = service.platform ? rows ?? [] : [];
  const activation = target && !target.activa ? accessConflicts(target, directory, target.tenantId) : {};
  const blocked = !!(activation.codigo || activation.nombre);

  if (initial) return <FirstAdmin row={initial} service={service} done={saved => {
    if (lifetime.signal.aborted) return;
    start(undefined);
    focusList.current = true;
    if (saved) {
      setRows(current => current?.map(item => item.tenantId === saved.tenantId ? saved : item));
      setNotice(initial.administrador?.estado === "pendiente" ? "Contraseña temporal restablecida."
        : "Usuario creado. Pendiente de cambio de contraseña.");
    } else refresh();
  }} />;

  if (editor) {
    const { row } = editor;
    return <InstitutionForm row={row} directory={directory} editable={service.canManage && row?.activa !== false}
      close={reset => {
        if (reset) refresh();
        focusList.current = true;
        edit(undefined);
      }}
      save={input => service.save(row, input)} apply={saved => apply(saved, !row)} />;
  }

  return (
    <section className="surface institutions">
      <div className="institution-toolbar">
        <h2 ref={list} tabIndex={-1}>{service.platform ? "Registro de instituciones" : "Configuración institucional"}</h2>
        <div className="actions">
          {rows && <button onClick={refresh}>Actualizar</button>}
          {rows && service.platform && service.canManage && !error &&
            <button className="primary" onClick={() => { offer(undefined); setNotice(""); edit({ row: null }); }}><SymbolIcon name="plus" />Nueva institución</button>}
        </div>
      </div>
      {notice && <p role="status">{notice}</p>}
      {error && <div role="alert">
        <p className="error">{error}</p>
        {!rows && <button ref={retry} onClick={refresh}>Reintentar</button>}
      </div>}
      {!rows && !error && <p role="status">Consultando instituciones…</p>}
      {rows?.length === 0 && <Notice title="Sin instituciones"><p>Aún no hay registros visibles.</p></Notice>}
      {rows?.map(row => {
        const next = nextYear(row);
        const admin = service.platform && row.administrador;
        const pending = admin && admin.estado === "pendiente";
        const suggested = created === row.tenantId;
        const editable = row.activa && service.canManage;
        return (
          <article key={row.tenantId} aria-label={row.nombre} className="institution-row">
            <div className="institution-title">
              {row.logoPng
                ? <img alt="" src={"data:image/png;base64," + row.logoPng} />
                : <span className="initials" aria-hidden="true">{row.codigo.slice(0, 2)}</span>}
              <div><h3>{row.nombre}</h3><small>{row.codigo}</small><small>{row.dominio}</small></div>
            </div>
            <div><Badge tone={row.activa ? "positive" : "blocked"}>{row.activa ? "Activa" : "Inactiva"}</Badge>
              <small>Vigente {row.anio} {row.moneda}</small>
              {next && <small>Preparado {next.anio} {next.moneda}</small>}
            </div>
            {admin && <div className="institution-admin">
              <small>Administrador institucional</small>
              <strong>{status[admin.estado]}</strong>
              {editable && admin.estado !== "activo" && <div className="actions">
                <button ref={suggested ? offerAction : undefined} className={suggested ? "primary" : undefined}
                  disabled={!!error} onClick={() => { offer(undefined); setNotice(""); start(row); }}>
                  {pending ? "Restablecer contraseña temporal" : "Crear primer administrador"}
                </button>
                {suggested && <button onClick={() => { offer(undefined); list.current?.focus(); }}>Más tarde</button>}
              </div>}
            </div>}
            <div className="actions">
              <button disabled={!!error} onClick={() => { offer(undefined); setNotice(""); edit({ row }); }}>
                {editable ? "Editar" : "Ver datos"}
              </button>
              {editable && row.anio < 9999 && <button disabled={!!error}
                onClick={() => { offer(undefined); setNotice(""); chooseYear(row); }}>
                {next ? "Establecer como vigente" : "Preparar ejercicio"}
              </button>}
              {service.canManage && (row.activa || service.platform) &&
                <button className={row.activa ? "danger" : ""} disabled={!!error} onClick={() => { offer(undefined); setNotice(""); confirm(row); }}>
                  {row.activa ? "Desactivar" : "Activar"}
                </button>}
            </div>
          </article>
        );
      })}
      {fiscal && <FiscalYear row={fiscal} service={service}
        close={reset => { chooseYear(undefined); if (reset) refresh(); }}
        saved={(row, message) => { chooseYear(undefined); apply(row); setNotice(message); }} />}
      {target && <Dialog title={target.activa ? "¿Desactivar la institución?" : "¿Activar la institución?"}
        close={() => { if (!busy) confirm(undefined); }}>
        <p><strong>{target.nombre}</strong><small>{target.dominio}</small></p>
        {blocked ? <p role="alert" className="error">{activation.codigo || activation.nombre}{" "}
          Revisa el nombre en conflicto antes de reactivar. Si el nombre histórico requiere una corrección,
          solicita apoyo a soporte.</p>
          : <p>{target.activa ? "Su personal perderá el acceso desde la siguiente consulta."
          : "Su personal podrá volver a acceder según sus permisos."}</p>}
        {target.tenantId === session.tenantId && <p>También perderás el acceso. Solo la plataforma podrá reactivarla.</p>}
        <div className="actions">
          <button disabled={busy} onClick={() => confirm(undefined)}>Cancelar</button>
          <button disabled={busy || blocked} className={target.activa ? "danger" : "primary"} onClick={() => toggle(target)}>
            {target.activa ? "Confirmar desactivación" : "Confirmar activación"}
          </button>
        </div>
      </Dialog>}
    </section>
  );
}
