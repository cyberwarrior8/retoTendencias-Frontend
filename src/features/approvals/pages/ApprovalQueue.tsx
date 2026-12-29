import { SaveQuery, useFormDraft } from "../../../shared/ui/FormDraft";
import { requestContext, shortKey, titleOf } from "../../../shared/references";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { RequestRefs } from "../../../shared/ui/References";
import { useFiscalRefresh } from "../../periods";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePortal } from "../../../shared/auth/context";
import { Pager } from "../../../shared/ui";
import { reviewStates } from "../../requisitions";
import { approvals, type Entry, type Receipt } from "../api/approvals";
import { DecisionPanel } from "../components/DecisionPanel";
import { allowed, stage } from "../model/decisions";
import { choices, criteria, matches, reconcile, type Criteria } from "../model/filters";
import "./approvals.css";

type Props = { refreshAccess: () => void; warn: (message: string | null) => void };

export function ApprovalQueue({ refreshAccess, warn }: Props) {
  const { session, api } = usePortal();
  const queue = stage(session);
  const [lifetime] = useState(() => new AbortController());
  const service = useMemo(() => approvals(api, session, lifetime.signal), [api, session, lifetime]);
  const [rows, show] = useState<Entry[]>();
  const [opened, open] = useState<Entry>();
  const [receipt, confirm] = useState<Receipt>();
  const [error, fail] = useState(false);
  const [page, select] = useState(1);
  const copy = useFormDraft(["consulta", "bandeja"]);
  const [filter, setFilter] = useState(() => criteria(copy.saved));
  const institution = session.departamentoId === null;
  const options = useMemo(() => choices(rows ?? [], filter.anio, institution), [rows, filter.anio, institution]);
  const search = useRef<HTMLInputElement>(null);
  function change(values: Partial<Criteria>) {
    setFilter(previous => ({ ...previous, ...values }));
    select(1);
  }
  const [attempt, refresh] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const size = 12;

  const verify = useCallback(async () => {
    const same = await service.verify();
    if (!same && !lifetime.signal.aborted) refreshAccess();
    return same && !lifetime.signal.aborted;
  }, [service, lifetime, refreshAccess]);

  // Las lecturas automáticas y la reconciliación tras un conflicto actualizan la misma bandeja.
  const sequence = useRef(0);
  const readQueue = useCallback(async () => {
    const request = ++sequence.current;
    try {
      const list = await service.queue();
      if (sequence.current === request) {
        show(list);
        setFilter(current => reconcile(list, current, institution));
        fail(false);
      }
      return list;
    } catch (error) {
      if (sequence.current === request) fail(true);
      throw error;
    }
  }, [service, institution]);

  const [tick, check] = useState(0);
  useFiscalRefresh(() => check(n => n + 1));
  useEffect(() => () => lifetime.abort(), [lifetime]);
  useEffect(() => {
    if (!queue) return;
    let active = true;
    async function load() {
      if (!await verify() || !active) return;
      await readQueue().catch(() => { /* readQueue ya notificó el último error vigente. */ });
    }
    load().catch(() => { if (active) fail(true); });
    return () => { active = false; };
  }, [attempt, readQueue, verify, queue?.state, tick]);

  useEffect(() => { if (attempt) heading.current?.focus(); }, [attempt]);
  if (!queue) return <p role="alert">Tu perfil no admite la consulta de aprobaciones.</p>;

  function reload(result?: Receipt) {
    sequence.current++;
    open(undefined);
    confirm(result);
    show(undefined);
    select(1);
    fail(false);
    refresh(n => n + 1);
  }

  const current = opened && !error ? rows?.find(row => row.requerimientoId === opened.requerimientoId &&
    row.revisionActual === opened.revisionActual) : undefined;
  if (opened) return <DecisionPanel entry={opened} current={current} readQueue={readQueue}
    service={service} verify={verify} warn={warn} close={reload} />;

  const matching = rows?.filter(row => matches(row, filter));
  const pages = Math.ceil((matching?.length ?? 0) / size);
  const visiblePage = Math.min(page, Math.max(1, pages));
  const busy = !rows && !error;

  return <section className="surface approval-list">
    <div className="toolbar">
      <h2 tabIndex={-1} ref={heading}>{queue.title}</h2>
      <button disabled={busy} onClick={() => reload(receipt)}>{error ? "Reintentar consulta" : "Actualizar bandeja"}</button>
    </div>
    {receipt && <div className="decision-result" role="status">
      <strong>{reviewStates[receipt.estado]}. Revisión {receipt.revisionActual} por {receipt.montoAnual} {receipt.moneda}</strong>
      <small>Solicitud {shortKey(receipt.requerimientoId)}</small>
      <RequestRefs row={receipt} extra={{ Operación: receipt.referenciaOperacion }} />
      {receipt.accion === "AprobarPresupuesto" && <span>Reserva confirmada en los techos aplicables.</span>}
    </div>}
    <div className="approval-filters">
      <div>
        <strong>{session.departamentoId ? titleOf(session.departamento, "Departamento " + session.departamentoId) : session.institucion}</strong>
        {!allowed(session).length && <small>Solo consulta</small>}
      </div>
      <div className="query-field">
        <input type="search" ref={search} aria-label="Buscar por ID, año, periodo o departamento" placeholder="Buscar solicitud"
          value={filter.texto} onChange={e => change({ texto: e.target.value })} disabled={busy} />
        <SaveQuery name="búsqueda de aprobaciones" draft={copy} fields={filter} disabled={busy} />
      </div>
      <div className="approval-selectors">
        <label>Ejercicio fiscal
          <WrappedSelect value={filter.anio} disabled={busy || !options.years.length}
            onChange={e => change({ anio: e.target.value, periodo: "" })}>
            <option value="">Todos los ejercicios</option>
            {options.years.map(year => <option key={year} value={year}>{year}</option>)}
          </WrappedSelect>
        </label>
        <label>Periodo
          <WrappedSelect value={filter.periodo} disabled={busy || !options.periods.length}
            onChange={e => change({ periodo: e.target.value })}>
            <option value="">Todos los periodos</option>
            {options.periods.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </WrappedSelect>
        </label>
        {!!options.departments.length && <label>Departamento
          <WrappedSelect value={filter.departamento} disabled={busy}
            onChange={e => change({ departamento: e.target.value })}>
            <option value="">Todos los departamentos</option>
            {options.departments.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </WrappedSelect>
        </label>}
        <button className="link" disabled={busy || !Object.values(filter).some(Boolean)} onClick={() => {
          change(criteria());
          search.current?.focus();
        }}>Limpiar filtros</button>
      </div>
    </div>
    {busy && <p aria-live="polite">Consultando solicitudes…</p>}
    {error && <p className="error" role="alert">No se pudo actualizar la bandeja. Vuelve a consultar la lista.</p>}
    {matching && <p aria-live="polite">{!rows?.length ? "No hay solicitudes pendientes en tu ámbito."
      : !matching.length ? "No hay coincidencias. Prueba otra búsqueda."
      : matching.length === 1 ? "1 solicitud pendiente" : matching.length + " solicitudes pendientes"}</p>}
    {matching?.slice((visiblePage - 1) * size, visiblePage * size).map(row =>
      <article key={row.requerimientoId} className="approval-entry">
        <div>
          <strong>{requestContext(row)}</strong>
          {row.estadoPeriodo !== "abierto" && <small>Periodo {row.estadoPeriodo}. Solo consulta.</small>}
          <small>{reviewStates[row.estado]}. Revisión {row.revisionActual}, solicitud {shortKey(row.requerimientoId)}</small>
          <RequestRefs row={row} />
        </div>
        <div className="approval-amount">
          <strong>{row.montoAnual} {row.moneda}</strong>
          <small>{row.numeroLineas} {row.numeroLineas === 1 ? "línea" : "líneas"}</small>
        </div>
        {session.rol !== "consultor" &&
          <button onClick={() => open(row)} aria-label={"Revisar solicitud " + row.requerimientoId}>Revisar solicitud</button>}
      </article>)}
    {pages > 1 && <Pager page={visiblePage} total={pages} change={select} />}
    <div className="actions">
      <button disabled={busy} onClick={refreshAccess}>Actualizar acceso</button>
    </div>
  </section>;
}
