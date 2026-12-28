import { FileInput } from "../../../shared/ui/FileInput";
import { SaveForLater, type FormDraft } from "../../../shared/ui/FormDraft";
import { References } from "../../../shared/ui/References";
import { fileSize } from "../../../shared/lib/fileSize";
import { useEffect, useRef } from "react";
import { commands, requiresFile, type Draft } from "../model/upload";

type Props = {
  draft: Draft; busy: boolean; copy: FormDraft; change: (draft: Draft) => void;
  pause: () => void; cancel: () => void; send: () => void;
};

export function UploadForm({ copy, draft, busy, change, pause, cancel, send }: Props) {
  const { target, request, action, file } = draft;
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus(); }, []);
  return <form className="surface document-form" onSubmit={event => { event.preventDefault(); send(); }}>
    <h3 ref={title} tabIndex={-1}>{!target ? "Adjuntar documento" : target.version ? "Nueva versión" : "Revisar carga"}</h3>
    {target && <>
      <small>{target.nombre}. Revisión actual {target.revisionActual}</small>
      <References values={{ Documento: target.documentoId }} />
    </>}
    {request && <div className="document-reference">
      <strong>{request.body.nombre} ({fileSize(Number(request.body.longitud))})</strong>
      <small>Referencia {request.body.referenciaOperacion}</small>
      <small>SHA-256 {request.body.sha256}</small>
    </div>}
    {action === "restart" && !draft.checkedFile &&
      <p>Selecciona el archivo original. Se registrará otro intento sin borrar el anterior.</p>}
    {requiresFile(draft) && !draft.checkedFile && <label>Archivo
      <FileInput accept=".txt,.pdf" selected={file} hint="PDF o TXT (UTF-8), hasta 5 MB" disabled={busy} onChange={event =>
        change({ ...draft, file: event.currentTarget.files?.[0] })} />
    </label>}
    {file && (!requiresFile(draft) || draft.checkedFile) && <small>Se conserva {file.name} ({fileSize(file.size)})</small>}
    {request ? <small>Vigencia {draft.from || "Sin inicio"} — {draft.to || "Sin fin"}</small> : <>
      <div className="document-dates">
        <label>Vigente desde<input type="date" min="0001-01-01" max="9999-12-31" disabled={busy} value={draft.from}
          onChange={event => change({ ...draft, from: event.target.value })} /></label>
        <label>Vigente hasta<input type="date" min="0001-01-01" max="9999-12-31" disabled={busy} value={draft.to}
          onChange={event => change({ ...draft, to: event.target.value })} /></label>
      </div>
    </>}
    <div className="actions">
      <button type="button" disabled={busy} onClick={cancel}>Volver al historial</button>
      {!request && <SaveForLater draft={copy} disabled={busy} hasFile={!!file} leave={pause}
        fields={{ desde: draft.from, hasta: draft.to }} />}
      {commands[action] && <button className="primary" disabled={busy}>{commands[action]}</button>}
    </div>
  </form>;
}
