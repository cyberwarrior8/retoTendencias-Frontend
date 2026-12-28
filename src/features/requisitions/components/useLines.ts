import { useEffect, useMemo, useState } from "react";
import { ApiError } from "../../../shared/api/client";
import type { Details, Result } from "../api/lines";
import { editedLines, intent, sameLines, validate, type Intent, type Issue, type Line, type Snapshot } from "../model/lines";
import { rejection } from "../model/rejection";

type Pending = { action: Intent; missing?: boolean; revision?: string };
type Sent = Extract<Result, { type: "send" }>["receipt"];

export function useLines(id: string, service: Details, verify: () => Promise<boolean>) {
  const [source, load] = useState<Snapshot>();
  const [proposal, set] = useState<Line[]>([]);
  const lines = useMemo(() => source ? editedLines(source.lines, proposal) : proposal, [source, proposal]);
  const [row, select] = useState(0);
  const [issue, fail] = useState<Issue>();
  const [notice, report] = useState("");
  const [operation, wait] = useState<false | "read" | "write">("read");
  const busy = !!operation;
  const [pending, track] = useState<Pending>();
  const [receipt, sent] = useState<Sent>();
  const [stale, compare] = useState<Snapshot | "unknown">();
  const [blocked, block] = useState(false);
  const [attempt, refresh] = useState(0);

  useEffect(() => {
    let active = true;
    async function open() {
      if (!await verify() || !active) return;
      const data = await service.snapshot(id);
      if (active) { load(data); set(data.lines); block(data.header.estadoPeriodo !== "abierto"); }
    }
    wait("read");
    fail(undefined);
    open().catch(error => {
      if (active) fail({ message: error instanceof ApiError && error.status === 404 ?
        "El requerimiento ya no está disponible como borrador." : "No se pudo consultar el detalle vigente. Vuelve a intentarlo." });
    }).finally(() => { if (active) wait(false); });
    return () => { active = false; };
  }, [attempt, id, service, verify]);

  function change(next: Line[], index: number) {
    set(next);
    select(Math.min(index, Math.max(0, next.length - 1)));
    report("");
    fail(undefined);
  }

  function apply(snapshot: Snapshot) {
    load(snapshot);
    change(snapshot.lines, 0);
  }

  function reject(problem: Issue) {
    report("");
    fail(problem);
    if (problem.row !== undefined && lines[problem.row]) select(problem.row);
  }

  async function conflict() {
    wait("read");
    try {
      compare("unknown");
      const latest = await service.snapshot(id);
      compare(latest);
      reject({ message: "Otra sesión modificó el borrador. Se conserva tu propuesta." });
    } catch {
      reject({ message: "El borrador cambió o ya no es editable. No se pudo consultar su versión actual. Se conservan tus datos." });
    } finally { wait(false); }
  }

  function resolve(keep: boolean) {
    if (!source || !stale || stale === "unknown" || keep && !sameLines(source.lines, stale.lines)) return;
    change(keep ? lines : stale.lines, row);
    load(stale);
    compare(undefined);
    report(keep ? "Se conservó tu propuesta sobre la cabecera actual. Revísala antes de guardar."
      : "Se cargó la versión actual.");
  }

  async function checkPeriod() {
    if (!source) return;
    wait("read");
    try {
      if (!await verify()) return;
      if (await service.periodOpen(source.header)) {
        block(false);
        fail(undefined);
        report("El periodo admite captura. Puedes continuar.");
      } else reject({ message: "El periodo sigue cerrado, suspendido o fuera de plazo." });
    } catch {
      reject({ message: "No se pudo comprobar la vigencia. Vuelve a intentarlo." });
    } finally { wait(false); }
  }

  async function afterSave(action: Intent, revision: string) {
    try {
      const latest = await service.snapshot(id);
      if (BigInt(latest.header.revision) < BigInt(revision)) throw new Error("Revisión anterior");
      load(latest);
      change(latest.lines, row);
      track(undefined);
      report(latest.header.revision === revision ? "Detalle guardado. Revisión " + revision + "."
        : "Guardaste la revisión " + revision + ". Ahora está vigente la revisión " + latest.header.revision + ".");
    } catch {
      track({ action, revision });
      reject({ message: "Se guardó la revisión " + revision + ". Falta consultar la versión actual del borrador." });
    }
  }

  async function submit(action: Intent, lookup = false) {
    if (!source) return;
    wait("write");
    report("");
    fail(undefined);
    try {
      try {
        if (!await verify()) return;
      } catch {
        reject({ message: "No se pudo comprobar el acceso. Vuelve a intentarlo." });
        return;
      }
      if (lookup && pending?.revision) {
        await afterSave(action, pending.revision);
        return;
      }
      let result: Result;
      try {
        result = await service.execute(source.header, action, lookup);
      } catch (error) {
        const issue = rejection(error);
        if (!lookup && issue) {
          track(undefined);
          if (issue.code === "REVISION_OBSOLETA") await conflict();
          else {
            if (issue.code === "PERIODO_NO_DISPONIBLE") block(true);
            reject(issue);
          }
          return;
        }
        if (lookup) {
          const missing = error instanceof ApiError && error.status === 404;
          track({ action, missing });
          reject({ message: missing ? "La operación aún no aparece. Consulta de nuevo o repite el mismo envío."
            : "No se pudo verificar el resultado. Consulta la operación antes de continuar." });
          return;
        }
        // Un corte tras la escritura no implica que se haya revertido.
        track({ action });
        await submit(action, true);
        return;
      }
      if (result.type === "send") sent(result.receipt);
      else await afterSave(action, result.revision);
    } finally { wait(false); }
  }

  function start(reason?: string) {
    if (!source || pending || stale || busy || blocked) return;
    const problem = validate(lines);
    if (problem) reject(problem);
    else void submit(intent(source, lines, reason));
  }

  return {
    source, row, lines, busy, writing: operation === "write", blocked, receipt, stale, pending, issue, notice,
    block, apply, change, select, start, submit, resolve, conflict, checkPeriod, retry: () => refresh(n => n + 1),
  };
}
