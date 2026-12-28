import { SaveQuery, useFormDraft, useFormReader } from "../../../shared/ui/FormDraft";
import { civilInterval } from "../../../shared/references";
import { References } from "../../../shared/ui/References";
import { useFiscalRefresh } from "../../periods";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "../../../shared/api/client";
import { usePortal } from "../../../shared/auth/context";
import { versions, refused, type Confirmed, type View } from "../api/versions";
import { PlanSnapshot } from "../components/PlanSnapshot";
import { VersionSummary } from "../components/VersionSummary";
import { PlanComparison } from "../components/PlanComparison";
import { PlanDialog } from "../components/PlanDialog";
import type { Differences } from "../model/differences";
import { actionFor, states, title, type Action, type Intent, type Period } from "../model/versions";
import "./consolidation.css";
import "./versions.css";

type Props = { refreshAccess: () => void; warn: (message: string | null) => void };
type Pending = { intent: Intent; missing?: boolean };

export function Versions({ refreshAccess, warn }: Props) {
  const { api, session } = usePortal();
  const [lifetime] = useState(() => new AbortController());
  const service = useMemo(() => versions(api, session, lifetime.signal), [api, session, lifetime]);
  const [periods, setPeriods] = useState<Period[]>([]);
  const [period, pick] = useState<Period>();
  const [view, show] = useState<View>();
  const [from, compareFrom] = useState("");
  const [diff, compare] = useState<Differences>();
  const [dialog, ask] = useState<Action>();
  const [pending, track] = useState<Pending>();
  const [confirmed, save] = useState<Confirmed>();
  const [conflict, reject] = useState<Intent>();
  const [busy, wait] = useState("Consultando periodos…");
  const [error, fail] = useState("");
  const notice = useRef<HTMLParagraphElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const result = useRef<HTMLDivElement>(null);
  const disabled = !!busy || !!pending;
  const action = view && actionFor(session, view.history, view.selected);
  const latest = view?.history.versiones[0];
  const copy = useFormDraft(["plan", view?.history.period.periodoId, view?.selected.versionId, action],
    JSON.stringify([view?.selected.revision, latest?.versionId, latest?.revision, view?.history.revisionPeriodo]));
  const read = useFormReader();
  const calendarCopy = useFormDraft(["consulta", "periodo-versiones"]);
  const comparisonCopy = useFormDraft(["consulta", "comparar", period?.periodoId, view?.selected.versionId]);
  const proposal = pending?.intent ?? conflict;

  useLayoutEffect(() => {
    warn(pending ? "Hay una operación pendiente. Conserva la referencia antes de salir. ¿Quieres salir?"
      : dialog ? "Se perderá tu propuesta de decisión. ¿Quieres salir?" : null);
    return () => warn(null);
  }, [pending, dialog, warn]);
  useEffect(() => {
    if (!busy && error) notice.current?.focus();
  }, [busy, error]);
  useEffect(() => { if (confirmed) result.current?.focus(); }, [confirmed]);

  function update(data?: View) {
    show(data);
    compare(undefined);
    const candidates = data?.history.versiones.filter(v => v !== data.selected) ?? [];
    const saved = data && read(["consulta", "comparar", data.history.period.periodoId, data.selected.versionId]);
    compareFrom(candidates.find(v => v.versionId === saved?.desde)?.versionId ?? candidates[0]?.versionId ?? "");
  }

  async function authorized() {
    const ok = await service.verify();
    if (!ok && !lifetime.signal.aborted) refreshAccess();
    return ok && !lifetime.signal.aborted;
  }

  async function load(target?: Period, version?: string, refresh = false) {
    wait("Consultando las versiones del periodo…");
    fail("");
    const background = refresh && !!version && version === view?.selected.versionId &&
      target?.periodoId === period?.periodoId;
    if (!background) update();
    if (!refresh) {
      save(undefined);
      reject(undefined);
    }
    try {
      if (!await authorized()) { update(); return; }
      const available = await service.periods();
      setPeriods(available);
      const saved = calendarCopy.saved;
      const next = target ? available.find(p => p.periodoId === target.periodoId)
        : available.find(p => p.periodoId === saved?.periodoId && p.ejercicioId === saved.ejercicioId &&
          p.moneda === saved.moneda) ?? available[0];
      pick(next);
      const latest = next && await service.load(next, version);
      if (background && latest && latest.history.versiones.some(v => v.versionId === from)) {
        show(latest);
      } else update(latest);
      if (target && !background) heading.current?.focus();
    } catch {
      update();
      fail("No se pudo verificar el historial y su publicación. Actualiza las versiones.");
    } finally { wait(""); }
  }

  useEffect(() => {
    void load();
    return () => lifetime.abort();
  }, [service]);

  useFiscalRefresh(() => {
    if (period) void load(period, view?.selected.versionId, true);
  }, disabled || !!dialog);

  async function differences() {
    const source = view?.history.versiones.find(v => v.versionId === from);
    if (!view || !source || disabled) return;
    fail("");
    save(undefined);
    compare(undefined);
    wait("Comparando aportes y grupos…");
    try {
      if (await authorized()) compare(await service.compare(view.history, source, view.selected));
    } catch { fail("No se pudo conciliar la comparación. Vuelve a intentarlo."); }
    finally { wait(""); }
  }

  async function finish(intent: Intent, receipt?: Confirmed, message = "") {
    track(undefined);
    save(receipt);
    if (receipt) copy.forget();
    else reject(intent);
    update();
    try {
      const latest = await service.load(intent.history.period);
      update(latest);
      if (receipt && latest.selected.versionId !== receipt.versionId)
        message = "Se creó otra versión después de tu operación. El historial muestra la última.";
    } catch {
      message += " No se pudo actualizar el historial. Actualiza las versiones antes de decidir.";
    }
    fail(message.trim());
  }

  async function submit(intent: Intent, lookup = false) {
    if (!view || busy) return;
    ask(undefined);
    save(undefined);
    reject(undefined);
    fail("");
    track({ intent });
    wait(lookup ? "Consultando el recibo…" : "Registrando la operación…");
    try {
      if (!await authorized()) return;
      if (!lookup) {
        try {
          const receipt = await service.execute(intent, view.content);
          await finish(intent, receipt);
          return;
        } catch (e) {
          const problem = refused(e);
          if (problem) { await finish(intent, undefined, problem); return; }
        }
      }
      // El POST puede haberse confirmado aunque su respuesta no llegara al portal.
      wait("Comprobando la referencia…");
      try {
        await finish(intent, await service.execute(intent, view.content, true));
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 404) throw e;
        const current = await service.load(intent.history.period, intent.selected.versionId);
        const latest = current.history.versiones[0];
        if (latest.versionId !== intent.latest.versionId || latest.revision !== intent.latest.revision ||
            current.history.revisionPeriodo !== intent.history.revisionPeriodo) {
          // Entre el primer GET y el historial pudo confirmarse nuestra propia operación.
          try { await finish(intent, await service.execute(intent, view.content, true)); }
          catch (second) {
            if (!(second instanceof ApiError) || second.status !== 404) throw second;
            await finish(intent, undefined, "Cambió la versión o el periodo y no hay recibo de esta operación.");
          }
        } else {
          update(current);
          track({ intent, missing: true });
          fail("Aún no hay recibo. Puedes consultar de nuevo o repetir la misma operación.");
        }
      }
    } catch {
      fail("No se pudo verificar el resultado. Consulta la referencia antes de continuar.");
    } finally { wait(""); }
  }

  return <div className="plan-workspace version-workspace">
    <section className="surface">
      <h2 ref={heading} tabIndex={-1}>Planes de {session.institucion}</h2>
      <div className="plan-filters">
        {periods.length > 0 && <label>Periodo del plan
          <WrappedSelect disabled={disabled} value={period?.periodoId ?? ""}
            onChange={e => void load(periods.find(p => p.periodoId === e.target.value))}>
            {!period && <option value="">Selecciona un periodo</option>}
            {periods.map(p => <option key={p.periodoId} value={p.periodoId}>
              {p.anio} {p.moneda} - {civilInterval(p)}
            </option>)}
          </WrappedSelect>
        </label>}
        {period && (periods.length > 1 || calendarCopy.saved) &&
          <SaveQuery name="periodo del plan" draft={calendarCopy} disabled={disabled}
            fields={{ periodoId: period.periodoId, ejercicioId: period.ejercicioId, moneda: period.moneda }} />}
        <button disabled={disabled} onClick={() => void load(period, undefined, true)}>Actualizar versiones</button>
      </div>
      {busy && <p role="status">{busy}</p>}
      {!busy && !error && !periods.length && <p>Aún no hay versiones consolidadas.</p>}
      {error && <p ref={notice} tabIndex={-1} role="alert">{error}</p>}
      {confirmed && <div ref={result} tabIndex={-1} role="status" className="version-confirmed">
        <strong>Operación confirmada. Versión {confirmed.versionId}. Revisión {confirmed.revision}</strong>
        <p>{states[confirmed.estado]} por {confirmed.total} {confirmed.moneda}</p>
        <References values={{ Operación: confirmed.referenciaOperacion }} />
      </div>}
      {proposal && <div className="version-event">
        <strong>{pending ? "Por verificar" : "Propuesta sin confirmar"}</strong><small>{title(proposal.action)}</small>
        <p>Versión {proposal.selected.versionId}. Revisión {proposal.selected.revision}</p>
        {proposal.data.motivo && <p className="plan-motive">{proposal.data.motivo}</p>}
        <small>Referencia {proposal.data.referenciaOperacion}</small>
        {pending && <div className="plan-buttons">
          <button disabled={!!busy} onClick={() => void submit(pending.intent, true)}>Consultar recibo</button>
          {pending.missing && <button disabled={!!busy} onClick={() => void submit(pending.intent)}>
            Reintentar la misma operación
          </button>}
        </div>}
      </div>}
      {view && <>
        <p>Ejercicio {view.history.period.anio}, periodo {view.history.estadoPeriodo} {civilInterval(view.history.period)}.
          {" "}Revisión {view.history.revisionPeriodo}. Instantes en UTC</p>
        <VersionSummary view={view} disabled={disabled} open={id => void load(period, id)} />
        {action && <button className="primary" disabled={disabled} onClick={() => ask(action)}>{title(action)}</button>}
        {from && <div className="plan-filters">
          <label>Comparar desde
            <WrappedSelect disabled={disabled} value={from} onChange={e => { compareFrom(e.target.value); compare(undefined); }}>
              {view.history.versiones.filter(v => v !== view.selected).map(v => <option key={v.versionId}
                value={v.versionId}>Versión {v.versionId} por {v.total} {v.moneda}</option>)}
            </WrappedSelect>
          </label>
          {(view.history.versiones.length > 2 || comparisonCopy.saved) &&
            <SaveQuery name="origen de comparación" draft={comparisonCopy} fields={{ desde: from }} disabled={disabled} />}
          <button disabled={disabled} onClick={differences}>Comparar con la versión {view.selected.versionId}</button>
        </div>}
        {diff && <PlanComparison comparison={diff} />}
      </>}
    </section>
    {view && <PlanSnapshot plan={view.content} period={view.history.period} />}
    {dialog && view && <PlanDialog copy={copy} view={view} action={dialog} close={() => ask(undefined)} send={value => void submit(value)} />}
  </div>;
}
