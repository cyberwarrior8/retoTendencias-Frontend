import { SymbolIcon } from "../../../shared/ui/Symbol";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePortal } from "../../../shared/auth/context";
import { Badge, Dialog, Notice } from "../../../shared/ui";
import { PrecisionError } from "../api/parameters";
import { registry, type Institution } from "../api/institutions";
import { InstitutionForm } from "../components/InstitutionForm";
import { failure } from "../model/institutions";
import "./institutions.css";

export function Institutions({ refreshAccess }: { refreshAccess: () => void }) {
  const { session, api } = usePortal();
  const [lifetime] = useState(() => new AbortController());
  const service = useMemo(() => registry(api, session, lifetime.signal), [api, session, lifetime]);
  const [rows, setRows] = useState<Institution[]>();
  const [request, reload] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editor, edit] = useState<{ row: Institution | null }>();
  const [target, confirm] = useState<Institution>();
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLHeadingElement>(null);
  const focusList = useRef(false);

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
    if (!editor && rows && focusList.current) {
      list.current?.focus();
      focusList.current = false;
    }
  }, [editor, rows]);

  function refresh() {
    setError("");
    setNotice("");
    setRows(undefined);
    reload(n => n + 1);
  }

  function apply(saved: Institution) {
    if (lifetime.signal.aborted) return;
    if (saved.tenantId === session.tenantId && (!saved.activa || saved.nombre !== session.institucion)) {
      refreshAccess();
      return;
    }
    const next = (rows ?? []).filter(row => row.tenantId !== saved.tenantId);
    setRows([...next, saved].sort((a, b) => a.codigo.localeCompare(b.codigo, "es")));
    setNotice(saved.nombre + " · " + (saved.activa ? "Activa" : "Inactiva") + ". Cambios guardados.");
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

  if (editor) {
    const { row } = editor;
    return <InstitutionForm row={row} editable={service.canManage && row?.activa !== false}
      close={reset => {
        if (reset) refresh();
        focusList.current = true;
        edit(undefined);
      }}
      save={async input => apply(await service.save(row, input))} />;
  }

  return (
    <section className="surface institutions">
      <div className="institution-toolbar">
        <h2 ref={list} tabIndex={-1}>{service.platform ? "Registro de instituciones" : "Configuración institucional"}</h2>
        <div className="actions">
          {rows && <button onClick={refresh}>Actualizar</button>}
          {rows && service.platform && service.canManage && !error &&
            <button className="primary" onClick={() => { setNotice(""); edit({ row: null }); }}><SymbolIcon name="plus" />Nueva institución</button>}
        </div>
      </div>
      {notice && <p role="status">{notice}</p>}
      {error && <div role="alert">
        <p className="error">{error}</p>
        {!rows && <button onClick={refresh}>Reintentar</button>}
      </div>}
      {!rows && !error && <p role="status">Consultando instituciones…</p>}
      {rows?.length === 0 && <Notice title="Sin instituciones"><p>Aún no hay registros visibles.</p></Notice>}
      {rows?.map(row => {
        const editable = row.activa && service.canManage;
        return (
          <article key={row.tenantId} aria-label={row.nombre} className="institution-row">
            <div className="institution-title">
              {row.logoPng
                ? <img alt="" src={"data:image/png;base64," + row.logoPng} />
                : <span className="initials" aria-hidden="true">{row.codigo.slice(0, 2)}</span>}
              <div><h3>{row.nombre}</h3><small>{row.codigo} · {row.dominio}</small></div>
            </div>
            <div><Badge>{row.activa ? "Activa" : "Inactiva"}</Badge><small>{row.anio} · {row.moneda}</small></div>
            <div className="actions">
              <button disabled={!!error} onClick={() => { setNotice(""); edit({ row }); }}>
                {editable ? "Editar" : "Ver datos"}
              </button>
              {service.canManage && (row.activa || service.platform) &&
                <button className={row.activa ? "danger" : ""} disabled={!!error} onClick={() => { setNotice(""); confirm(row); }}>
                  {row.activa ? "Desactivar" : "Activar"}
                </button>}
            </div>
          </article>
        );
      })}
      {target && <Dialog title={target.activa ? "¿Desactivar la institución?" : "¿Activar la institución?"}
        close={() => { if (!busy) confirm(undefined); }}>
        <p><strong>{target.nombre}</strong> · {target.dominio}</p>
        <p>{target.activa ? "Su personal perderá el acceso desde la siguiente consulta."
          : "Su personal podrá volver a acceder según sus permisos."}</p>
        {target.tenantId === session.tenantId && <p>También perderás el acceso. Solo la plataforma podrá reactivarla.</p>}
        <div className="actions">
          <button disabled={busy} onClick={() => confirm(undefined)}>Cancelar</button>
          <button disabled={busy} className={target.activa ? "danger" : "primary"} onClick={() => toggle(target)}>
            {target.activa ? "Confirmar desactivación" : "Confirmar activación"}
          </button>
        </div>
      </Dialog>}
    </section>
  );
}
