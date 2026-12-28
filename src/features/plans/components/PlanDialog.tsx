import { SaveForLater, type FormDraft } from "../../../shared/ui/FormDraft";
import { civilInterval } from "../../../shared/references";
import { References } from "../../../shared/ui/References";
import { useRef, useState } from "react";
import { usePortal } from "../../../shared/auth/context";
import { Dialog } from "../../../shared/ui";
import type { View } from "../api/versions";
import { command, title, validateReason, type Action, type Intent } from "../model/versions";

export function PlanDialog({ copy, view, action, close, send }: {
  copy: FormDraft; view: View; action: Action; close: () => void; send: (intent: Intent) => void;
}) {
  const { session } = usePortal();
  const [reason, write] = useState(copy.saved?.motivo ?? "");
  const [error, setError] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const { history, selected } = view;
  const latest = history.versiones[0];
  const restore = action === "Recuperar";
  return <Dialog title={title(action)} close={close}>
    <p>{session.institucion}</p><p>Ejercicio {history.period.anio}, {civilInterval(history.period)}</p>
    <References values={{ Periodo: history.period.periodoId }} />
    <p><strong>Versión {selected.versionId}. Revisión {selected.revision} por {selected.total} {selected.moneda}</strong></p>
    <small>Corte {selected.corte}</small>
    {restore ? <p>Se creará una candidata a partir de este corte. La última versión es la {latest.versionId},
      revisión {latest.revision}. La publicación vigente y sus compras se conservan.</p>
      : action === "AprobarVersion" ? <p>Tras aprobar esta revisión quedará pendiente la publicación interna.</p>
      : <p>Esta versión pasará a ser la publicación vigente para Compras. Los vínculos anteriores se conservan.
        No se enviarán archivos.</p>}
    <form onSubmit={e => {
      e.preventDefault();
      const problem = validateReason(action, reason);
      if (problem) { setError(problem); field.current?.focus(); return; }
      send(command(session, history, selected, action, reason));
    }}>
      <label>{restore ? "Motivo obligatorio" : "Comentario opcional"}
        <textarea ref={field} placeholder="Hasta 1 000 caracteres" value={reason} aria-required={restore} aria-invalid={!!error}
          aria-describedby="reason-help" onChange={e => { write(e.target.value); setError(""); }} />
      </label>
      <small hidden={!error} className={error ? "error" : ""} id="reason-help">{error || "Hasta 1 000 caracteres."}</small>
      <div className="actions">
        <button type="button" onClick={close}>Cancelar</button>
        <SaveForLater draft={copy} fields={{ motivo: reason }} leave={close} />
        <button className="primary">Confirmar {restore ? "recuperación" :
          action === "AprobarVersion" ? "aprobación" : "publicación"}</button>
      </div>
    </form>
  </Dialog>;
}
