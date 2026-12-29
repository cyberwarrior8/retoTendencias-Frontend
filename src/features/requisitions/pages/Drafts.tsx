import { SaveQuery, useFormDraft } from "../../../shared/ui/FormDraft";
import { matchesRequest, requestContext, shortKey, titleOf } from "../../../shared/references";
import { RequestRefs } from "../../../shared/ui/References";
import { SymbolIcon } from "../../../shared/ui/Symbol";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { readSession, sameAccess } from "../../../shared/api/contract/session";
import { usePortal } from "../../../shared/auth/context";
import { canWrite, headers, type Header, type Options } from "../api/headers";
import { canViewQueue, detailService } from "../api/lines";
import { canFollow, type Ticket } from "../api/corrections";
import { Corrections } from "../components/Corrections";
import { HeaderEditor } from "../components/HeaderEditor";
import { LineEditor } from "../components/LineEditor";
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
  const [selected, view] = useState<{ id: string } | { history: Ticket }>();
  const [queue, setQueue] = useState(false);
  const reviewing = queue && canViewQueue(session);
  const [opened, open] = useState<{ options: Options; row?: Header }>();
  const [rows, show] = useState<(Header | Ticket)[]>();
  const searchInput = useRef<HTMLInputElement>(null);
  const draftsCopy = useFormDraft(["consulta", "borradores"]);
  const reviewCopy = useFormDraft(["consulta", "en-revision"]);
  const copy = reviewing ? reviewCopy : draftsCopy;
  const [draftQuery, searchDrafts] = useState(draftsCopy.saved?.texto ?? "");
  const [reviewQuery, searchQueue] = useState(reviewCopy.saved?.texto ?? "");
  const query = reviewing ? reviewQuery : draftQuery;
  const search = reviewing ? searchQueue : searchDrafts;
  const listName = reviewing ? "envíos en revisión" : "borradores";
  const filtered = rows?.filter(row => matchesRequest(row, query));
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [request, refresh] = useState(0);
  const heading = useRef<HTMLDivElement>(null);
  const issue = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!await verify() || !active) return;
      const list = reviewing ? await details.queue() : await service.list();
      if (active) show(list);
    }
    load().catch(() => { if (active) fail("No se pudo consultar la lista. Vuelve a intentarlo."); });
    return () => { active = false; };
  }, [request, reviewing, service, details, verify]);
  useEffect(() => {
    if (error) issue.current?.focus();
    else if (request > 0 && rows && document.activeElement === document.body)
      (heading.current?.querySelector<HTMLButtonElement>("[aria-pressed=true]") ?? heading.current)?.focus();
  }, [request, rows, error]);

  function reload() {
    view(undefined);
    open(undefined);
    fail("");
    show(undefined);
    refresh(n => n + 1);
  }
  function switchList(next: boolean) {
    if (next === reviewing) return;
    setQueue(next);
    reload();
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
  if (selected && "history" in selected)
    return <Corrections verify={verify} warn={warn} lifetime={lifetime.signal}
      returnToQueue={selected.history} close={reload} />;
  if (selected) return <LineEditor {...nav} id={selected.id} warn={warn} queue={() => {
    // Una búsqueda anterior no debe ocultar la solicitud recién enviada.
    searchQueue("");
    switchList(true);
  }} />;
  if (opened) return <HeaderEditor options={opened.options} opened={opened.row} service={service} period={period}
    warn={warn} close={reload} showDetail={id => view({ id })} />;
  return <>{rows && !reviewing && children}<section className="surface draft-list">
    <div className="toolbar">
      <div className="draft-heading" ref={heading} tabIndex={-1}>
        {canViewQueue(session) ? <div className="draft-views" role="group" aria-label="Estado de mis requerimientos">
          <button aria-pressed={!reviewing} disabled={busy} onClick={() => switchList(false)}>Borradores</button>
          <button aria-pressed={reviewing} disabled={busy} onClick={() => switchList(true)}>En revisión</button>
        </div> : <h2>Borradores</h2>}
        <small>{writer ? titleOf(session.departamento, "Mi departamento") : "Solo consulta"}</small>
      </div>
      {rows && writer && !reviewing &&
        <button className="primary" disabled={busy} onClick={() => edit()}><SymbolIcon name="plus" />Nuevo requerimiento</button>}
    </div>
    {error ? <p role="alert" tabIndex={-1} ref={issue} className="error">{error}</p> :
      (!rows || busy) && <p aria-live="polite">Consultando datos…</p>}
    {rows?.length === 0 && <div className="draft-empty">
      <p>{reviewing ? "No hay envíos en revisión en tu ámbito." : "Aún no hay borradores en tu ámbito."}</p>
    </div>}
    {!!rows?.length && <div className="toolbar draft-search">
      <div className="request-search">
        <SymbolIcon name="search" />
        <input ref={searchInput} type="search" aria-label={"Buscar " + listName} placeholder="Ej. 2027" aria-describedby="draft-scope"
          value={query} onChange={e => search(e.target.value)} />
      </div>
      <SaveQuery key={listName} name={"búsqueda de " + listName} draft={copy} fields={{ texto: query }} />
      <span aria-live="polite">{filtered?.length} de {rows.length}</span>
      <small hidden id="draft-scope">Por departamento, fecha, ejercicio o ID</small>
    </div>}
    {!!rows?.length && !filtered?.length && <p>Sin coincidencias. <button className="link"
      onClick={() => { searchInput.current?.focus(); search(""); }}>Limpiar búsqueda</button></p>}
    {filtered?.map(row => <article key={row.requerimientoId} className="draft-row">
      <div>
        <strong>{requestContext(row)}</strong>
        <small>Solicitud {shortKey(row.requerimientoId)}. Revisión {"revisionActual" in row ? row.revisionActual : row.revision}</small>
        {"revisionActual" in row ? <RequestRefs row={row} /> : <HeaderRefs row={row} />}
      </div>
      <div className="draft-amount">
        <small>{lineCount(Number(row.numeroLineas))}</small><small>Total anual</small>
        <strong>{row.montoAnual} {row.moneda}</strong>
      </div>
      {"revisionActual" in row ? canFollow(session) && <div className="draft-buttons">
        <button onClick={() => view({ history: row })}>Ver solicitud</button>
      </div> : <div className="draft-buttons">
        <button disabled={busy} onClick={() => view({ id: row.requerimientoId })}>Detalle trimestral</button>
        {writer ? <button disabled={busy} onClick={() => edit(row.requerimientoId)}>Abrir borrador</button>
          : <details><summary>Ver cabecera</summary><dl>{editable.map(field => <div key={field}>
            <dt>{labels[field]}</dt><dd>{caption(row, field)}</dd>
          </div>)}</dl></details>}
      </div>}
    </article>)}
    <div className="actions draft-footer">
      <button className="link" disabled={busy} onClick={refreshAccess}>Actualizar acceso</button>
      <button disabled={busy || !rows && !error} onClick={reload}><SymbolIcon name="refresh" />{error ? "Reintentar consulta" : reviewing ? "Actualizar envíos" : "Actualizar lista"}</button>
    </div>
  </section></>;
}
