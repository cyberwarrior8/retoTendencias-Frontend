import { useFormDraft } from "../../../shared/ui/FormDraft";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePortal } from "../../../shared/auth/context";
import { purchases, rejection, resolve } from "../api/purchases";
import { PurchaseDialog, type Selection } from "../components/PurchaseDialog";
import { DocumentPanel } from "../components/DocumentPanel";
import { PurchaseFile } from "../components/PurchaseFile";
import { PurchaseLists } from "../components/PurchaseLists";
import { canStart, check, type Intent, type PurchaseRecord, type Workspace } from "../model/purchases";
import { Execution } from "./Execution";
import "./purchases.css";

type Props = { warn: (message: string | null) => void; refreshAccess: () => void };
type Pending = { intent: Intent; retry?: boolean };

export function Purchases({ warn, refreshAccess }: Props) {
  const { session, api } = usePortal();
  const [lifetime] = useState(() => new AbortController());
  const service = useMemo(() => purchases(api, session, lifetime.signal), [api, session, lifetime]);
  const [data, show] = useState<Workspace>();
  const [file, select] = useState<PurchaseRecord>();
  const [panel, openPanel] = useState<"ejecucion" | "documentos">();
  const [choice, ask] = useState<Selection>();
  const [pending, track] = useState<Pending>();
  const [busy, wait] = useState("Consultando el plan publicado…");
  const [error, fail] = useState("");
  const [status, report] = useState("");
  const locked = useRef(false);
  const notice = useRef<HTMLParagraphElement>(null);
  const filePanel = useRef<HTMLDivElement>(null);
  const disabled = !!busy || !!pending;
  const enabled = canStart(session);
  const selectedLine = choice && "line" in choice ? choice.line
    : pending?.intent.kind === "open" ? pending.intent.line : undefined;
  const copy = useFormDraft(["expediente", selectedLine?.versionId, selectedLine?.grupoId], selectedLine?.revisionPublicada);

  useLayoutEffect(() => {
    if (choice) return;
    warn(pending ? "La operación sigue sin verificar. Conserva la referencia antes de salir. ¿Quieres salir?" : null);
    return () => warn(null);
  }, [pending, choice, warn]);

  useEffect(() => {
    if (busy) return;
    if (error) notice.current?.focus();
    else if (file) filePanel.current?.focus();
  }, [busy, error, file, panel]);

  async function run(message: string, execute: () => Promise<void>, onFailure: () => void) {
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
      await execute();
    } catch {
      if (!lifetime.signal.aborted) onFailure();
    } finally {
      locked.current = false;
      wait("");
    }
  }

  function refresh(target = file) {
    void run("Consultando líneas y expedientes…", async () => {
      const latest = await service.load();
      const record = latest.records.find(r => r.proceso.procesoId === target?.proceso.procesoId);
      if (target) check(record);
      show(latest);
      select(record);
    }, () => {
      show(undefined);
      fail("No se pudo verificar el plan y sus expedientes. Actualiza las compras antes de continuar.");
    });
  }

  useEffect(() => {
    refresh();
    return () => lifetime.abort();
  }, [service]);

  function consult(row: PurchaseRecord) {
    void run("Consultando la solicitud registrada…", async () => {
      const current = await service.detail(row);
      select(current);
      report("Solicitud " + current.solicitud!.numero + " verificada en el expediente " + current.proceso.expedienteId + ".");
    }, () => fail("No se pudo verificar la solicitud. Conservamos la última ficha confirmada."));
  }

  function submit(intent: Intent, lookup = false) {
    if (locked.current) return;
    ask(undefined);
    track({ intent });
    let receipt: PurchaseRecord | undefined;
    let refused: string | undefined;
    void run(lookup ? "Buscando la referencia…" : "Registrando la operación…", async () => {
      if (!lookup) {
        try { receipt = await service.submit(intent); }
        catch (e) { refused = rejection(e); }
      }
      if (!receipt && !refused) {
        wait("Comprobando si se registró la operación…");
        receipt = await service.receipt(intent);
      }
      if (receipt && intent.kind === "open") copy.forget();
      const latest = await service.load();
      const outcome = resolve(intent, latest, receipt, refused);
      if (!receipt && outcome.confirmed && intent.kind === "open") copy.forget();
      show(latest);
      select(outcome.record);
      track(outcome.retry ? { intent, retry: true } : undefined);
      if (outcome.confirmed) report(intent.kind === "open" ?
        "Proceso confirmado. Revisa el expediente antes de generar la solicitud." : "Solicitud confirmada.");
      else fail(outcome.error ?? "Aún no consta el resultado. Puedes consultar de nuevo o repetir la misma operación.");
    }, () => {
      if (receipt || refused) {
        track(undefined);
        select(receipt);
        show(undefined);
        fail((refused ?? "Operación confirmada.") + " No se pudo actualizar la lista. Actualiza las compras.");
      } else fail("No se pudo verificar el resultado. Consulta la referencia antes de continuar.");
    });
  }

  if (panel === "ejecucion" && file?.solicitud)
    return <Execution file={file} warn={warn} refreshAccess={refreshAccess} back={() => openPanel(undefined)} />;
  if (panel === "documentos" && file)
    return <DocumentPanel file={file} warn={warn} refreshAccess={refreshAccess} back={() => openPanel(undefined)} />;

  return <div className="purchase-workspace">
    <div className="purchase-heading">
      <div>
        <h2>{session.institucion}</h2>
        {!enabled && <small>Solo consulta de líneas y expedientes.</small>}
      </div>
      <button disabled={disabled} onClick={() => refresh()}>Actualizar compras</button>
    </div>
    {(busy || status) && <p role="status">{busy || status}</p>}
    {error && <p role="alert" className="error" tabIndex={-1} ref={notice}>{error}</p>}
    {pending && <section className="surface">
      <h2>{pending.intent.kind === "open" ? "Creación de expediente" : "Solicitud"} por verificar</h2>
      {pending.intent.kind === "open"
        ? <p>Versión {pending.intent.line.versionId} Grupo {pending.intent.line.grupoId} con modalidad {pending.intent.data.modalidad}</p>
        : <p>Expediente {pending.intent.purchase.expedienteId} del proceso {pending.intent.purchase.numero}</p>}
      <small>Referencia {pending.intent.data.referenciaOperacion}</small>
      <div className="actions">
        <button disabled={!!busy} onClick={() => submit(pending.intent, true)}>Consultar resultado</button>
        {pending.retry && <button disabled={!!busy} onClick={() => submit(pending.intent)}>Reintentar la misma operación</button>}
      </div>
    </section>}
    {file && <div ref={filePanel} tabIndex={-1}>
      <PurchaseFile record={file} methods={data?.methods}>
        <div className="actions">
          {file.solicitud ? <button disabled={disabled} onClick={() => consult(file)}>Consultar {file.solicitud.numero}</button>
            : enabled && <button className="primary" disabled={disabled || !data}
              onClick={() => ask({ record: file })}>Generar solicitud</button>}
          {file.solicitud && <button disabled={disabled} onClick={() => openPanel("ejecucion")}>Ver ejecución</button>}
          <button disabled={disabled} onClick={() => openPanel("documentos")}>Ver documentos</button>
        </div>
      </PurchaseFile>
    </div>}
    {data && <PurchaseLists data={data} enabled={enabled} disabled={disabled}
      start={line => ask({ line })} select={refresh} />}
    {choice && data && <PurchaseDialog copy={copy} warn={warn} choice={choice} methods={data.methods} close={() => ask(undefined)} send={submit} />}
  </div>;
}
