import { SaveForLater, useFormDraft, useFormReader, useLastForm } from "../../../shared/ui/FormDraft";
import { References } from "../../../shared/ui/References";
import { useFiscalRefresh } from "../model/useFiscalRefresh";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { useEffect, useMemo, useRef, useState } from "react";
import { readSession } from "../../../shared/api/contract/session";
import { usePortal } from "../../../shared/auth/context";
import { Badge, Dialog, type StatusTone } from "../../../shared/ui";
import { calendar, canAdminister, type Action, type Dates, type Period, type Year } from "../api/periods";
import { PeriodForm } from "../components/PeriodForm";
import { availability, difference, effects, interval, labels, problem, stateNames, validate, type Failure } from "../model/periods";
import "./periods.css";

type Props = {
  selection?: Period;
  update: (period: Period) => void;
  refreshAccess: () => void;
};
type Schedule = { years: Year[]; year?: Year; rows: Period[] };
type Request = { id?: string; previous?: Period[]; saved?: Period };
const blank = { desde: "", hasta: "" };

const statusTone: Record<keyof typeof stateNames, StatusTone> = {
  programado: "pending", abierto: "positive", suspendido: "attention", cerrado: "blocked",
};

export function Periods({ selection, update, refreshAccess }: Props) {
  const { api, session } = usePortal();
  const [lifetime] = useState(() => new AbortController());
  const service = useMemo(() => calendar(api, session, lifetime.signal), [api, session, lifetime]);
  const [schedule, setSchedule] = useState<Schedule>();
  const recent = useLastForm(["periodo"]);
  const [request, reload] = useState<Request>({ id: selection?.ejercicioId ?? recent?.ejercicioId });
  const [drafts, setDrafts] = useState<Record<string, Dates>>({});
  const [pending, confirm] = useState<{ period: Period; action: Action }>();
  const [reason, explain] = useState("");
  const read = useFormReader();
  const [busy, setBusy] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [issue, setIssue] = useState<Failure>();
  const [notice, report] = useState("");
  const status = useRef<HTMLParagraphElement>(null);
  const year = schedule?.year;
  const admin = canAdminister(session);
  const validAction = !pending || schedule?.rows.some(row => row.periodoId === pending.period.periodoId &&
    row.revision === pending.period.revision && row.acciones.includes(pending.action));
  const periodCopy = useFormDraft(["periodo", year?.ejercicioId]);
  const reasonCopy = useFormDraft(["motivo-periodo", pending?.action, pending?.period.periodoId], pending?.period.revision);
  const dates = year ? drafts[year.ejercicioId] ?? blank : blank;

  useEffect(() => () => lifetime.abort(), [lifetime]);
  useEffect(() => {
    let current = true;
    async function load() {
      const latest = await api("sesion", value => readSession(value, session.sujeto), {
        signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(15_000)]),
      });
      if (!current) return;
      if (latest.tenantId !== session.tenantId || latest.departamentoId !== session.departamentoId ||
          latest.rol !== session.rol || latest.permisos.length !== session.permisos.length ||
          latest.permisos.some(p => !session.permisos.includes(p))) {
        refreshAccess();
        return;
      }
      const years = await service.years();
      const chosen = years.find(y => y.ejercicioId === request.id) ?? years[0];
      const rows = chosen ? await service.periods(chosen) : [];
      if (!current) return;
      const saved = request.saved;
      if (saved) {
        const actual = rows.find(row => row.periodoId === saved.periodoId);
        if (!actual || BigInt(actual.revision) < BigInt(saved.revision)) throw new Error("Consulta desactualizada");
        report(difference(saved, actual) || "Cambio confirmado. " + interval(actual) + ". " + stateNames[actual.estado] + ".");
      } else if (request.previous) {
        const before = new Map(request.previous.map(row => [row.periodoId, row]));
        const changed = rows.find(row => before.has(row.periodoId) && difference(before.get(row.periodoId)!, row));
        if (changed) report(interval(changed) + ". " + difference(before.get(changed.periodoId)!, changed));
      }
      const context = rows.find(row => row.periodoId === selection?.periodoId);
      if (context) update(context);
      if (chosen && admin) {
        const id = chosen.ejercicioId;
        const fields = read(["periodo", id]);
        if (fields) setDrafts(prev => prev[id] ? prev : {
          ...prev, [id]: { desde: fields.desde ?? "", hasta: fields.hasta ?? "" },
        });
      }
      setSchedule({ years, year: chosen, rows });
      setBusy(false);
    }
    load().catch(() => {
      if (!current) return;
      setUnavailable(true);
      setBusy(false);
    });
    return () => { current = false; };
  }, [api, session, service, request, lifetime, selection?.periodoId, update, refreshAccess, admin, read]);

  useEffect(() => {
    if (!busy && (unavailable || !issue?.field)) status.current?.focus();
  }, [busy, issue, notice, unavailable]);

  function refresh(next: Request, failure?: Failure) {
    setUnavailable(false);
    setIssue(failure);
    report("");
    setBusy(true);
    reload(next);
  }

  useFiscalRefresh(() => {
    if (!schedule || unavailable) return;
    setBusy(true);
    reload({ id: year?.ejercicioId, previous: schedule.rows });
  }, busy);

  function change(input: Dates) {
    if (!year) return;
    setDrafts({ ...drafts, [year.ejercicioId]: input });
    setIssue(undefined);
  }

  async function submit() {
    if (busy || unavailable || !year || !admin || !validAction) return;
    if (!pending) {
      const invalid = validate(year, dates);
      if (invalid) return setIssue(invalid);
    }
    setBusy(true);
    setIssue(undefined);
    report("");
    try {
      const saved = pending ? await service.change(pending.period, pending.action, reason) : await service.create(year, dates);
      if (pending) reasonCopy.forget();
      else {
        periodCopy.forget();
        change(blank);
      }
      confirm(undefined);
      refresh({ id: year.ejercicioId, saved });
    } catch (error) {
      const failure = problem(error);
      if (failure.reload) refresh({ id: year.ejercicioId, previous: pending ? [pending.period] : schedule?.rows }, failure);
      else { setIssue(failure); setBusy(false); }
    }
  }

  const unsaved = Object.entries(drafts).some(([id, current]) => {
    const saved = read(["periodo", id]);
    return current.desde !== (saved?.desde ?? "") || current.hasta !== (saved?.hasta ?? "");
  });
  if (unavailable && (!pending || !schedule)) return <section className="surface" data-unsaved={unsaved}>
    <p className="error" role="alert" tabIndex={-1} ref={status}>
      {issue?.field && <>{issue.message}{" "}</>}
      {request.saved ? "El servidor recibió el cambio. " : ""}No se pudo actualizar el calendario. Consulta el estado antes de continuar.
    </p>
    <button onClick={() => refresh({ ...request }, issue)}>Reintentar consulta</button>
  </section>;
  if (!schedule) return <p role="status" data-unsaved={unsaved}>Consultando el calendario…</p>;

  return <section className="surface periods" data-unsaved={unsaved}>
    <div className="toolbar">
      <h2>Calendario PACC</h2>
      <button disabled={busy} onClick={() => refresh({ id: year?.ejercicioId, previous: schedule.rows })}>Actualizar</button>
    </div>
    {!year ? <p>No hay ejercicios disponibles en tu institución.</p> : <>
      <div className="year-info">
        <label>Ejercicio fiscal
          <WrappedSelect disabled={busy} value={year.ejercicioId} onChange={event => refresh({ id: event.target.value })}>
            {schedule.years.map(item => <option value={item.ejercicioId} key={item.ejercicioId}>
              {item.anio} {item.moneda}
            </option>)}
          </WrappedSelect>
        </label>
        <small>Zona fiscal America/Santo_Domingo</small>
      </div>
      {admin ? <PeriodForm copy={periodCopy} year={year} dates={dates} busy={busy} issue={issue} change={change} create={submit} />
        : <p>Solo consulta. La administración de periodos requiere permiso institucional.</p>}
      {busy && <p role="status">Actualizando el calendario…</p>}
      {issue && <p id="period-problem" className="error" role="alert" tabIndex={-1} ref={status}>{issue.message}</p>}
      {notice && <p role="status" tabIndex={-1} ref={issue ? undefined : status}>{notice}</p>}
      {!schedule.rows.length && <p>Aún no hay periodos en este ejercicio.</p>}
      {schedule.rows.map(row => (
        <article className="period-row" key={row.periodoId} aria-label={interval(row)}>
          <div>
            <h3>{interval(row)}</h3>
            <small>Revisión {row.revision}</small>
            <References values={{ Periodo: row.periodoId }} />
          </div>
          <div>
            <Badge tone={statusTone[row.estado]}>{stateNames[row.estado]}</Badge>
            <small>{availability(row)}</small>
          </div>
          <div className="actions">
            {row.acciones.map(action => <button key={action} disabled={busy}
              className={action === "suspender" ? "danger" : ""}
              onClick={() => {
                setIssue(undefined);
                explain(read(["motivo-periodo", action, row.periodoId], row.revision)?.motivo ?? "");
                confirm({ action, period: row });
              }}>{labels[action]}</button>)}
            {session.permisos.includes("requerimientos.consultar") && <button disabled={busy}
              onClick={() => { update(row); location.hash = "#requerimientos"; }}>Ver en requerimientos</button>}
          </div>
        </article>
      ))}
    </>}
    {pending && <Dialog title={labels[pending.action] + " periodo"} close={() => { if (!busy) confirm(undefined); }}>
      <p><strong>{interval(pending.period)}</strong>. Revisión {pending.period.revision}</p>
      <p>{effects[pending.action]}</p>
      {unavailable ? <>
        <p role="alert">No se pudo comprobar el estado. Se conserva el motivo.</p>
        <button disabled={busy} onClick={() => refresh({ ...request }, issue)}>Reintentar consulta</button>
      </> : !validAction ? <p role="alert">El periodo cambió. Esta acción ya no está disponible. Se conserva el motivo.</p>
        : issue && <p role="alert">{issue.message}</p>}
      <label>Motivo del cambio
        <textarea required rows={3} maxLength={500} placeholder="Explica el motivo (máx. 500 caracteres)" value={reason} disabled={busy}
          onChange={event => explain(event.target.value)} />
      </label>
      <small>El motivo quedará en la auditoría.</small>
      <div className="actions">
        <button disabled={busy} onClick={() => confirm(undefined)}>Cancelar</button>
        {validAction && !unavailable && <SaveForLater draft={reasonCopy} fields={{ motivo: reason }}
          disabled={busy} leave={() => confirm(undefined)} />}
        <button disabled={busy || unavailable || !validAction || !reason.trim()} className={pending.action === "suspender" ? "danger" : "primary"} onClick={submit}>{busy ? "Confirmando…" : "Confirmar"}</button>
      </div>
    </Dialog>}
  </section>;
}
