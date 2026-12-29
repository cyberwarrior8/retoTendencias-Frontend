import { useRelatedCopies } from "./relatedCopies";
import { SaveForLater, useFormDraft, useFormReader, useLastForm, type FormDraft } from "../../../shared/ui/FormDraft";
import { useFiscalRefresh } from "../../periods";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ApiError } from "../../../shared/api/client";
import { confirmed, type Attempt, type Header, type Options, type Service } from "../api/headers";
import { attempt, fields, fixed, initial, merge, problem, select, validate, values, type Failure, type Values } from "../model/headers";
import { Changes, HeaderFields, Summary } from "./HeaderFields";

type Props = {
  service: Service; options: Options; opened?: Header; period?: string;
  close: () => void; showDetail?: (id: string) => void;
  warn?: (message: string | null) => void; verify?: () => Promise<boolean>;
};
type Pending = { request: Attempt; missing?: boolean; saved?: Header };

type Edition = { data: Values; entry: Values; partial?: FormDraft; modified: boolean };

function scope(data: Partial<Values>) {
  return data.periodoId || "ejercicio-" + (data.ejercicioId ?? "");
}

function resume(data: Values, saved?: Partial<Values>, existing = false) {
  if (!saved) return data;
  for (const key of fields) {
    const value = saved[key];
    if (value !== undefined && (!existing || !fixed(key))) data[key] = value;
  }
  return data;
}

function unavailablePeriod(refs: Options, draft: Values) {
  return !!draft.ejercicioId && !refs.periodos.some(p =>
    p.parent === draft.ejercicioId && (!draft.periodoId || p.id === draft.periodoId));
}

