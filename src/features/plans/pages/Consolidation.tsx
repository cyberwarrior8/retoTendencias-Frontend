import { SaveQuery, useFormDraft } from "../../../shared/ui/FormDraft";
import { interval, stateNames, useFiscalRefresh } from "../../periods";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { useEffect, useRef, useState } from "react";
import { ApiError } from "../../../shared/api/client";
import { usePortal } from "../../../shared/auth/context";
import { calendar, type Period, type Year } from "../../periods/api/periods";
import { consolidation, type Batch, type Preview, type Receipt } from "../api/consolidation";
import "./consolidation.css";
import { summarize } from "../model/totals";
import { PlanPreview } from "../components/PlanPreview";
import { PlanSnapshot } from "../components/PlanSnapshot";

const failures: Record<string, string> = {
  ORIGEN_CONTRADICTORIO: "Hay datos incompatibles para un mismo origen. Revisa los aportes antes de repetir.",
  SIN_APORTES_ELEGIBLES: "No quedan líneas aprobadas por Presupuesto.",
  PERIODO_NO_DISPONIBLE: "El periodo está suspendido o todavía no se ha abierto.",
  REVISION_OBSOLETA: "El periodo cambió. Actualiza los datos antes de iniciar otro corte.",
  PLAN_SIN_CONCILIAR: "Los grupos y sus importes no coinciden con los orígenes.",
  TOTAL_FUERA_DE_RANGO: "El importe total excede el límite.",
  AUDITORIA_NO_DISPONIBLE: "No se pudo registrar el evento de auditoría.",
};

