import { useRelatedCopies } from "./relatedCopies";
import { FileInput } from "../../../shared/ui/FileInput";
import { SaveForLater, useFormDraft } from "../../../shared/ui/FormDraft";
import { requestContext } from "../../../shared/references";
import { RequestRefs } from "../../../shared/ui/References";
import { fileSize } from "../../../shared/lib/fileSize";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ApiError } from "../../../shared/api/client";
import { Dialog } from "../../../shared/ui";
import { compareSaved, fileError, refused, template, validReference, type Format,
  type Reference, type Rejection, type Report, type Upload } from "../api/imports";
import type { Details } from "../api/lines";
import type { Snapshot } from "../model/lines";
import { lineCount, Summary } from "./HeaderFields";
import { ImportRows } from "./ImportRows";
import "./imports.css";

type Selection = { step: "select"; upload?: Upload };
type Preview = { step: "preview"; upload: Upload; report: Report };
type Pending = { step: "pending"; upload: Upload; report: Report; missing?: boolean };
type Receipt = { step: "receipt"; request: Reference; report: Report; latest?: Snapshot };

type Props = {
  blocked: boolean; source: Snapshot; service: Details; verify: () => Promise<boolean>;
  warn: (message: string | null) => void; detailWarning: string | null; close: () => void;
  list: () => void; apply: (snapshot: Snapshot) => void;
};

