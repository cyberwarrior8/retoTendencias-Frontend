import { useRelatedCopies } from "./relatedCopies";
import { SaveForLater, useFormDraft, useFormReader } from "../../../shared/ui/FormDraft";
import { requestContext, shortKey } from "../../../shared/references";
import { RequestRefs } from "../../../shared/ui/References";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ApiError } from "../../../shared/api/client";
import { usePortal } from "../../../shared/auth/context";
import { Dialog } from "../../../shared/ui";
import { destination, failure, nextAction, type CorrectionsService, type Decision,
  type Failure, type ReviewFile, type Ticket } from "../api/corrections";
import { canWrite, type Header, type Options, type Service } from "../api/headers";
import type { Details } from "../api/lines";
import { reviewStates } from "../api/reviews";
import { HeaderEditor } from "./HeaderEditor";
import { LineEditor } from "./LineEditor";
import { lineCount } from "./HeaderFields";
import { ReviewAuthor, ReviewHistory, ReviewLines } from "./ReviewHistory";
import "./corrections.css";

type Props = {
  tick: number; ticket: Ticket; service: CorrectionsService; forms: Service; details: Details;
  verify: () => Promise<boolean>; warn: (message: string | null) => void; back: string; close: () => void;
};
type Tool = ({ kind: "lines" } | { kind: "header"; header: Header; options: Options }) & {
  response?: Record<string, string>;
};
type Pending = { decision: Decision; missing?: boolean; revision?: string };

