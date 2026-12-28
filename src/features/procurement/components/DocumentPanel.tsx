import { useFormDraft, useFormReader } from "../../../shared/ui/FormDraft";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "../../../shared/api/client";
import { usePortal } from "../../../shared/auth/context";
import { documentError, documents } from "../api/documents";
import { canAttach, description, InputError, obsolete, type Entry, type History } from "../model/documents";
import { begin, prepare, recover, requiresFile, type Draft } from "../model/upload";
import { check, type PurchaseRecord } from "../model/purchases";
import { PurchaseFile } from "./PurchaseFile";
import { UploadForm } from "./UploadForm";
import { VersionRow } from "./VersionRow";
import "./documents.css";

type Props = {
  file: PurchaseRecord; warn: (message: string | null) => void; refreshAccess: () => void; back: () => void;
};
const warning = "Se perderá la selección local. Conserva la referencia si hay una carga en curso. ¿Quieres salir?";
const unavailable = "No se pudo actualizar el historial. Inténtalo de nuevo.";

export function DocumentPanel({ file, warn, refreshAccess, back }: Props) {
  const { session, api } = usePortal();
  const folder = file.proceso.expedienteId;
  const [lifetime] = useState(() => new AbortController());
  const service = useMemo(() => documents(api, session, lifetime.signal, folder), [api, session, lifetime, folder]);
  const writable = canAttach(session);
  const [history, show] = useState<History>();
  const [cursors, position] = useState<string[]>([]);
  const [draft, edit] = useState<Draft>();
  const read = useFormReader();
  const copy = useFormDraft(["documento", folder, draft?.target?.documentoId], draft?.target?.revisionActual);
  const [busy, wait] = useState("Consultando el historial…");
  const [status, report] = useState("");
  const [error, fail] = useState("");
  const locked = useRef(false);
  const notice = useRef<HTMLParagraphElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const table = useRef<HTMLHeadingElement>(null);
  const dirty = !!draft && !!(draft.file || draft.request ||
    draft.from !== (copy.saved?.desde ?? "") || draft.to !== (copy.saved?.hasta ?? ""));

  useLayoutEffect(() => {
    warn(dirty ? warning : null);
    return () => warn(null);
  }, [dirty, warn]);

  useEffect(() => {
    if (!busy && error) notice.current?.focus();
  }, [busy, error]);

  async function run(message: string, task: () => Promise<void>) {
    if (locked.current || lifetime.signal.aborted) return;
    locked.current = true;
    wait(message);
    fail("");
    report("");
    try {
      if (!await service.verify()) {
        if (!lifetime.signal.aborted) refreshAccess();
        return;
      }
      await task();
    } catch (e) {
      if (!lifetime.signal.aborted)
        fail(e instanceof InputError ? e.message : documentError(e) ?? "No se pudo comprobar el acceso o leer los datos. Inténtalo de nuevo.");
    } finally {
      locked.current = false;
      wait("");
    }
  }

  async function load(stack: string[], focus = false) {
    try {
      const latest = await service.list(stack.at(-1));
      show(latest);
      position(stack);
      if (focus) table.current?.focus();
    } catch {
      show(undefined);
      throw new InputError(unavailable);
    }
  }

  function refresh(stack: string[] = []) {
    void run("Comprobando las versiones en el almacén…", () => load(stack, true));
  }

  useEffect(() => {
    heading.current?.focus();
    void run("Consultando el historial…", () => load([]));
    return () => lifetime.abort();
  }, [service]);

  function start(row?: Entry) {
    fail("");
    report("");
    const initial = begin(row);
    const saved = !initial.request && read(["documento", folder, row?.documentoId], row?.revisionActual);
    edit(saved ? { ...initial, from: saved.desde ?? "", to: saved.hasta ?? "" } : initial);
  }
  function cancel() {
    if (dirty && !window.confirm(warning)) return;
    edit(undefined);
    refresh();
  }

  async function transfer(current: Draft) {
    let request = current.request;
    const withFile = requiresFile(current);
    if (withFile) request = await prepare(current);
    check(request);
    const attempt: Draft = { ...current, request, action: "lookup", checkedFile: !!current.file };
    edit(attempt);
    // Una vez registrada, la vigencia se recupera del historial aunque fallen el PUT y la consulta.
    // Al reanudar desde el historial no se toca una copia posterior del mismo documento.
    const registered = () => {
      if (copy.saved && (!current.request || !current.target || current.target.version)) copy.forget();
    };
    let result: Entry | undefined;
    let problem: unknown;
    try {
      if (current.action === "confirm") {
        wait("Verificando la versión transferida…");
        result = await service.confirm(request);
      } else if (withFile) {
        if (["new", "restart", "register"].includes(current.action)) {
          wait("Registrando el intento…");
          result = await service.register(request);
          registered();
        }
        if (!result || (result.estadoCarga === "pendiente" && !obsolete(result))) {
          wait("Enviando el archivo y verificando su huella…");
          result = await service.transfer(request, current.file!);
        }
      }
    } catch (e) {
      if (lifetime.signal.aborted) return;
      result = undefined;
      problem = e;
      if (e instanceof ApiError && [400, 403, 404, 409, 413, 415, 422].includes(e.status) &&
        (e.problem as { code?: string })?.code !== "ESTADO_CARGA_INVALIDO") {
        edit({ ...attempt, action: "stale" });
        fail(documentError(e) ?? "La operación fue rechazada. Consulta el historial.");
        return;
      }
    }
    if (!result) {
      wait("Consultando el intento por referencia…");
      try {
        result = await service.lookup(request);
        if (result) registered();
      } catch {
        fail("No se pudo verificar el resultado. Consulta el intento antes de volver a enviar el archivo.");
        return;
      }
    }
    if (!result) {
      edit({ ...attempt, action: current.file ? "register" : "lookup" });
      fail("No consta el intento en el expediente. Comprueba la referencia antes de continuar.");
      return;
    }
    if (!result.version) {
      const next = recover(result);
      edit({ ...attempt, target: result, action: next.action });
      fail([next.action === "restart" ? undefined : documentError(problem), next.message].filter(Boolean).join(" "));
      return;
    }
    edit(undefined);
    report(result.nombre + ". Versión " + result.version + " confirmada. " + description(result) + ".");
    await load([]);
    heading.current?.focus();
  }

  function download(row: Entry) {
    void run("Verificando tamaño y huella antes de descargar…", async () => {
      try {
        const blob = await service.download(row);
        if (lifetime.signal.aborted) return;
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = row.nombre;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        report("Descarga verificada de " + row.nombre + ", versión " + row.version);
      } catch (e) {
        if (lifetime.signal.aborted) return;
        const message = documentError(e) ?? "No se pudo verificar la descarga. Vuelve a consultar el historial.";
        try { await load(cursors); } catch { fail(message + " " + unavailable); return; }
        fail(message);
      }
    });
  }

  return <div className="purchase-workspace documents">
    <div className="purchase-heading">
      <h2 tabIndex={-1} ref={heading}>Documentos del expediente</h2>
      <button disabled={!!busy || !!draft} onClick={back}>Volver a compras</button>
    </div>
    <PurchaseFile record={file} />
    {(busy || status) && <p role="status">{busy || status}</p>}
    {error && <p ref={notice} role="alert" tabIndex={-1} className="error">{error}</p>}
    {draft ? <UploadForm copy={copy} draft={draft} change={edit} busy={!!busy} cancel={cancel}
      pause={() => { edit(undefined); refresh(cursors); }}
      send={() => void run("Comprobando el intento…", () => transfer(draft))} /> :
      <section className="surface document-history" aria-labelledby="history-heading">
        <div className="purchase-heading">
          <div>
            <h3 id="history-heading" ref={table} tabIndex={-1}>Historial documental</h3>
            {!writable && <small>Solo consulta de documentos.</small>}
          </div>
          <div className="document-buttons">
            <button disabled={!!busy} onClick={() => refresh()}>Actualizar historial</button>
            {writable && <button className="primary" disabled={!!busy || !history} onClick={() => start()}>Adjuntar documento</button>}
          </div>
        </div>
        {history && !history.items.length && <p>No hay documentos en esta página.</p>}
        {history?.items.map(row => <VersionRow key={row.referenciaOperacion} item={row} disabled={!!busy}
          writable={writable} upload={() => start(row)} download={() => download(row)} />)}
        {history && (history.next || cursors.length > 0) && <div className="pager">
          <button disabled={!!busy || !cursors.length} onClick={() => refresh(cursors.slice(0, -1))}>Anterior</button>
          <span>Página {cursors.length + 1}</span>
          <button disabled={!!busy || !history.next} onClick={() => refresh([...cursors, history.next!])}>Siguiente</button>
        </div>}
      </section>}
  </div>;
}
