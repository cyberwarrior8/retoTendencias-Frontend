import { SaveForLater, useFormDraft } from "../../../shared/ui/FormDraft";
import { requestContext, shortKey } from "../../../shared/references";
import { RequestRefs } from "../../../shared/ui/References";
import { ChangeLocation } from "./ChangeLocation";
import { locationIssue, locationLabel, type Location } from "../model/decisions";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ApiError } from "../../../shared/api/client";
import { usePortal } from "../../../shared/auth/context";
import { Dialog } from "../../../shared/ui";
import { ReviewHistory, ReviewLines, reviewStates } from "../../requisitions";
import type { Entry, Dossier, Receipt, Service } from "../api/approvals";
import { allowed, command, failure, required, rules, validateReason, type Command, type Decision } from "../model/decisions";

type Props = {
  current?: Entry; entry: Entry; readQueue: Service["queue"]; service: Service; verify: () => Promise<boolean>;
  warn: (message: string | null) => void; close: (result?: Receipt) => void;
};
type Pending = { data: Command; missing?: boolean };

export function DecisionPanel({ current, entry, readQueue, service, verify, warn, close }: Props) {
  const { session } = usePortal();
  const choices = allowed(session);
  const [dossier, show] = useState<Dossier>();
  const copy = useFormDraft(["decision", entry.requerimientoId], entry.revisionActual);
  const [action, choose] = useState<Decision | "">(() => choices.find(c => c === copy.saved?.accion) ?? "");
  const [reason, write] = useState(() => action ? copy.saved?.motivo ?? "" : "");
  const [issue, fail] = useState("");
  const [busy, wait] = useState("Consultando detalle e historial…");
  const [blocked, lock] = useState(false);
  const [dialog, confirm] = useState<Command>();
  const [pending, track] = useState<Pending>();
  const [place, locate] = useState<Location | undefined>(() => {
    const seccion = copy.saved?.seccion;
    if (action !== "Observar" || !seccion) return;
    if (seccion === "cabecera") return { seccion };
    if (seccion !== "cantidad" && seccion !== "linea") return;
    const line = Number(copy.saved?.linea);
    const quarter = Number(copy.saved?.trimestre);
    return {
      seccion,
      linea: Number.isInteger(line) && line > 0 && line <= entry.numeroLineas ? line : null,
      trimestre: seccion === "cantidad" && [1, 2, 3, 4].includes(quarter) ? quarter : null,
    };
  });
  const proposal = { accion: action, motivo: reason, seccion: place?.seccion ?? "",
    linea: String(place?.linea ?? ""), trimestre: String(place?.trimestre ?? "") };
  const [placeProblem, explain] = useState("");
  const [field, invalid] = useState("");
  const feedback = useRef<HTMLParagraphElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  const warning = pending
    ? "La decisión sigue pendiente de comprobación. Al salir perderás la referencia local. ¿Quieres salir?"
    : Object.entries(proposal).some(([key, value]) => value !== (copy.saved?.[key] ?? "")) ? "Se perderá tu propuesta de decisión. ¿Quieres salir?" : null;

  useLayoutEffect(() => { warn(warning); return () => warn(null); }, [warn, warning]);
  useEffect(() => {
    if (busy) return;
    if (issue) feedback.current?.focus();
    else title.current?.focus();
  }, [busy, issue]);

  useEffect(() => {
    let active = true;
    async function open() {
      if (!await verify() || !active) return;
      const snapshot = await service.dossier(entry);
      if (active) {
        show(snapshot);
        if (snapshot.stale) fail("La solicitud cambió mientras abrías el detalle. Revisa la última decisión.");
      }
    }
    open().catch(error => {
      if (active) fail(error instanceof ApiError && error.status === 404 ? "La solicitud ya no está disponible en tu ámbito."
        : "No se pudo consultar el detalle vigente. Vuelve a intentarlo.");
    }).finally(() => { if (active) wait(""); });
    return () => { active = false; };
  }, [entry, service, verify]);

  async function refresh(message = "") {
    wait("Actualizando bandeja y versión vigente…");
    show(undefined);
    try {
      if (!await verify()) return;
      const [list, file] = await Promise.all([readQueue(), service.dossier(entry)]);
      const item = list.find(row => row.requerimientoId === entry.requerimientoId);
      if (!file.stale && (!item || item.revisionActual !== entry.revisionActual)) throw new Error();
      show(file);
      fail(message || (file.stale ? "La solicitud cambió. Revisa la última decisión." : ""));
    } catch {
      fail((message ? message + " " : "") + "El detalle actual no está disponible. Consulta de nuevo o vuelve a la bandeja.");
    } finally { wait(""); }
  }

  async function decide(data: Command, lookup = false) {
    if (!lookup && current?.estadoPeriodo !== "abierto") return;
    wait(lookup ? "Comprobando la decisión por referencia…" : "Registrando la decisión…");
    fail("");
    try {
      if (!await verify()) return;
      track({ data });
      try {
        const result = await service.decide(current ?? entry, data, lookup);
        copy.forget();
        close(result);
      } catch (error) {
        if (lookup) {
          const missing = error instanceof ApiError && error.status === 404;
          track({ data, missing });
          fail(missing ? "Aún no hay recibo visible. Consulta de nuevo o reintenta la misma operación."
            : "No se pudo comprobar el resultado. Consulta por referencia antes de continuar.");
          return;
        }
        const refused = failure(error);
        if (!refused) {
          // Una interrupción tras el POST no prueba que la operación se revirtiera.
          await decide(data, true);
          return;
        }
        track(undefined);
        if (refused.locked) lock(true);
        if (refused.reload) await refresh(refused.message);
        else fail(refused.message);
      }
    } catch {
      fail("No se pudo verificar tu acceso. Vuelve a intentarlo.");
    } finally { wait(""); }
  }

  function review() {
    if (!action) return;
    const problem = validateReason(action, reason);
    if (problem) {
      invalid(problem);
      input.current?.focus();
      return;
    }
    const problemPlace = locationIssue(action, place, entry.numeroLineas);
    if (problemPlace) {
      explain(problemPlace);
      requestAnimationFrame(() => document.querySelector<HTMLSelectElement>('.change-location select[aria-invalid="true"]')?.focus());
      return;
    }
    confirm(command(entry.revisionActual, action, reason, place));
  }

  const period = current?.estadoPeriodo;
  const frozen = period !== "abierto";
  const locked = blocked || !!dossier?.stale || (frozen && !pending);
  return <section className="surface approval-detail">
    <div className="toolbar">
      <h2 ref={title} tabIndex={-1}>Revisar solicitud</h2>
      <button disabled={!!busy} onClick={() => { if (!warning || window.confirm(warning)) close(); }}>Volver a la bandeja</button>
    </div>
    <small>{session.rol === "director" ? "Revisión de área" : "Revisión de presupuesto"}</small>
    <small>{requestContext(entry)}. Solicitud {shortKey(entry.requerimientoId)}</small>
    <RequestRefs row={entry} />
    {frozen && <p role="status">{period ? "Periodo " + period + ". Solo consulta."
      : "No se pudo confirmar la vigencia de la solicitud. Actualiza la bandeja."}</p>}
    {busy && <p role="status">{busy}</p>}
    {issue && !busy && <p className="error" role="alert" tabIndex={-1} ref={feedback}>{issue}</p>}
    {!dossier && !busy && <button onClick={() => refresh()}>Consultar versión actual</button>}
    {dossier && <>
      <div className="approval-overview">
        <div>
          <strong>{reviewStates[dossier.last.estado]}. Revisión {dossier.revision}</strong>
          <small>{dossier.lines.length} {dossier.lines.length === 1 ? "línea" : "líneas"} en la versión actual</small>
        </div>
        <div><small>Total anual</small><strong>{dossier.annual} {dossier.currency}</strong></div>
      </div>
      {locked && <div className="approval-previous">
        <strong>Revisión consultada {entry.revisionActual}. {reviewStates[entry.estado]}</strong>
        <p>Total anual <strong>{entry.montoAnual} {entry.moneda}</strong></p>
        {action && <p>Tu propuesta <strong>{rules[action].title}</strong></p>}
        {place && !locationIssue("Observar", place, entry.numeroLineas) && <p>{locationLabel(place)}</p>}
        {reason && <p>{reason}</p>}
        <small>Vuelve a la bandeja para consultar las acciones disponibles.</small>
      </div>}
      <div className="approval-body">
        <ReviewLines lines={dossier.lines} currency={dossier.currency} />
        {!locked && (choices.length ? <div className="approval-decision">
          <h3>Decisión</h3>
          <label>Acción
            <WrappedSelect value={action} disabled={!!busy || !!pending}
              onChange={e => {
                const next = e.target.value as Decision | "";
                if (next !== action) {
                  choose(next);
                  locate(undefined);
                  explain("");
                  write("");
                  invalid("");
                }
              }}>
              <option value="">Selecciona una acción</option>
              {choices.map(choice => <option key={choice} value={choice}>{rules[choice].title}</option>)}
            </WrappedSelect>
          </label>
          {action && <>
            <p>{rules[action].effect}</p>
            {action === "Observar" && <ChangeLocation count={entry.numeroLineas} disabled={!!busy || !!pending}
              value={place} onChange={next => { locate(next); explain(""); }} error={placeProblem} />}
            <label>{action === "Observar" ? "Indica el cambio necesario" :
              required(action) ? "Motivo obligatorio" : "Comentario opcional"}
              <textarea ref={input} value={reason}
                placeholder={action === "Observar" ? "Ej. Cambia la cantidad de 40 a 4 según la cotización." : "Hasta 1 000 caracteres"} required={required(action)} aria-describedby="approval-help"
                aria-invalid={!!field} disabled={!!busy || !!pending}
                onChange={e => { write(e.target.value); invalid(""); }} />
            </label>
            <small hidden={!field} id="approval-help" className={field ? "error" : ""}>{field || "Hasta 1 000 caracteres."}</small>
          </>}
          {pending ? <>
            <small>Referencia {pending.data.referenciaOperacion}</small>
            <div className="actions">
              <button disabled={!!busy} onClick={() => decide(pending.data, true)}>Consultar decisión</button>
              {pending.missing && !frozen && <button disabled={!!busy} onClick={() => decide(pending.data)}>Reintentar la misma operación</button>}
            </div>
          </> : <div className="actions">
            <SaveForLater draft={copy} fields={proposal} leave={() => close()} disabled={!!busy} />
            <button disabled={!action || !!busy} className="primary" onClick={review}>Revisar decisión</button>
          </div>}
        </div> : <p>Solo consulta. Tu perfil no tiene acciones disponibles para esta etapa.</p>)}
      </div>
      <ReviewHistory events={dossier.events} />
    </>}
    {dialog && <Dialog title={rules[dialog.accion].title} close={() => confirm(undefined)}>
      <p>{requestContext(entry)}. Revisión {entry.revisionActual} por <strong>{entry.montoAnual} {entry.moneda}</strong></p>
      <small>Solicitud {shortKey(entry.requerimientoId)}</small>
      <RequestRefs row={entry} />
      {dialog.ubicacion && <p><strong>{locationLabel(dialog.ubicacion)}</strong></p>}
      {dialog.motivo && <p className="approval-reason">{dialog.motivo}</p>}
      <p>{rules[dialog.accion].effect}</p>
      <div className="actions">
        <button onClick={() => confirm(undefined)}>Cancelar</button>
        {frozen && <p role="alert">La solicitud ya no admite decisiones.</p>}
        <button disabled={frozen} className={dialog.accion === "Rechazar" ? "danger" : "primary"} onClick={() => { confirm(undefined); void decide(dialog); }}>Confirmar decisión</button>
      </div>
    </Dialog>}
  </section>;
}