export function ReviewCase({ tick, ticket, service, forms, details, verify, warn, back, close }: Props) {
  const { session } = usePortal();
  const [file, show] = useState<ReviewFile>();
  const [tool, edit] = useState<Tool>();
  const [toolWarning, protect] = useState<string | null>(null);
  const [pending, track] = useState<Pending>();
  const [operation, wait] = useState<false | "read" | "write">("read");
  const busy = !!operation;
  const [blocked, block] = useState(false);
  const [dialog, confirm] = useState(false);
  const [issue, fail] = useState<Failure>();
  const [notice, report] = useState("");
  const read = useFormReader();
  const copy = useFormDraft(["respuesta", ticket.requerimientoId], file?.revision);
  const related = useRelatedCopies("respuesta", ticket.requerimientoId, file?.revision);
  const [comments, write] = useState({ Corregir: "", EnviarRevision: "" });
  const heading = useRef<HTMLHeadingElement>(null);
  const message = useRef<HTMLParagraphElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const action = file && nextAction(session, file.state);
  const editable = file && canWrite(session) && ["observado", "corregido"].includes(file.state);
  const [period, setPeriod] = useState<string | undefined>(ticket.estadoPeriodo);
  const eligible = file?.state === "observado" || file?.state === "corregido";
  const frozen = eligible && period !== "abierto";
  const locked = busy || !!pending || blocked || frozen;
  useEffect(() => {
    if (!eligible || !file || tool || busy) return;
    let active = true;
    service.list().then(rows => {
      const current = rows.find(row => row.requerimientoId === ticket.requerimientoId &&
        row.periodoId === ticket.periodoId && row.revisionActual === file.revision);
      if (active) setPeriod(current?.estadoPeriodo);
    }).catch(() => { if (active) setPeriod(undefined); });
    return () => { active = false; };
  }, [eligible, file, service, ticket, tick, tool, busy]);
  const warning = toolWarning ?? (pending || operation === "write"
    ? "Hay una operación pendiente. Al salir podrías perder la referencia local. ¿Quieres salir?"
    : Object.entries(comments).some(([key, value]) => value !== (copy.saved?.[key] ?? ""))
      ? "Se perderá el comentario sin guardar. ¿Quieres salir?" : null);

  useLayoutEffect(() => {
    warn(warning);
    return () => warn(null);
  }, [warn, warning]);

  useEffect(() => {
    let active = true;
    heading.current?.focus();
    async function start() {
      if (!await verify() || !active) return;
      const result = await service.current(ticket);
      if (!active) return;
      const saved = read(["respuesta", ticket.requerimientoId], result.revision);
      if (saved) write({ Corregir: saved.Corregir ?? "", EnviarRevision: saved.EnviarRevision ?? "" });
      show(result);
      if (result.revision !== ticket.revisionActual) report("La solicitud cambió. Se muestra la revisión vigente.");
    }
    start().catch(() => {
      if (active) fail({ message: "No se pudo abrir el expediente. Actualiza la consulta o vuelve a la lista." });
    }).finally(() => { if (active) wait(false); });
    return () => { active = false; };
  }, [service, ticket, verify, read]);

  useEffect(() => {
    if (busy || tool) return;
    if (issue?.field && input.current && !locked) input.current.focus();
    else if (issue || notice) message.current?.focus();
  }, [issue, notice, busy, locked, tool]);

  async function run(work: () => Promise<void>, kind: "read" | "write" = "read") {
    if (busy) return;
    fail(undefined);
    report("");
    wait(kind);
    try {
      if (await verify()) await work();
    } catch {
      fail({ message: "No se pudo comprobar el acceso o consultar los datos. Inténtalo de nuevo." });
    } finally { wait(false); }
  }

  async function refresh(stale = false) {
    block(true);
    const current = await service.current(ticket, file?.revision);
    show(current);
    block(false);
    if (stale) fail({ message: "Otra sesión cambió la solicitud. Revisa el historial actualizado antes de continuar." });
    else report("Expediente actualizado. Revisión " + current.revision + ".");
  }

  async function openHeader() {
    const [options, header] = await Promise.all([forms.options(), forms.detail(ticket.requerimientoId)]);
    if (header.revision !== file?.revision) await refresh(true);
    else edit({ kind: "header", header, options, response: copy.saved });
  }

  function returnFromEdit() {
    const prior = tool?.response;
    if (prior && !read(["respuesta", ticket.requerimientoId], file?.revision)) {
      // La operación descartó la copia. Conservar el texto editado después de recuperarla.
      write(current => ({
        Corregir: current.Corregir === prior.Corregir ? "" : current.Corregir,
        EnviarRevision: current.EnviarRevision === prior.EnviarRevision ? "" : current.EnviarRevision,
      }));
    }
    edit(undefined);
    protect(null);
    block(true);
    void run(() => refresh());
  }

  async function confirmed(decision: Decision, revision: string) {
    copy.forget();
    related.confirmed();
    track({ decision, revision });
    try {
      const latest = await service.current(ticket, revision);
      const event = latest.events.find(entry => entry.revision === revision);
      if (event?.accion !== decision.accion || event.estado !== destination(decision) ||
          event.autor !== session.sujeto || event.motivo !== decision.motivo) throw new Error("Historial incompatible");
      track(undefined);
      show(latest);
      write(previous => ({ ...previous, [decision.accion]: "" }));
      report((decision.accion === "Corregir" ? "Corrección guardada" : "Reenvío confirmado") + ". Revisión " +
        revision + (latest.revision === revision ? "." : ". Ya existe una revisión posterior. Consulta el historial."));
    } catch {
      fail({ message: "Operación confirmada en la revisión " + revision +
        ". Falta actualizar el expediente. Consulta la versión actual sin repetir la operación." });
    }
  }

  async function submit(decision: Decision, lookup = false) {
    if (!file || (!lookup && frozen)) return;
    track({ decision });
    try {
      const result = await service.execute(file, decision, lookup);
      await confirmed(decision, result.revisionActual);
    } catch (error) {
      if (lookup) {
        const missing = error instanceof ApiError && error.status === 404;
        track({ decision, missing });
        fail({ message: missing ? "La operación aún no aparece. Consulta de nuevo o repite el mismo envío."
          : "No se pudo comprobar el resultado. Consulta de nuevo por referencia." });
        return;
      }
      const problem = failure(error);
      if (!problem) return submit(decision, true);
      track(undefined);
      if (problem.stale) await refresh(true);
      else fail(problem);
    }
  }

  function start() {
    if (!action || !file || locked || related.blocked) return;
    const text = comments[action].trim();
    if ([...text].length > 1000 || text.includes("\0")) {
      fail({ field: true, message: "Usa hasta 1 000 caracteres válidos." });
      return;
    }
    const intent: Decision = { accion: action, revisionEsperada: file.revision,
      referenciaOperacion: crypto.randomUUID(), motivo: text || null };
    void run(() => submit(intent), "write");
  }

  if (tool?.kind === "lines") return <LineEditor id={ticket.requerimientoId} service={details} verify={verify}
    warn={protect} close={returnFromEdit} correction />;
  if (tool) return <HeaderEditor service={forms} opened={tool.header} options={tool.options}
    close={returnFromEdit} warn={protect} verify={verify} />;

  const decision = file?.events.slice().reverse().find(event => event.accion === "Observar" || event.accion === "Rechazar");
  const previous = Object.entries(comments).find(([kind, text]) => kind !== action && !!text.trim());

  return <section className="surface draft-editor review-file">
    <div className="toolbar">
      <h2 ref={heading} tabIndex={-1}>Expediente de revisión</h2>
      <button disabled={busy} onClick={() => { if (!warning || window.confirm(warning)) close(); }}>{back}</button>
    </div>
    <strong>{requestContext(ticket)}</strong>
    <small>Solicitud {shortKey(ticket.requerimientoId)}</small>
    <RequestRefs row={ticket} />
    {file && <>
      <div className="metric">
        <strong>{reviewStates[file.state]}. Revisión {file.revision}</strong>
        <strong>{lineCount(file.lines.length)}. Total anual {file.annual} {file.currency}</strong>
      </div>
      {decision && <section className="review-note">
        <h3>{decision.accion === "Observar" ? "Última observación" : "Motivo del rechazo"}. Revisión {decision.revision}</h3>
        {decision.ubicacion && <strong>{decision.ubicacion}</strong>}
        <p>{decision.motivo}</p>
        <ReviewAuthor event={decision} />
      </section>}
      {file.state === "rechazado" && <p>El rechazo cierra el trámite. Solo puedes consultar el expediente y su historial.</p>}
      {file.state === "corregido" && <p>La corrección está guardada. Al editar de nuevo, tendrás que confirmar otra corrección.</p>}
    </>}
    {frozen && !busy && <p aria-live="polite">{period ? "Periodo " + period + ". Solo consulta. Conservamos tus comentarios."
      : "No se pudo confirmar la vigencia de la solicitud. Actualiza el expediente."}</p>}
    {busy && <p role="status">Consultando al servidor…</p>}
    {!busy && !!(notice || issue) && <p id="review-feedback" tabIndex={-1} ref={message}
      className={issue ? "error" : ""} role={issue ? "alert" : "status"}>{issue?.message ?? notice}</p>}
    {pending ? <>
      <small>Referencia {pending.decision.referenciaOperacion}</small>
      <div className="actions">
        <button disabled={busy} onClick={() => run(() => pending.revision
          ? confirmed(pending.decision, pending.revision) : submit(pending.decision, true))}>
          {pending.revision ? "Consultar versión actual" : "Consultar operación"}
        </button>
        {pending.missing && <button disabled={busy || frozen} onClick={() => run(() => submit(pending.decision), "write")}>
          Reintentar el mismo envío
        </button>}
      </div>
    </> : <div className="actions">
      <button disabled={busy} onClick={() => run(() => refresh())}>Actualizar expediente</button>
      {editable && <>
        <button disabled={locked} onClick={() => run(openHeader)}>Editar cabecera</button>
        <button disabled={locked} onClick={() => edit({ kind: "lines", response: copy.saved })}>Editar líneas</button>
      </>}
    </div>}
    {previous && <p className="review-preserved">Comentario anterior sin enviar<small>{previous[1]}</small></p>}
    {action && <div className="review-action">
      <label>{action === "Corregir" ? "Respuesta a la observación" : "Comentario de reenvío"}
        <textarea ref={input} placeholder={action === "Corregir" ? "Explica la corrección realizada" : "Comentario opcional"}
          aria-invalid={!!issue?.field} aria-describedby={issue?.field ? "review-feedback" : "review-hint"}
          value={comments[action]} disabled={locked} onChange={e => {
            write({ ...comments, [action]: e.target.value });
            fail(undefined);
            report("");
          }} />
      </label>
      <small hidden id="review-hint">{action === "Corregir"
        ? "Explica la corrección si no cambiaste la cabecera ni las líneas. El reenvío es un paso posterior."
        : "Opcional. El requerimiento volverá al área responsable."} Hasta 1 000 caracteres.</small>
      {!pending && !locked && related.notice}
      <div className="actions">
        {!pending && !blocked && <SaveForLater draft={copy} fields={comments} disabled={busy} leave={close} />}
        <button className="primary" disabled={locked || related.blocked} onClick={() => action === "Corregir" ? start() : confirm(true)}>
          {action === "Corregir" ? "Guardar corrección" : "Reenviar a revisión"}
        </button>
      </div>
    </div>}
    {file && <>
      <ReviewLines key={file.revision} lines={file.lines} currency={file.currency} />
      <ReviewHistory events={file.events} />
    </>}
    {dialog && file && <Dialog title="Reenviar a revisión" close={() => confirm(false)}>
      <p>Se enviará la revisión {file.revision} al área responsable por {file.annual} {file.currency}.</p>
      <div className="actions">
        <button onClick={() => confirm(false)}>Cancelar</button>
        {frozen && <p role="alert">El periodo no admite reenvíos.</p>}
        <button disabled={locked} className="primary" onClick={() => { confirm(false); start(); }}>Confirmar reenvío</button>
      </div>
    </Dialog>}
  </section>;
}
