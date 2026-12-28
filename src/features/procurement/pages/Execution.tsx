import { useFormDraft } from "../../../shared/ui/FormDraft";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePortal } from "../../../shared/auth/context";
import { execution, rejection } from "../api/execution";
import { ExecutionHistory } from "../components/ExecutionHistory";
import { MovementDialog, type Pending } from "../components/MovementDialog";
import { PurchaseFile } from "../components/PurchaseFile";
import { available, remaining, reconcile, stages, type Command, type Execution as History, type Movement, type Target } from "../model/execution";
import { canStart, type PurchaseRecord } from "../model/purchases";
import "./execution.css";

type Props = {
  file: PurchaseRecord;
  warn: (message: string | null) => void;
  refreshAccess: () => void;
  back: () => void;
};

export function Execution({ file, warn, refreshAccess, back }: Props) {
  const { api, session } = usePortal();
  const [lifetime] = useState(() => new AbortController());
  const service = useMemo(() => execution(api, session, file, lifetime.signal), [api, session, file, lifetime]);
  const [data, show] = useState<History>();
  const [target, choose] = useState<Target>();
  const [pending, track] = useState<Pending>();
  const [busy, wait] = useState("Consultando ejecución…");
  const [error, fail] = useState("");
  const [status, report] = useState("");
  const notice = useRef<HTMLParagraphElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const locked = useRef(false);
  const closed = useRef<Pending | undefined>(undefined);
  const enabled = canStart(session);
  const balance = target && data?.balances.get(target.origenId);
  const revision = balance && [available(balance), remaining(balance), ...balance.children].join("/");
  const other = target && balance?.origin?.tipo === "orden" && balance.children.includes(target.tipo)
    ? balance.children.find(type => type !== target?.tipo) : undefined;
  const copy = useFormDraft(["movimiento", data?.expedienteId, data?.solicitudId, target?.tipo, target?.origenId], revision);
  const alternative = useFormDraft(["movimiento", data?.expedienteId, data?.solicitudId, other, target?.origenId], revision);

  useEffect(() => {
    if (busy || target) return;
    if (error || status) notice.current?.focus();
    else heading.current?.focus();
  }, [busy, error, status, target]);

  async function run(sent?: Command, lookup = false) {
    if (locked.current || lifetime.signal.aborted) return;
    locked.current = true;
    fail("");
    report("");
    wait(sent && !lookup ? "Registrando documento…" : "Consultando ejecución…");
    // Los reintentos conservan las copias concretas aceptadas antes del primer envío.
    const finish = pending?.finish ?? (() => {
      copy.forget();
      if (other && alternative.saved) alternative.forget();
    });
    if (sent) track({ sent, finish });
    let received: Movement | undefined;
    let refused: string | undefined;
    try {
      if (!await service.verify()) {
        if (!lifetime.signal.aborted) refreshAccess();
        return;
      }
      if (sent && !lookup && data) {
        try { received = await service.submit(data, sent); }
        catch (e) { refused = rejection(e); }
        wait("Verificando el historial…");
      }
      const current = await service.read();
      const saved = data && reconcile(data, current, sent ?? closed.current?.sent, received);
      show(current);
      if (!sent) {
        if (saved) closed.current?.finish();
        closed.current = undefined;
        return;
      }
      if (saved && !refused) {
        finish();
        track(undefined);
        choose(undefined);
        report("Registro " + saved.registroId + " confirmado. " + stages[saved.tipo] + " " + saved.numero + ".");
      } else if (refused) {
        track(undefined);
        fail(refused);
      } else {
        track({ sent, finish, retry: true });
        fail("Aún no consta la referencia. Puedes consultar de nuevo o repetir exactamente la misma operación.");
      }
    } catch {
      if (refused) {
        track(undefined);
        fail(refused + " No se pudo actualizar el historial. Se conserva el último saldo confirmado.");
      } else if (sent) fail("No se pudo verificar el resultado. Consulta la referencia antes de continuar.");
      else fail("No se pudo verificar la ejecución. Actualiza el historial antes de continuar.");
    } finally {
      locked.current = false;
      wait("");
    }
  }

  useEffect(() => {
    void run();
    return () => lifetime.abort();
  }, [service]);

  return <div className="purchase-workspace">
    <div className="purchase-heading">
      <div>
        <h2 tabIndex={-1} ref={heading}>Ejecución de la compra</h2>
        {!enabled && <small>Solo consulta</small>}
      </div>
      <div className="actions">
        <button onClick={back}>Volver a compras</button>
        <button disabled={!!busy} onClick={() => void run()}>Actualizar historial</button>
      </div>
    </div>
    {!target && (error || busy || status) && <p tabIndex={-1} ref={notice} className={error ? "error" : ""}
      role={error ? "alert" : "status"}>{error || busy || status}</p>}
    <PurchaseFile record={file} />
    {data && <ExecutionHistory data={data} disabled={!!busy || !!error && !target}
      select={enabled ? origin => { report(""); choose(origin); } : undefined} />}
    {target && data && <MovementDialog copy={copy} other={other} alternative={alternative.saved} warn={warn} target={target} data={data} pending={pending}
      busy={busy} error={error} submit={run} close={() => {
        choose(undefined);
        track(undefined);
        fail("");
        if (pending) {
          closed.current = pending;
          void run();
        }
      }} />}
  </div>;
}
