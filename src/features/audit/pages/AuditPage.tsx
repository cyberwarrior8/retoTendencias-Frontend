import { SaveQuery, useFormDraft } from "../../../shared/ui/FormDraft";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePortal } from "../../../shared/auth/context";
import { audit, problem, type Entry, type Page } from "../api/audit";
import { EventDetail } from "../components/EventDetail";
import { initial, validate, type FilterKey, type Filters, type Issue } from "../model/filters";
import "./audit.css";

type Results = { filters: Filters; pages: Page[]; position: number };
type Job = { filters: Filters } | { results: Results; target: number } | { open: Entry };
const labels: Record<FilterKey, string> = {
  actor: "Actor", accion: "Acción", desde: "Desde (incluido)", hasta: "Hasta (excluido)", limite: "Eventos por página",
};

export function AuditPage({ refreshAccess }: { refreshAccess: () => void }) {
  const { api, session } = usePortal();
  const [lifetime] = useState(() => new AbortController());
  const service = useMemo(() => audit(api, session, lifetime.signal), [api, session, lifetime]);
  const copy = useFormDraft(["consulta", "auditoria"]);
  const [draft, edit] = useState(() => ({
    actor: copy.saved?.actor ?? "", accion: copy.saved?.accion ?? "",
    desde: copy.saved?.desde ?? "", hasta: copy.saved?.hasta ?? "", limite: copy.saved?.limite ?? initial.limite,
  }));
  const [results, show] = useState<Results>();
  const [selected, select] = useState<Entry>();
  const [job, schedule] = useState<Job>({ filters: initial });
  const [running, busy] = useState(true);
  const [issue, fail] = useState<Issue>();
  const [retry, setRetry] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const page = results?.pages[results.position];
  const dirty = results && (Object.keys(initial) as FilterKey[]).some(key => draft[key] !== results.filters[key]);

  useEffect(() => () => lifetime.abort(), [lifetime]);
  useEffect(() => {
    if (!running) return;
    let active = true;
    async function load() {
      const current = await service.verify();
      if (!active) return;
      if (!current) {
        show(undefined);
        select(undefined);
        refreshAccess();
        return;
      }
      // Una recuperación pendiente puede mantener la sesión, pero suspender la lectura de la bitácora.
      if ("open" in job || ("results" in job && job.results.pages[job.target])) {
        await service.list({ ...initial, limite: "1" });
        if (!active) return;
      }
      if ("open" in job) {
        select(job.open);
        return;
      }
      if ("filters" in job) {
        const first = await service.list(job.filters);
        if (active) show({ filters: job.filters, pages: [first], position: 0 });
        return;
      }
      const { filters, pages } = job.results;
      // Volver recorre las páginas ya leídas en esta sesión, incluso si llegaron eventos nuevos.
      const saved = pages[job.target];
      const next = saved ? pages : [...pages, await service.list(filters, pages.at(-1))];
      if (active) show({ filters, pages: next, position: job.target });
    }
    load().catch(error => {
      if (active) { fail(problem(error)); setRetry(true); }
    }).finally(() => { if (active) busy(false); });
    return () => { active = false; };
  }, [service, refreshAccess, job, running]);

  useEffect(() => {
    if (running) return;
    const control = issue?.field && form.current?.elements.namedItem(issue.field);
    if (control instanceof HTMLElement) control.focus();
    else if (issue) alert.current?.focus();
  }, [issue, running]);
  useEffect(() => { if (results) heading.current?.focus(); }, [results]);

  function request(next: Job) {
    if (running) return;
    setRetry(false);
    fail(undefined);
    schedule(next);
    busy(true);
  }

  function search(value: Filters) {
    const issue = validate(value);
    if (issue) { fail(issue); setRetry(false); return; }
    request({ filters: value });
  }

  function replace(value: Filters) {
    edit(value);
    fail(undefined);
    setRetry(false);
  }

  function field(name: FilterKey, hint?: string) {
    const invalid = name === issue?.field;
    const time = name === "desde" || name === "hasta";
    return <label>{labels[name]}
      <input name={name} value={draft[name]} placeholder={hint} inputMode={name === "limite" ? "numeric" : undefined}
        autoComplete="off" spellCheck={false} aria-invalid={invalid}
        aria-describedby={invalid ? "audit-error" : time ? "audit-time" : undefined}
        onChange={event => replace({ ...draft, [name]: event.target.value })} />
    </label>;
  }

  return <div className="audit">
    <form className="surface" ref={form} onSubmit={e => { e.preventDefault(); search(draft); }}>
      <div className="toolbar">
        <h2>Filtros</h2><span>Ámbito institucional de {session.institucion}</span>
      </div>
      <fieldset disabled={running}>
        {field("actor", "Identificador exacto")}
        {field("accion", "Ej. AprobarArea")}
        {field("desde", "2026-03-01T00:00:00-04:00")}
        {field("hasta", "2026-04-01T04:00:00Z")}
      </fieldset>
      <small hidden id="audit-time">Fecha y hora ISO 8601 con zona. Se admiten hasta seis decimales en los segundos.
        Usa Z para UTC o un desplazamiento como -04:00.</small>
      <div className="audit-controls">
        <fieldset disabled={running}>{field("limite")}</fieldset>
        <div className="actions">
          {dirty && <button type="button" disabled={running} onClick={() => replace(results.filters)}>Deshacer cambios</button>}
          <button type="button" disabled={running} onClick={() => { replace(initial); search(initial); }}>Restablecer</button>
          <SaveQuery name="filtros de auditoría" draft={copy} fields={draft} disabled={running} />
          <button className="primary" disabled={running}>Aplicar filtros</button>
        </div>
      </div>
    </form>
    {issue && <div className="surface audit-retry">
      <p tabIndex={-1} className="error" role="alert" ref={alert} id="audit-error">{issue.message}</p>
      {retry && <button onClick={() => request(job)}>Reintentar consulta</button>}
    </div>}
    <section className="surface">
      <div className="toolbar">
        <h2 ref={heading} tabIndex={-1}>Eventos confirmados</h2>
        <span>Del más reciente al más antiguo en UTC</span>
      </div>
      <p role="status">{running ? "Consultando la bitácora…" : !page || !results ? "Sin consulta disponible." :
        dirty ? "Los filtros cambiaron. Aplica o deshaz los cambios para continuar." :
        !page.rows.length ? "No hay eventos con estos filtros." :
        "Página " + (results.position + 1) + " con " + page.rows.length + (page.rows.length === 1 ? " evento" : " eventos")}</p>
      {results && page && !dirty && <>
        {page.rows.map(row => <article key={row.eventoId}>
          <div>
            <strong>{row.accion}</strong>
            <small>{row.entidad} {row.clave}</small><small>Revisión {row.revision}</small>
            <small>Actor {row.actor}</small>
          </div>
          <div><time dateTime={row.instante}>{row.utc}</time><small>Evento {row.eventoId}</small></div>
          <button aria-label={"Ver detalle del evento " + row.eventoId} aria-disabled={running}
            onClick={() => request({ open: row })}>Ver detalle</button>
        </article>)}
        {(page.next || results.position > 0) && <div className="actions">
          <button disabled={running || !results.position} onClick={() => request({ results, target: results.position - 1 })}>
            Página anterior
          </button>
          <button disabled={running || !page.next} onClick={() => request({ results, target: results.position + 1 })}>
            Página siguiente
          </button>
        </div>}
      </>}
    </section>
    {selected && <EventDetail event={selected} close={() => select(undefined)} />}
  </div>;
}
