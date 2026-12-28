import { SaveQuery, useFormDraft } from "../../../shared/ui/FormDraft";
import { matchesRequest, requestContext, shortKey, titleOf } from "../../../shared/references";
import { SymbolIcon } from "../../../shared/ui/Symbol";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { readSession, sameAccess } from "../../../shared/api/contract/session";
import { usePortal } from "../../../shared/auth/context";
import { canWrite, headers, type Header, type Options } from "../api/headers";
import { canViewQueue, detailService } from "../api/lines";
import { canFollow, type Ticket } from "../api/corrections";
import { Corrections } from "../components/Corrections";
import { HeaderEditor } from "../components/HeaderEditor";
import { LineEditor, Queue } from "../components/LineEditor";
import { HeaderRefs, lineCount } from "../components/HeaderFields";
import { caption, editable, labels } from "../model/headers";
import "./drafts.css";

type Props = { period?: string; refreshAccess: () => void; children?: ReactNode; warn: (message: string | null) => void };

function useAccess(refreshAccess: () => void) {
  const { api, session } = usePortal();
  const [lifetime] = useState(() => new AbortController());
  useEffect(() => () => lifetime.abort(), [lifetime]);
  const verify = useCallback(async () => {
    const latest = await api("sesion", value => readSession(value, session.sujeto), {
      signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(15_000)]),
    });
    if (lifetime.signal.aborted) return false;
    if (!sameAccess(session, latest)) {
      refreshAccess();
      return false;
    }
    return true;
  }, [api, lifetime, refreshAccess, session]);
  return { lifetime, verify };
}

export function CorrectionsPage({ refreshAccess, warn }: Props) {
  const { verify, lifetime } = useAccess(refreshAccess);
  return <Corrections verify={verify} warn={warn} lifetime={lifetime.signal}
    close={() => { location.hash = "#requerimientos"; }} />;
}

export function Drafts({ period, refreshAccess, children, warn }: Props) {
  const { api, session } = usePortal();
  const { lifetime, verify } = useAccess(refreshAccess);
  const writer = canWrite(session);
  const service = useMemo(() => headers(api, session, lifetime.signal), [api, session, lifetime]);
  const details = useMemo(() => detailService(api, session, lifetime.signal, service), [api, session, lifetime, service]);
  const [selected, view] = useState<{ id: string } | "queue" | { history: Ticket }>();
  const [opened, open] = useState<{ options: Options; row?: Header }>();
  const [rows, show] = useState<Header[]>();
  const searchInput = useRef<HTMLInputElement>(null);
  const copy = useFormDraft(["consulta", "borradores"]);
  const [query, search] = useState(copy.saved?.texto ?? "");
  const filtered = rows?.filter(row => matchesRequest(row, query));
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [request, refresh] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const issue = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!await verify() || !active) return;
      const list = await service.list();
      if (active) show(list);
    }
    load().catch(() => { if (active) fail("No se pudo consultar la lista. Vuelve a intentarlo."); });
    return () => { active = false; };
  }, [request, service, verify]);
  useEffect(() => {
    if (error) issue.current?.focus();
    else if (request > 0 && rows) heading.current?.focus();
  }, [request, rows, error]);

  function reload() {
    view(undefined);
    open(undefined);
    fail("");
    show(undefined);
    refresh(n => n + 1);
  }
  async function edit(id?: string) {
    wait(true);
    fail("");
    try {
      if (!await verify()) return;
      const [options, row] = await Promise.all([service.options(), id ? service.detail(id) : undefined]);
      open({ options, row });
    } catch {
      fail("No se pudo abrir la cabecera. Revisa el acceso y actualiza la lista.");
    } finally { wait(false); }
  }

  const nav = { service: details, verify, close: reload };
  if (selected === "queue") return <Queue {...nav}
    history={canFollow(session) ? row => view({ history: row }) : undefined} />;
  if (selected && "history" in selected)
    return <Corrections verify={verify} warn={warn} lifetime={lifetime.signal}
      returnToQueue={selected.history} close={() => view("queue")} />;
  if (selected) return <LineEditor {...nav} id={selected.id} queue={() => view("queue")} warn={warn} />;
  if (opened) return <HeaderEditor options={opened.options} opened={opened.row} service={service} period={period}
    warn={warn} close={reload} showDetail={id => view({ id })} />;
  return <>{rows && children}<section className="surface draft-list">
    <div className="toolbar">
      <div className="draft-heading">
        <h2 tabIndex={-1} ref={heading}>Borradores</h2>
        <small>{writer ? titleOf(session.departamento, "Mi departamento") : "Solo consulta"}. Ordenados por última edición</small>
      </div>
      {rows && <div className="actions">
        {canViewQueue(session) && <button disabled={busy} onClick={() => view("queue")}>En revisión</button>}
        {writer && <button className="primary" disabled={busy} onClick={() => edit()}><SymbolIcon name="plus" />Nuevo requerimiento</button>}
      </div>}
    </div>
    {error ? <p role="alert" tabIndex={-1} ref={issue} className="error">{error}</p> :
      (!rows || busy) && <p aria-live="polite">Consultando datos…</p>}
    {rows?.length === 0 && <div className="draft-empty">
      <p>Aún no hay borradores en tu ámbito.</p>
    </div>}
    {!!rows?.length && <div className="toolbar draft-search">
      <div className="request-search">
        <SymbolIcon name="search" />
        <input ref={searchInput} type="search" aria-label="Buscar borradores" placeholder="Departamento, fecha, ejercicio o ID" aria-describedby="draft-scope"
          value={query} onChange={e => search(e.target.value)} />
      </div>
      <SaveQuery name="búsqueda de borradores" draft={copy} fields={{ texto: query }} />
      <span aria-live="polite">{filtered?.length} de {rows.length}</span>
      <small hidden id="draft-scope">Por departamento, fecha, ejercicio o ID</small>
    </div>}
    {!!rows?.length && !filtered?.length && <p>Sin coincidencias. <button className="link"
      onClick={() => { searchInput.current?.focus(); search(""); }}>Limpiar búsqueda</button></p>}
    {filtered?.map(row => <article key={row.requerimientoId} className="draft-row">
      <div>
        <strong>{requestContext(row)}</strong>
        <small>Solicitud {shortKey(row.requerimientoId)}. Revisión {row.revision}</small>
        <HeaderRefs row={row} />
      </div>
      <div className="draft-amount">
        <small>{lineCount(row.numeroLineas)}</small><small>Total anual</small>
        <strong>{row.montoAnual} {row.moneda}</strong>
      </div>
      <div className="draft-buttons">
        <button disabled={busy} onClick={() => view({ id: row.requerimientoId })}>Detalle trimestral</button>
        {writer ? <button disabled={busy} onClick={() => edit(row.requerimientoId)}>Abrir borrador</button>
          : <details><summary>Ver cabecera</summary><dl>{editable.map(field => <div key={field}>
            <dt>{labels[field]}</dt><dd>{caption(row, field)}</dd>
          </div>)}</dl></details>}
      </div>
    </article>)}
    <div className="actions draft-footer">
      <button className="link" disabled={busy} onClick={refreshAccess}>Actualizar acceso</button>
      <button disabled={busy || !rows && !error} onClick={reload}><SymbolIcon name="refresh" />{error ? "Reintentar consulta" : "Actualizar lista"}</button>
    </div>
  </section></>;
}
