import { useFormDraft } from "../../../shared/ui/FormDraft";
import { savedFilters } from "../model/filterCopy";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePortal } from "../../../shared/auth/context";
import { forgetSelection, savedSelection, saveSelection } from "../../../shared/auth/reportSelection";
import { orderError, orders } from "../api/orders";
import { Downloads } from "../components/Downloads";
import { DimensionFilters, Documents, Totals } from "../components/OrderResults";
import { PanelFilters } from "../components/PanelFilters";
import { all, type Criteria, type Dimensions, type Report } from "../model/orders";
import { check, defaults, type Options } from "../model/panel";
import "./panel.css";
import "./orders.css";

type Request = { criteria: Criteria; currency: string; page: number };

export function Orders({ refreshAccess }: { refreshAccess: () => void }) {
  const { api, session } = usePortal();
  const service = useMemo(() => orders(api, session), [api, session]);
  const [options, setOptions] = useState<Options>();
  const copy = useFormDraft(["consulta", "reporte-compras"]);
  const [filters, setFilters] = useState<Criteria>();
  const [choices, setChoices] = useState<Dimensions>();
  const [report, display] = useState<Report>();
  const [busy, wait] = useState(true);
  const [error, fail] = useState("");
  const [remembered, remember] = useState(true);
  const retry = useRef<{ request?: Request; userAction: boolean }>({ userAction: false });
  const active = useRef<AbortController | null>(null);
  const notice = useRef<HTMLParagraphElement>(null);
  const results = useRef<HTMLHeadingElement>(null);
  const manual = useRef(false);

  async function load(request?: Request, userAction = true) {
    active.current?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    active.current = controller;
    manual.current = userAction;
    retry.current = { request, userAction };
    wait(true);
    fail("");
    display(undefined);
    try {
      if (!await service.verify(signal)) {
        if (!signal.aborted) refreshAccess();
        return;
      }
      const latest = await service.options(signal);
      if (signal.aborted) return;
      if (!latest.periodos.length) {
        setOptions(latest);
        setFilters(undefined);
        forgetSelection();
        return;
      }
      const fields = userAction ? undefined : copy.saved;
      const resumed = savedFilters(fields, latest, session.departamentoId);
      const initial = { ...defaults(latest, session.departamentoId), ...all };
      if (fields && !resumed) {
        setOptions(latest);
        setFilters(initial);
        fail("Los filtros guardados ya no están disponibles. Revisa la selección.");
        return;
      }
      const next = resumed ? { ...initial, periodoId: resumed.periodoId } : request?.criteria ?? initial;
      if (!resumed && request) check(latest.periodos.some(p => p.periodoId === next.periodoId && p.moneda === request.currency));
      const response = await service.list(latest, next, resumed ? 1 : request?.page ?? 1, signal);
      if (!await service.verify(signal)) {
        if (!signal.aborted) refreshAccess();
        return;
      }
      if (signal.aborted) return;
      const { criteria, page, period } = response;
      setOptions(latest);
      setChoices(response.choices);
      if (resumed && fields) {
        const proyectoId = response.choices.projects.find(p => p.id === fields.proyectoId)?.id ?? null;
        const partidaId = response.choices.accounts.find(p => p.id === fields.partidaId)?.id ?? null;
        setFilters({ ...resumed, proyectoId, partidaId, proveedor: fields.proveedor || null });
        if (fields.proyectoId && !proyectoId || fields.partidaId && !partidaId)
          fail("Una dimensión del reporte ya no está disponible. Revisa la selección.");
        return;
      }
      if (userAction) copy.forget();
      setFilters(criteria);
      display(response);
      remember(saveSelection(session, { criteria, currency: period.moneda, page }));
    } catch (e) {
      if (!signal.aborted) fail(orderError(e));
    } finally {
      if (!signal.aborted) wait(false);
    }
  }

  useLayoutEffect(() => {
    void load(savedSelection(session) as Request | undefined, false);
    return () => active.current?.abort();
  }, [service, session]);

  useEffect(() => {
    if (busy) return;
    if (error) notice.current?.focus();
    else if (report && manual.current) results.current?.focus();
  }, [busy, error, report]);

  function edit(next: Criteria) {
    if (filters?.periodoId !== next.periodoId) {
      next = { ...next, ...all };
      setChoices(undefined);
    }
    fail("");
    setFilters(next);
    display(undefined);
  }

  function restart() {
    copy.forget();
    forgetSelection();
    setFilters(undefined);
    setChoices(undefined);
    void load();
  }

  const selectionStatus = !filters ? "No hay periodos disponibles."
    : choices ? "Filtros modificados. Consulta para actualizar los documentos."
      : "Consulta el periodo para cargar sus proyectos, proveedores y partidas.";
  return <div className="report-panel">
    <div>
      <h2>{session.institucion}</h2>
      <small>{session.departamentoId ? "Departamento " + session.departamentoId : "Consulta institucional"}
        </small><small>El trimestre corresponde a la fecha del documento. Los proyectos provienen del plan y pueden compartir documentos.</small>
      {!remembered && <p role="alert">Falta espacio para recordar la selección al recargar esta pestaña.</p>}
    </div>
    {options && filters && <PanelFilters copy={copy} options={options} filters={filters} busy={busy}
      scoped={!!session.departamentoId} change={base => edit({ ...filters, ...base })}
      dimensions={<DimensionFilters value={filters} change={edit} choices={choices} busy={busy} />}
      apply={() => void load({ criteria: filters, page: 1,
        currency: options.periodos.find(p => p.periodoId === filters.periodoId)!.moneda })} />}
    <p role="status" aria-atomic="true" className="order-status">
      {busy ? "Consultando documentos y totales…" : !error && !report && selectionStatus}
    </p>
    {!busy && (error ? <div>
      <p role="alert" className="error" ref={notice} tabIndex={-1}>{error}</p>
      <div className="actions">
        <button onClick={restart}>Restablecer filtros</button>
        <button onClick={() => void load(retry.current.request, retry.current.userAction)}>Reintentar consulta</button>
      </div>
    </div> : !filters ? <div>
      <button onClick={restart}>Actualizar opciones</button>
    </div> : report && <>
      <h2 tabIndex={-1} ref={results}>Resultados de compras</h2>
      <Totals data={report} />
    </>)}
    <Downloads service={service} data={report} refreshAccess={refreshAccess} />
    {report && <Documents data={report} go={page => void load({
      page, criteria: report.criteria, currency: report.period.moneda,
    })} />}
  </div>;
}
