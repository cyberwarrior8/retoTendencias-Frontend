import { useFormDraft } from "../../../shared/ui/FormDraft";
import { savedFilters } from "../model/filterCopy";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePortal } from "../../../shared/auth/context";
import { reporting, reportError } from "../api/panel";
import { Results } from "../components/Indicators";
import { PanelFilters } from "../components/PanelFilters";
import { defaults, type Filters, type Options, type PanelData } from "../model/panel";
import "./panel.css";

export function Panel({ refreshAccess }: { refreshAccess: () => void }) {
  const { api, session } = usePortal();
  const service = useMemo(() => reporting(api, session), [api, session]);
  const [options, setOptions] = useState<Options>();
  const copy = useFormDraft(["consulta", "panel"]);
  const [filters, setFilters] = useState<Filters>();
  const [data, display] = useState<PanelData>();
  const [lastCut, remember] = useState<string>();
  const [busy, wait] = useState(true);
  const [error, fail] = useState("");
  const active = useRef<AbortController | null>(null);
  const result = useRef<HTMLHeadingElement>(null);
  const notice = useRef<HTMLParagraphElement>(null);
  const manual = useRef(false);

  async function load(request?: Filters, userAction = true) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    manual.current = userAction;
    display(undefined);
    fail("");
    wait(true);
    try {
      if (!await service.verify(signal)) {
        if (!signal.aborted) refreshAccess();
        return;
      }
      const latest = await service.options(signal);
      if (signal.aborted) return;
      setOptions(latest);
      if (!latest.periodos.length) {
        setFilters(undefined);
        return;
      }
      const initial = defaults(latest, session.departamentoId);
      if (!userAction && copy.saved) {
        const restored = savedFilters(copy.saved, latest, session.departamentoId);
        setFilters(restored ?? initial);
        if (!restored) fail("Los filtros guardados ya no están disponibles. Revisa la selección.");
        return;
      }
      const next = request ?? initial;
      if (!latest.periodos.some(p => p.periodoId === next.periodoId) ||
        (next.departamentoId !== null && !latest.departamentos.some(d => d.departamentoId === next.departamentoId))) {
        setFilters(initial);
        fail("Las opciones cambiaron. Revisa la selección y vuelve a consultar.");
        return;
      }
      setFilters(next);
      const response = await service.panel(latest, next, signal);
      if (!await service.verify(signal)) {
        if (!signal.aborted) refreshAccess();
        return;
      }
      if (!signal.aborted) {
        if (userAction) copy.forget();
        display(response);
        remember(response.corte);
      }
    } catch (e) {
      if (!signal.aborted) fail(reportError(e));
    } finally {
      if (!signal.aborted) wait(false);
    }
  }

  useEffect(() => {
    void load(undefined, false);
    return () => active.current?.abort();
  }, [service]);

  useEffect(() => {
    if (busy) return;
    if (error) notice.current?.focus();
    else if (data && manual.current) result.current?.focus();
  }, [busy, error, data]);

  return <div className="report-panel">
    <div>
      <h2>{session.institucion}</h2>
      <small>{session.departamentoId ? "Consulta del departamento " + session.departamentoId : "Consulta institucional"}
        </small>
    </div>
    {options && filters && <PanelFilters copy={copy} options={options} filters={filters} busy={busy}
      scoped={!!session.departamentoId} lastCut={lastCut} apply={() => void load(filters)}
      change={next => { display(undefined); fail(""); setFilters(next); }} />}
    {busy ? <p role="status">Consultando el plan publicado y la ejecución…</p> : error ? <div>
      <p role="alert" tabIndex={-1} ref={notice} className="error">{error}</p>
      <button onClick={() => void load(filters, !!filters)}>Reintentar consulta</button>
    </div> : !filters ? <div>
      <p role="status">No hay periodos disponibles para esta institución.</p>
      <button onClick={() => void load()}>Actualizar opciones</button>
    </div> : data ? <>
      <h2 ref={result} tabIndex={-1}>Resultados del panel</h2>
      <Results data={data} />
    </> : <p role="status">Selección modificada. Consulta el panel para ver los resultados.</p>}
  </div>;
}