export function HeaderEditor({ service, options, opened, period, close, showDetail, warn, verify }: Props) {
  const [refs, replace] = useState(options);
  const [calendarFailed, setCalendarFailed] = useState(false);
  const [source, edit] = useState(opened);
  const recent = useLastForm(["cabecera", null]);
  const read = useFormReader();
  const [draft, setDraft] = useState(() => {
    if (opened) return resume(values(opened), read(["cabecera", opened.requerimientoId, null], opened.revision), true);
    const data = initial(options, period);
    return resume(data, read(["cabecera", null, period || scope(recent ?? data)]));
  });
  const related = useRelatedCopies("cabecera", source?.requerimientoId, source?.revision);
  const active = useFormDraft(["cabecera", source?.requerimientoId, source ? null : scope(draft)], source?.revision);
  const [edits, remember] = useState(() => new Map<string, Edition>());
  const [entry, enter] = useState(() => initial(options, period));
  const [partial, move] = useState<FormDraft>();
  // Solo trasladar una copia incompleta al completar un periodo que aún no tiene copia.
  // La papelera siempre quita únicamente el contenido mostrado.
  const copy: FormDraft = partial ? {
    ...active,
    save: data => active.save(data) && partial.forget(),
  } : active;
  const [operation, wait] = useState<false | "read" | "write">(false);
  const busy = !!operation;
  const [issue, fail] = useState<Failure>();
  const [notice, report] = useState("");
  const [pending, track] = useState<Pending>();
  const [stale, conflict] = useState(false);
  const [current, compare] = useState<Header>();
  const form = useRef<HTMLFormElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus(); }, []);
  const feedback = useRef<HTMLParagraphElement>(null);
  const [tick, check] = useState(0);
  useFiscalRefresh(() => check(n => n + 1), busy);
  useEffect(() => {
    if ((!tick && !pending) || busy) return;
    let current = true;
    service.options().then(data => {
      if (current) {
        replace(data);
        setCalendarFailed(false);
      }
    }).catch(() => {
      // Una consulta fallida no invalida las etiquetas de la última lectura confirmada.
      if (current) setCalendarFailed(true);
    });
    return () => { current = false; };
  }, [service, tick, busy, pending]);

  const unavailable = source && (calendarFailed || unavailablePeriod(refs, values(source)));
  // Una actualización del calendario nunca traslada una propuesta a otro periodo.
  const closed = !source && !calendarFailed && unavailablePeriod(refs, draft);
  const correction = opened && opened.estado !== "borrador";
  const retryAllowed = !calendarFailed && pending && refs.periodos.some(p => p.id === String(pending.request.data.periodoId) &&
    p.parent === String(pending.request.data.ejercicioId));
  const original = source ? values(source) : initial(options, period);
  const dirty = fields.some(f => original[f] !== draft[f]);
  const elsewhere = Array.from(edits.values()).some(item => item.modified);
  const canFinish = () => !elsewhere || window.confirm("Se perderán cambios sin guardar de otro periodo. ¿Quieres continuar?");
  const warning = pending || operation === "write" ? "Falta verificar una operación de cabecera. ¿Quieres salir?" :
    elsewhere ? "Se perderán cambios sin guardar de otro periodo. ¿Quieres salir?" :
    fields.some(key => draft[key] !== (copy.saved ?? original)[key])
      ? "Se perderán los cambios de cabecera sin guardar. ¿Quieres salir?" : null;
  useLayoutEffect(() => {
    warn?.(warning);
    return () => warn?.(null);
  }, [warning, warn]);

  useEffect(() => {
    if (busy) return;
    const field = fields.find(f => issue?.errors?.[f]);
    const input = field && form.current?.elements.namedItem(field);
    if (input instanceof HTMLSelectElement && !input.matches(":disabled")) input.focus();
    else feedback.current?.focus();
  }, [busy, issue, notice]);

  function start(kind: "read" | "write" = "write") {
    fail(undefined);
    report("");
    wait(kind);
  }

  async function reload(checkRevision = false) {
    start("read");
    try {
      const [next, latest] = await Promise.all([
        service.options(), checkRevision && source ? service.detail(source.requerimientoId) : undefined,
      ]);
      replace(next);
      setCalendarFailed(false);
      if (latest && source) {
        if (BigInt(latest.revision) <= BigInt(source.revision)) throw new Error("Revisión antigua");
        compare(latest);
        fail({ message: correction ? "Otra sesión modificó la solicitud. Se conservó tu propuesta."
          : "Otra sesión modificó el borrador. Se conservó tu propuesta." });
      } else if (!unavailablePeriod(next, draft)) {
        const invalid = validate(next, draft);
        if (invalid) fail(invalid);
        else report("Opciones actualizadas.");
      }
    } catch {
      if (checkRevision) fail({ message: "No se pudo consultar la versión actual. Conservamos tus datos. Vuelve a intentarlo." });
      else setCalendarFailed(true);
    } finally { wait(false); }
  }

  async function resolve(request: Attempt, saved?: Header) {
    let receipt = saved;
    try {
      receipt ??= await service.operation(request.data.referenciaOperacion);
      if (!confirmed(receipt, request)) {
        track({ request });
        fail({ message: "La referencia corresponde a otros datos. Revisa la lista antes de volver a guardar." });
        return;
      }
      copy.forget();
      partial?.forget();
      move(undefined);
      remember(new Map());
      related.confirmed();
      const latest = await service.detail(receipt.requerimientoId);
      if (BigInt(latest.revision) < BigInt(receipt.revision)) throw new Error("Revisión antigua");
      track(undefined);
      edit(latest);
      setDraft(values(latest));
      report(receipt.revision === latest.revision ?
        (correction ? "Cabecera guardada. Revisión " : "Borrador guardado. Revisión ") + latest.revision + "." :
        "Guardaste la revisión " + receipt.revision + ". Otra edición posterior dejó vigente la revisión " + latest.revision + ".");
    } catch (error) {
      const missing = !receipt && error instanceof ApiError && error.status === 404;
      track({ request, missing, saved: receipt });
      fail({ message: receipt
        ? "El servidor confirmó la operación. Falta consultar la versión actual del borrador."
        : missing ? "La operación aún no aparece. Puedes consultar de nuevo o repetir el mismo envío."
          : "No se pudo comprobar el resultado. Consulta la operación antes de continuar." });
    }
  }

  async function save(request: Attempt) {
    start();
    if (verify) {
      try {
        if (!await verify()) return;
      } catch {
        fail({ message: "No se pudo verificar el acceso. Se conservó tu propuesta." });
        wait(false);
        return;
      }
    }
    try {
      const saved = await service.save(request);
      await resolve(request, saved);
    } catch (error) {
      track(undefined);
      const code = error instanceof ApiError ? (error.problem as { code?: string } | null)?.code : undefined;
      if (code === "REVISION_OBSOLETA" && source) {
        conflict(true);
        await reload(true);
      } else {
        const rejection = problem(error);
        if (rejection) fail(rejection);
        else await resolve(request);
      }
    } finally { wait(false); }
  }

  function choose(keep: boolean) {
    if (!current || !source) return;
    copy.forget();
    setDraft(keep ? merge(source, draft, current) : values(current));
    edit(current);
    compare(undefined);
    conflict(false);
    fail(undefined);
    report(keep ? "Revisa la propuesta combinada. Aún no se ha guardado." : "Se cargó la versión actual.");
  }

  return <form data-unsaved={!!warning} className="surface draft-editor" ref={form} noValidate onSubmit={event => {
    event.preventDefault();
    if (pending || busy || stale || calendarFailed || unavailable || closed || related.blocked) return;
    const invalid = validate(refs, draft);
    if (invalid) { report(""); fail(invalid); return; }
    if (canFinish()) void save(attempt(refs, draft, source));
  }}>
    <div className="toolbar">
      <h2 tabIndex={-1} ref={title}>
        {correction ? "Cabecera de la solicitud" : source ? "Cabecera del borrador" : "Nuevo requerimiento"}
      </h2>
      <button type="button" disabled={busy} onClick={() => {
        if (!warning || window.confirm(warning)) close();
      }}>{correction ? "Volver al expediente" : "Volver a borradores"}</button>
    </div>
    {source && <Summary row={source} />}
    {correction && <p>Guardar la cabecera deja la solicitud en Observado. Confirma la corrección desde el expediente.</p>}
    {calendarFailed && <p role="alert" className="error">No se pudo verificar el calendario. Actualiza las opciones.</p>}
    {unavailable && !calendarFailed && !issue && <p className="error">El periodo ya no admite captura. Puedes consultar la cabecera.</p>}
    {closed && <p role="alert" className="error">El periodo ya no admite captura. Actualiza las opciones o elige otro periodo abierto.</p>}
    {!source && !calendarFailed && !closed && !refs.periodos.length && <p role="status">No hay periodos abiertos dentro del plazo fiscal.</p>}
    {!source && !refs.departamentos.length && <p>No hay un departamento disponible para tu cuenta.</p>}
    {!!(issue || notice && !calendarFailed && !closed && !unavailable) && <p ref={feedback} tabIndex={-1} role={issue ? "alert" : "status"} className={issue ? "error" : ""}>
      {issue?.message ?? notice}
    </p>}
    {stale && !busy && (current && source ? <>
      <Changes source={source} draft={draft} current={current} options={refs} />
      <div className="actions">
        <button type="button" onClick={() => choose(false)}>Usar versión actual</button>
        <button type="button" onClick={() => choose(true)}>Conservar mis cambios</button>
      </div>
    </> : <button type="button" onClick={() => reload(true)}>Consultar versión actual</button>)}
    {pending && !busy && <>
      <small>Referencia {pending.request.data.referenciaOperacion}</small>
      <div className="actions">
        <button type="button" onClick={async () => {
          start();
          await resolve(pending.request, pending.saved);
          wait(false);
        }}>{pending.saved ? "Consultar versión actual" : "Consultar operación"}</button>
        {pending.missing && <button type="button" disabled={!retryAllowed} onClick={() => save(pending.request)}>Reintentar el mismo envío</button>}
      </div>
    </>}
    {busy && <p role="status">Esperando respuesta…</p>}
    <fieldset disabled={busy || !!pending || stale || !!unavailable}>
      <legend>Datos de planificación</legend>
      <HeaderFields options={refs} source={source} data={draft} errors={issue?.errors}
        change={(field, value) => {
          if (source && fixed(field)) return;
          const next = select(draft, field, value, refs);
          const target = scope(next);
          if (!source && target !== scope(draft)) {
            const saved = read(["cabecera", null, target]);
            const prior = edits.get(target);
            const assigning = !draft.periodoId && (!draft.ejercicioId || draft.ejercicioId === next.ejercicioId)
              && !saved && !prior;
            const base = active.saved ?? entry;
            const modified = fields.some(key => key !== "ejercicioId" && key !== "periodoId" && draft[key] !== base[key]);
            const parked = new Map(edits);
            parked.delete(target);
            if (draft.periodoId || active.saved || (modified && !assigning))
              parked.set(scope(draft), { data: draft, entry, partial, modified: modified && !assigning });
            remember(parked);
            // Conserva la procedencia al pasar de un borrador sin año a su año y luego al periodo.
            move(prior?.partial ?? (assigning ? active.saved ? active : partial : undefined));
            const incoming = resume(next, prior?.data ?? saved);
            // Un área heredada al cambiar de ejercicio no es una edición de ese ejercicio.
            // Si se quita una copia, la referencia vuelve a ser la cabecera vacía.
            enter(prior?.entry ?? (saved ? original : assigning ? entry : incoming));
            setDraft(incoming);
          } else setDraft(next);
          fail(undefined);
          report("");
        }} />
    </fieldset>
    {!stale && !pending && !busy && !unavailable && related.notice}
    {!stale && !pending && <div className="actions">
      {source && showDetail && <button type="button" disabled={busy || dirty}
        onClick={() => showDetail(source.requerimientoId)}>Detalle trimestral</button>}
      <button type="button" disabled={busy} onClick={() => reload()}>Actualizar opciones</button>
      {(!unavailable || dirty || copy.saved) && <SaveForLater draft={copy} fields={draft} disabled={busy} beforeSave={canFinish} leave={close} />}
      {!unavailable && <button className="primary" disabled={busy || calendarFailed || closed || related.blocked || !refs.periodos.length || !refs.departamentos.length}>
        {correction ? "Guardar cabecera" : "Guardar borrador"}
      </button>}
    </div>}
  </form>;
}