export function Consolidation({ warn }: { warn: (value: string | null) => void }) {
  const { api, session } = usePortal();
  const selection = useFormDraft(["consulta", "periodo-consolidacion"]);
  const [years, setYears] = useState<Year[]>([]);
  const [year, setYear] = useState("");
  const [periods, setPeriods] = useState<Period[]>([]);
  const [period, setPeriod] = useState("");
  const [afterCut, setAfterCut] = useState<"initial" | "updated" | "unavailable">("initial");
  const retrySelection = useRef<[string?, string?] | null>(null);
  const calendarRead = useRef<AbortController | null>(null);
  const [preview, setPreview] = useState<Preview>();
  const [batch, setBatch] = useState<Batch>();
  const [result, setResult] = useState<Receipt>();
  const [busy, setBusy] = useState("Consultando ejercicios…");
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const outcome = useRef<HTMLDivElement>(null);
  const problem = useRef<HTMLParagraphElement>(null);
  const focusResult = useRef(false);
  const pending = !!batch && !result?.version && result?.estado !== "fallido";
  const selected = periods.find(p => p.periodoId === period);
  // La elegibilidad se consulta después del calendario y puede reflejar un cambio de estado.
  function periodLabel(row: Period) {
    if (afterCut === "unavailable") return interval(row) + " (Estado sin actualizar)";
    const state = afterCut === "initial" && preview?.periodoId === row.periodoId && preview.ejercicioId === row.ejercicioId
      ? preview.estadoPeriodo : row.estado;
    return interval(row) + " (" + stateNames[state] + ")";
  }
  const eligible = preview?.requerimientos.some(row => row.elegible);
  const ready = !!preview && ["abierto", "cerrado"].includes(preview.estadoPeriodo) && !!eligible;

  useEffect(() => {
    warn(pending ? "Hay un corte pendiente de verificación. Conserva la referencia antes de salir. ¿Salir?" : null);
    return () => warn(null);
  }, [pending, warn]);

  useEffect(() => {
    if (!busy && focusResult.current) {
      focusResult.current = false;
      if (error || result?.estado === "fallido") problem.current?.focus();
      else if (!result?.version) outcome.current?.focus();
    }
  }, [busy, error, result]);

  function clearOperation() {
    calendarRead.current?.abort();
    setAfterCut("initial");
    setBatch(undefined);
    setResult(undefined);
  }

  function begin(message: string) {
    request.current?.abort();
    request.current = new AbortController();
    setBusy(message);
    setError("");
    return request.current.signal;
  }

  async function choose(nextYear?: string, nextPeriod?: string) {
    const signal = begin("Consultando periodos y elegibilidad…");
    let target: [string?, string?] = [nextYear, nextPeriod];
    retrySelection.current = null;
    const samePeriod = !!preview && nextYear === year && nextPeriod === period;
    clearOperation();
    if (!samePeriod) {
      setPreview(undefined);
      setPeriods([]);
      setPeriod("");
      setYear(nextYear ?? "");
    }
    try {
      const service = calendar(api, session, signal);
      const entries = await service.years();
      if (signal.aborted) return;
      setYears(entries);
      const saved = !nextYear ? selection.saved : undefined;
      const fiscal = nextYear ? entries.find(row => row.ejercicioId === nextYear)
        : entries.find(row => row.ejercicioId === saved?.ejercicioId && row.moneda === saved.moneda) ?? entries[0];
      if (!fiscal) {
        setPreview(undefined);
        setPeriods([]);
        setPeriod("");
        setYear("");
        return;
      }
      setYear(fiscal.ejercicioId);
      const rows = await service.periods(fiscal);
      if (signal.aborted) return;
      setPeriods(rows);
      const pick = nextPeriod ? rows.find(row => row.periodoId === nextPeriod)
        : rows.find(row => row.periodoId === saved?.periodoId && row.ejercicioId === saved.ejercicioId &&
          row.moneda === saved.moneda) ?? rows[0];
      if (!pick) {
        setPreview(undefined);
        setPeriod("");
        return;
      }
      target = [fiscal.ejercicioId, pick.periodoId];
      setPeriod(pick.periodoId);
      const data = await consolidation(api, pick, signal).preview();
      if (!signal.aborted) setPreview(data);
    } catch {
      if (!signal.aborted) {
        setPreview(undefined);
        // Conservar el periodo resuelto aunque se elimine la copia antes del reintento.
        retrySelection.current = target;
        setError("No se pudo consultar el periodo. Vuelve a actualizar la elegibilidad.");
      }
    } finally {
      if (!signal.aborted) setBusy("");
    }
  }
  useEffect(() => {
    void choose();
    return () => {
      request.current?.abort();
      calendarRead.current?.abort();
    };
  }, [api]);

  // Al volver a la pestaña, conservar la operación, su revisión y el detalle asociado al corte.
  async function refreshCalendar(row: Period) {
    calendarRead.current?.abort();
    const controller = new AbortController();
    calendarRead.current = controller;
    const { signal } = controller;
    try {
      const rows = await calendar(api, session, signal).periods(row);
      if (signal.aborted) return;
      const current = rows.find(p => p.periodoId === row.periodoId);
      if (!current || BigInt(current.revision) < BigInt(row.revision) ||
          (preview && BigInt(current.revision) < BigInt(preview.revisionPeriodo))) {
        setAfterCut("unavailable");
        return;
      }
      setPeriods(rows);
      setAfterCut("updated");
    } catch {
      if (!signal.aborted) setAfterCut("unavailable");
    }
  }

  useFiscalRefresh(() => {
    if (!selected) return;
    if (batch) void refreshCalendar(selected);
    else void choose(year, period);
  }, !!busy);

  async function execute(kind: "new" | "retry" | "check" | "read") {
    if (!preview || !selected || busy) return;
    const data = kind === "new" ? {
      referenciaOperacion: crypto.randomUUID(), ejercicioId: preview.ejercicioId, revisionEsperada: preview.revisionPeriodo,
    } : batch;
    if (!data) return;
    focusResult.current = true;
    const signal = begin(kind === "check" || kind === "read" ? "Verificando el resultado…" : "Generando la versión…");
    if (kind === "retry" && !result?.version) setResult(undefined);
    setBatch(data);
    const service = consolidation(api, selected, signal);
    try {
      if (kind === "read" && result?.version) {
        const version = await service.version(result.version.versionId);
        if (version.referenciaOperacion !== data.referenciaOperacion) throw new Error();
        if (!signal.aborted) setResult({ ...result, version });
        return;
      }
      let receipt: Receipt;
      try {
        receipt = kind === "check" ? await service.status(data) : await service.run(data);
      } catch (e) {
        if (signal.aborted || kind === "check") throw e;
        if (e instanceof ApiError && [400, 404, 422].includes(e.status) && !result?.version) {
          clearOperation();
          setError("El servidor rechazó el corte. Actualiza la elegibilidad antes de volver a intentarlo.");
          setPreview(undefined);
          return;
        }
        // Un 409 o una respuesta interrumpida pueden corresponder a un intento ya registrado.
        receipt = await service.status(data);
      }
      if (result?.version && result.version.versionId !== receipt.version?.versionId) throw new Error();
      if (!signal.aborted) setResult(receipt);
    } catch (e) {
      if (signal.aborted) return;
      if (kind === "read" || result?.version) {
        setError("No se pudo volver a consultar la versión. Se conserva el último resultado confirmado.");
      } else {
        setResult(undefined);
        setError(e instanceof ApiError && e.status === 404
          ? "Todavía no hay un resultado registrado. Consulta o reintenta con la misma referencia."
          : "No se pudo confirmar el corte. Consulta su estado antes de iniciar otra operación.");
      }
    } finally {
      if (!signal.aborted) setBusy("");
    }
  }

  return <div className="plan-workspace">
    <section className="surface">
      <h2>Consolidar por periodo</h2>
      <p>{session.institucion}</p>
      <div className="plan-filters">
        <label>Ejercicio fiscal
          <WrappedSelect disabled={!!busy || pending} value={year} onChange={e => void choose(e.target.value)}>
            {!year && <option value="">{years.length ? "Elige el ejercicio" : "Sin ejercicios disponibles"}</option>}
            {years.map(y => <option key={y.ejercicioId} value={y.ejercicioId}>{y.anio} {y.moneda}</option>)}
          </WrappedSelect>
        </label>
        <label>Periodo
          <WrappedSelect disabled={!!busy || pending || !periods.length} value={period}
            onChange={e => void choose(year, e.target.value)}>
            {!period && <option value="">{periods.length ? "Elige el periodo" : "Sin periodos disponibles"}</option>}
            {periods.map(p => <option key={p.periodoId} value={p.periodoId}>{periodLabel(p)}</option>)}
          </WrappedSelect>
        </label>
        {selected && (years.length > 1 || periods.length > 1 || selection.saved) &&
          <SaveQuery name="periodo de consolidación" draft={selection} disabled={!!busy || pending}
            fields={{ ejercicioId: year, periodoId: period, moneda: selected.moneda }} />}
        <button disabled={!!busy || pending} onClick={() => void choose(...(retrySelection.current ?? [year || undefined, period || undefined]))}>
          Actualizar elegibilidad
        </button>
      </div>
      {afterCut === "unavailable" && <p role="status">No se pudo actualizar el calendario. Se conserva la operación.</p>}
      {batch && !result?.version && <p>Referencia de operación {batch.referenciaOperacion}</p>}
      <div ref={outcome} tabIndex={-1} role="status">{busy || (result?.version ? "Versión confirmada." :
        result?.estado === "en_proceso" ? "El corte sigue en proceso." :
        result?.estado === "sin_confirmar" ? "El corte aún no se ha confirmado." : "")}</div>
      {error && <p ref={problem} tabIndex={-1} role="alert">{error}</p>}
      {result?.estado === "fallido" && <p ref={problem} tabIndex={-1} role="alert">El corte falló. {failures[result.codigoError ?? ""] ??
        "Revisa el diagnóstico con el administrador."} ({result.codigoError})</p>}
      <div className="plan-buttons">
        {pending && <button disabled={!!busy} onClick={() => void execute("check")}>Consultar resultado</button>}
        {batch && result?.estado !== "en_proceso" && <button disabled={!!busy} onClick={() => void execute("retry")}>
          {result?.version ? "Repetir la misma operación" : "Reintentar con la misma referencia"}
        </button>}
        {result?.version && <button disabled={!!busy} onClick={() => void execute("read")}>Consultar versión</button>}
      </div>
    </section>
    {result?.version && selected ? <PlanSnapshot plan={result.version} period={selected}
      estimate={preview && summarize(preview.requerimientos).amount} /> :
      selected && preview && <PlanPreview key={period} preview={preview} year={selected.anio} frozen={!!batch}>
        {!ready && <p>El corte requiere un periodo abierto o cerrado con aprobaciones de Presupuesto.</p>}
        {!batch && <button className="primary" disabled={!!busy || !ready} onClick={() => void execute("new")}>
          Generar consolidado
        </button>}
      </PlanPreview>}
  </div>;
}