export function ImportEditor({ blocked, source, service, verify, warn, detailWarning, close, list, apply }: Props) {
  const [state, set] = useState<Selection | Preview | Pending | Receipt>({ step: "select" });
  const copy = useFormDraft(["importar-lineas", source.header.requerimientoId], source.header.revision);
  const related = useRelatedCopies("importar-lineas", source.header.requerimientoId, source.header.revision);
  const [format, choose] = useState<Format>(copy.saved?.formato === "xlsx" ? "xlsx" : "csv");
  const [previous, type] = useState(copy.saved?.referencia ?? "");
  const [showLookup] = useState(!!copy.saved?.referencia);
  const [busy, wait] = useState("");
  const [issue, fail] = useState<Rejection>();
  const [dialog, confirm] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const feedback = useRef<HTMLParagraphElement>(null);
  const upload = state.step === "receipt" ? undefined : state.upload;
  const warning = state.step === "pending" || busy && state.step === "preview"
    ? "Aún falta verificar el lote. Al salir se perderá la referencia local. ¿Quieres salir?"
    : upload ? "Se perderá la selección del archivo. ¿Quieres salir?"
      : state.step === "select" && (previous !== (copy.saved?.referencia ?? "") || format !== (copy.saved?.formato ?? "csv"))
        ? "Se perderán los cambios de la importación. ¿Quieres salir?" : null;
  const exitWarning = warning ?? detailWarning;
  const backToList = state.step === "pending" || state.step === "receipt" && !state.latest;
  const report = state.step === "receipt" || state.step === "preview" ? state.report : undefined;
  const reference = state.step === "receipt" ? state.request.reference : upload?.reference;
  const { header } = source;

  useLayoutEffect(() => {
    warn(exitWarning);
    return () => warn(null);
  }, [exitWarning, warn]);
  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => { if (!busy) feedback.current?.focus(); }, [issue, state.step, busy]);

  function back() {
    const message = backToList ? exitWarning : warning;
    if (message && !window.confirm(message)) return;
    if (backToList) list();
    else {
      if (state.step === "receipt" && state.latest) apply(state.latest);
      close();
    }
  }

  function select(file?: File) {
    const problem = file && fileError(file, format);
    set({ step: "select", upload: file && { header, file, format, reference: crypto.randomUUID() } });
    fail(problem ? { message: problem } : undefined);
    type("");
  }

  async function run(label: string, work: () => Promise<void>) {
    if (busy) return;
    wait(label);
    fail(undefined);
    try {
      if (await verify()) await work();
    } catch {
      fail({ message: "No se pudo verificar el acceso. Vuelve a intentarlo." });
    } finally { wait(""); }
  }

  async function reload(request: Reference, result: Report) {
    copy.forget();
    if (result.expected === header.revision && result.revision !== header.revision) related.confirmed();
    const saved = { step: "receipt" as const, request, report: result };
    set(saved);
    wait("Se confirmó el lote. Consultando el detalle actual…");
    try {
      const latest = await service.snapshot(request.header.requerimientoId);
      compareSaved(result, latest);
      set({ ...saved, latest });
    } catch {
      fail({ message: "El lote se confirmó. Falta comprobar la versión actual. Consulta de nuevo sin repetir la carga." });
    }
  }

  async function lookup(request: Reference, pending?: Pending) {
    try {
      const result = await service.imports.lookup(request, pending?.report);
      await reload(request, result);
    } catch (error) {
      const missing = error instanceof ApiError && error.status === 404;
      if (pending) set({ ...pending, missing });
      fail({ message: missing ? pending
        ? "El lote aún no aparece. Consulta de nuevo o repite exactamente el envío confirmado."
        : "No se encontró esa carga confirmada en este borrador y ámbito."
        : "No se pudo verificar el resultado. Consulta el lote de nuevo." });
    }
  }

  async function post(request: Upload, preview?: Report) {
    try {
      const result = await service.imports.post(request, preview);
      if (result.revision) await reload(request, result);
      else set({ step: "preview", upload: request, report: result });
    } catch (error) {
      const rejection = refused(error);
      if (rejection || !preview) {
        set({ step: "select", upload: request });
        fail(rejection ?? { message: "No se completó la prevalidación. Vuelve a intentarlo con el archivo seleccionado." });
        return;
      }
      // La confirmación pudo llegar al servidor. Congelar la intención y recuperar su recibo.
      const pending = { step: "pending" as const, upload: request, report: preview };
      set(pending);
      wait("Respuesta interrumpida. Consultando el lote por referencia…");
      await lookup(request, pending);
    }
  }

  async function refresh() {
    try {
      const latest = await service.snapshot(header.requerimientoId);
      apply(latest);
      set({ step: "select", upload: upload && { ...upload, header: latest.header, reference: crypto.randomUUID() } });
    } catch {
      fail({ refresh: true, message: "El borrador no está disponible. Intenta consultar de nuevo o revisa la lista." });
    }
  }

  const choosing = state.step === "select" || state.step === "preview";
  const status = state.step === "preview" ? "Prevalidación completa. Aún no se aplicaron líneas."
    : state.step === "receipt" && state.latest ? "Lote confirmado. Revisión " + state.report.revision +
      (state.latest.header.revision === state.report.revision ? ". El detalle coincide con el lote."
        : ". Hay una revisión posterior, la número " + state.latest.header.revision + ".") : "";

  return <section className="surface draft-editor import-editor">
    <div className="toolbar">
      <h2 ref={heading} tabIndex={-1}>Importar líneas</h2>
      <button onClick={back} disabled={!!busy}>
        {backToList ? "Volver a borradores"
          : state.step === "receipt" ? "Ver detalle actual" : "Volver al detalle"}
      </button>
    </div>
    {state.step === "receipt" ? state.latest ? <>
      <small>Borrador actual</small>
      <Summary row={state.latest.header} />
    </> : <><small>{requestContext(header)}</small><RequestRefs row={header} /></>
      : <Summary row={header} />}
    {choosing && <>
      <details>
        <summary>Descargar ejemplos y revisar el formato</summary>
        <p>Se conserva el ejercicio {header.anio} del borrador.</p>
        <p>Adapta la fila de ejemplo al catálogo vigente. No incluyas importes calculados ni el año del libro de origen.</p>
        <p>CSV en UTF-8 con comas y encabezado exacto. XLSX con hoja Lineas y códigos como texto.
          Puedes indicar la versión por fila o en la hoja Control y omitir la primera columna.
          Si usas ambas versiones, deben coincidir.</p>
        <p>Precio con hasta dos decimales y cantidades T1–T4 con hasta cuatro. Usa punto, sin fórmulas ni exponentes.
          Introduce números largos como texto desde el inicio.</p>
        <div className="draft-buttons">
          <a download href="/plantillas/lineas.csv">CSV de ejemplo</a>
          <a download href="/plantillas/lineas.xlsx">XLSX con versión por fila</a>
          <a download href="/plantillas/control.xlsx">XLSX con Control</a>
        </div>
      </details>
      <fieldset disabled={!!busy}>
        <legend>Archivo de requerimientos</legend>
        <div className="draft-fields">
          <label>Formato
            <WrappedSelect value={format} onChange={e => { choose(e.target.value as Format); select(); }}>
              <option value="csv">CSV UTF-8</option>
              <option value="xlsx">XLSX con hoja Lineas</option>
            </WrappedSelect>
          </label>
          <label>Archivo
            <FileInput key={format} accept={"." + format} selected={upload?.file}
              hint={template + " hasta 5 000 filas y 5 MB"}
              onChange={e => select(e.target.files?.[0])} />
          </label>
        </div>
      </fieldset>
      {state.step === "select" && !upload && <details open={showLookup}>
        <summary>Consultar un lote anterior</summary>
        <label>Referencia de operación
          <input value={previous} placeholder="Referencia del lote anterior" disabled={!!busy} onChange={e => type(e.target.value)} autoComplete="off" />
        </label>
        <button disabled={!!busy || !validReference(previous.trim())}
          onClick={() => run("Consultando el lote…", () => lookup({ header, reference: previous.trim().toLowerCase() }))}>
          Consultar por referencia
        </button>
      </details>}
    </>}
    {upload && !choosing && <small>Archivo {upload.file.name} ({fileSize(upload.file.size)})</small>}
    {reference && <small>Referencia {reference}</small>}
    {busy && <p role="status">{busy}</p>}
    {!busy && (issue || status) && <p ref={feedback} role={issue ? "alert" : "status"}
      tabIndex={-1} className={issue ? "error" : ""}>{issue?.message ?? status}</p>}
    {choosing && !issue?.refresh && <SaveForLater draft={copy} leave={close} disabled={!!busy}
      hasFile={!!upload} fields={{ formato: format, referencia: previous }} />}
    {state.step === "select" && <div className="actions">
      {issue?.refresh && <button disabled={!!busy} onClick={() => run("Consultando el borrador…", refresh)}>Actualizar borrador</button>}
      <button className="primary" disabled={blocked || !!busy || !upload || !!fileError(upload.file, format) || issue?.refresh}
        onClick={() => upload && run("Prevalidando el archivo…", () => post(upload))}>Prevalidar archivo</button>
    </div>}
    {state.step === "pending" && !busy && <div className="actions">
      <button onClick={() => run("Consultando el lote…", () => lookup(state.upload, state))}>Consultar lote</button>
      {state.missing && <button disabled={blocked} onClick={() => run("Repitiendo el envío original…", () => post(state.upload, state.report))}>
        Reintentar el mismo envío
      </button>}
    </div>}
    {blocked && state.step !== "receipt" && <p role="status">El periodo no admite importaciones. Conservamos el archivo.</p>}
    {report && <div className="line-total">
      <div className="metric"><strong>{template} {report.format.toUpperCase()}</strong>
        <strong>Total anual {report.annual} {header.moneda}</strong></div>
      <p className="inline-facts">
        <span>Filas validadas {report.rows.length}</span>{" "}
        <span>Aplicadas {report.revision ? report.rows.length : busy ? "por confirmar" : 0}</span>
      </p>
      {state.step === "preview" ? <>
        <p>Esta carga reemplazará {lineCount(report.previous)} del borrador. Se asignarán identificadores nuevos a todas las filas.</p>
        <button disabled={blocked || !!busy} className="primary" onClick={() => confirm(true)}>Revisar reemplazo</button>
      </> : <p>Revisión confirmada {report.revision}. Reemplazo de {lineCount(report.previous)} de la revisión {report.expected}.</p>}
    </div>}
    {state.step === "receipt" && !state.latest && !busy &&
      <button onClick={() => run("Consultando el detalle…", () => reload(state.request, state.report))}>Consultar versión actual</button>}
    {report && <ImportRows key={reference + "-" + state.step} report={report} />}
    {issue?.errors && <ImportRows problem={issue} />}
    {dialog && state.step === "preview" && <Dialog title="Reemplazar todas las líneas" close={() => confirm(false)}>
      <p>{requestContext(header)}. Revisión {header.revision}</p>
      <p>Se sustituirá el detalle completo de {lineCount(header.numeroLineas)} por {lineCount(state.report.rows.length)}.
        El nuevo total será {state.report.annual} {header.moneda}.</p>
      {related.notice}
      <div className="actions">
        <button onClick={() => confirm(false)}>Cancelar</button>
        {blocked && <p role="alert">El periodo no admite importaciones.</p>}
        <button disabled={blocked || related.blocked} className="danger" onClick={() => {
          confirm(false);
          void run("Confirmando el reemplazo…", () => post(state.upload, state.report));
        }}>Confirmar reemplazo</button>
      </div>
    </Dialog>}
  </section>;
}
