import { SaveForLater } from "../../../shared/ui/FormDraft";
import { lineFields } from "../model/lineDraft";
import { requestContext, shortKey } from "../../../shared/references";
import { RequestRefs } from "../../../shared/ui/References";
import { useFiscalRefresh } from "../../periods";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePortal } from "../../../shared/auth/context";
import { Dialog } from "../../../shared/ui";
import { canWrite } from "../api/headers";
import type { Details } from "../api/lines";
import type { Ticket } from "../api/corrections";
import { canSend, editedLines, fromCatalog, preview, quarters, sameLines } from "../model/lines";
import { caption, comparedLabels, editable, labels } from "../model/headers";
import { lineCount, Summary } from "./HeaderFields";
import { ItemPicker } from "./ItemPicker";
import { ImportEditor } from "./ImportEditor";
import { LineFields } from "./LineFields";
import { useLines } from "./useLines";
import "./lines.css";

type Nav = { service: Details; verify: () => Promise<boolean>; close: () => void };

export function Queue({ service, verify, close, history }: Nav & { history?: (row: Ticket) => void }) {
  const [rows, show] = useState<Awaited<ReturnType<Details["queue"]>>>();
  const [error, fail] = useState(false);
  const [attempt, refresh] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    let active = true;
    heading.current?.focus();
    async function load() {
      if (!await verify() || !active) return;
      const result = await service.queue();
      if (active) show(result);
    }
    load().catch(() => { if (active) fail(true); });
    return () => { active = false; };
  }, [attempt, service, verify]);
  return <section className="surface draft-list">
    <div className="toolbar">
      <h2 tabIndex={-1} ref={heading}>Requerimientos en revisión</h2>
      <button onClick={close}>Volver a borradores</button>
    </div>
    {error ? <p role="alert" className="error">No se pudo consultar la lista.</p>
      : !rows ? <p role="status">Consultando envíos…</p> : !rows.length && <p>No hay envíos en revisión en tu ámbito.</p>}
    {rows?.map(row => <article key={row.requerimientoId}>
      <div>
        <strong>{requestContext(row)}</strong>
        <small>Solicitud {shortKey(row.requerimientoId)}. Revisión {row.revisionActual}</small>
        <RequestRefs row={row} />
        <small>{lineCount(Number(row.numeroLineas))}. Total anual {row.montoAnual} {row.moneda}</small>
      </div>
      <strong>En revisión</strong>
      {history && <button onClick={() => history(row)}>Ver historial</button>}
    </article>)}
    <div className="actions">
      <button disabled={!rows && !error} onClick={() => {
        show(undefined); fail(false); refresh(n => n + 1);
      }}>Actualizar envíos</button>
    </div>
  </section>;
}

type DialogName = "add" | "replace" | "delete" | "send" | "exit";

export function LineEditor({ service, id, verify, close, queue, warn, correction }: Nav & {
  id: string; warn: (message: string | null) => void;
} & ({ correction: true; queue?: undefined } | { correction?: false; queue: () => void })) {
  const { session } = usePortal();
  const back = correction ? "Volver al expediente" : "Volver a borradores";
  const writer = canWrite(session);
  const catalog = writer && session.permisos.includes("catalogo.consultar");
  const editor = useLines(id, service, verify, writer);
  const { source, lines, receipt, row, change, busy, issue, notice, stale, pending, blocked } = editor;
  const [tick, check] = useState(0);
  useFiscalRefresh(() => check(n => n + 1), busy);
  useEffect(() => {
    if (!source || busy || receipt || (!writer && !canSend(session) && !session.permisos.includes("periodos.consultar"))) return;
    let active = true;
    service.periodOpen(source.header).then(available => {
      if (active) editor.block(!available);
    }).catch(() => { if (active) editor.block(true); });
    return () => { active = false; };
  }, [source, service, tick, busy, pending, receipt, writer, session, editor.block]);

  const [modal, open] = useState<DialogName>();
  const [importing, showImport] = useState(false);
  const { copy, related, reason, explain } = editor;
  const keep = () => writer ? lineFields(lines, row, reason) : { motivo: reason };
  const title = useRef<HTMLHeadingElement>(null);
  const feedback = useRef<HTMLParagraphElement>(null);
  const fields = useRef<HTMLFieldSetElement>(null);
  const empty = useRef<HTMLParagraphElement>(null);
  const totals = useMemo(() => preview(lines), [lines]);
  const dirty = !!source && source.lines !== lines;
  const matchesCopy = useMemo(() => !!copy.saved && !!editor.resumed &&
    editedLines(editor.resumed, lines) === editor.resumed, [copy.saved, editor.resumed, lines]);
  const unsaved = dirty && !matchesCopy || reason !== (copy.saved?.motivo ?? "");
  const warning = receipt ? null : pending || editor.writing
    ? "Hay una operación pendiente de comprobación. Al salir se perderá la referencia local. ¿Quieres salir?"
    : unsaved ? "Se perderán los cambios sin guardar del detalle. ¿Quieres salir?" : null;

  useLayoutEffect(() => {
    if (importing) return;
    warn(warning);
    return () => warn(null);
  }, [importing, warn, warning]);

  useEffect(() => { title.current?.focus(); }, [receipt, !!source, importing]);
  useEffect(() => {
    if (busy) return;
    const input = issue?.field && fields.current?.elements.namedItem(issue.field);
    if (input instanceof HTMLElement && !input.matches(":disabled")) input.focus();
    else feedback.current?.focus();
  }, [busy, issue, notice]);

  if (source && importing) return <ImportEditor blocked={blocked} source={source} service={service} verify={verify}
    warn={warn} detailWarning={warning} close={() => showImport(false)} apply={editor.apply} list={close} />;

  if (receipt) return <section className="surface draft-editor">
    <h2 ref={title} tabIndex={-1}>Requerimiento en revisión</h2>
    <p role="status">Envío confirmado. Revisión {receipt.revisionActual} por {receipt.montoAnual} {receipt.moneda}</p>
    <small>Solicitud {shortKey(receipt.requerimientoId)}</small>
    <RequestRefs row={receipt} extra={{ Operación: receipt.referenciaOperacion }} />
    <div className="actions">
      <button onClick={close}>Volver a borradores</button>
      <button className="primary" onClick={queue}>Ver en revisión</button>
    </div>
  </section>;

  const line = lines[row];
  const locked = busy || !!stale || !!pending || blocked;
  const currency = source?.header.moneda;
  const cancel = () => open(undefined);
  function update(next: typeof line) {
    change(lines.map((current, i) => i === row ? next : current), row);
  }

  return <section className="surface draft-editor line-editor">
    <div className="toolbar">
      <h2 tabIndex={-1} ref={title}>Detalle trimestral</h2>
      <button disabled={busy} onClick={() => warning ? open("exit") : close()}>{back}</button>
    </div>
    {source && <Summary row={source.header} />}
    {correction && <p>Guardar el detalle deja la solicitud en Observado. Confirma la corrección desde el expediente.</p>}
    {busy && <p role="status">Consultando al servidor…</p>}
    {!busy && !!(issue || notice) && <p id="line-feedback" tabIndex={-1} ref={feedback}
      role={issue ? "alert" : "status"} className={issue ? "error" : ""}>
      {issue?.row !== undefined && "Línea " + (issue.row + 1) + ". "}{issue?.message ?? notice}
    </p>}
    {!source && !busy && <button onClick={editor.retry}>Reintentar consulta</button>}
    {pending && !busy && <>
      <small>Referencia {pending.action.data.referenciaOperacion}</small>
      <div className="actions">
        <button onClick={() => editor.submit(pending.action, true)}>
          {pending.revision ? "Consultar versión actual" : "Consultar operación"}
        </button>
        {pending.missing && <button disabled={blocked} onClick={() => editor.submit(pending.action)}>Reintentar el mismo envío</button>}
      </div>
    </>}
    {source && stale && !busy && (stale === "unknown" ?
      <button onClick={editor.conflict}>Consultar versión actual</button> :
      <div className="line-conflict">
        <p>Versión actual en el servidor</p>
        <Summary row={stale.header} />
        {editable.filter(field => source.header[field] !== stale.header[field]).map(field => {
          const [previous, actual] = comparedLabels(source.header[field], caption(source.header, field),
            stale.header[field], caption(stale.header, field));
          return <small key={field}>{labels[field]}. Anterior {previous} → actual {actual}</small>;
        })}
        <div className="actions">
          <button className="danger" onClick={() => editor.resolve(false)}>Descartar propuesta y usar versión actual</button>
          {dirty && sameLines(source.lines, stale.lines) &&
            <button onClick={() => editor.resolve(true)}>Conservar mis cambios</button>}
        </div>
      </div>)}
    {blocked && !issue && <p role="status">La captura no está disponible. Se conservan tus cambios.</p>}
    {blocked && (writer || canSend(session) || session.permisos.includes("periodos.consultar")
      ? <button onClick={editor.checkPeriod} disabled={busy}>Comprobar vigencia</button>
      : <p>Vuelve a abrir el detalle cuando se reanude el periodo.</p>)}
    {source && <>
      {!writer && <p>Solo consulta del detalle.</p>}
      {writer && !catalog && <p>No tienes acceso a la selección de insumos del catálogo.</p>}
      <div className="line-navigation">
        {lines.length > 0 ? <label>Línea seleccionada
          <WrappedSelect disabled={busy} value={row} onChange={e => editor.select(Number(e.target.value))}>
            {lines.map((item, index) => <option key={index} value={index}>
              Línea {index + 1}. {item.codigoInsumo} - {item.nombreInsumo}
            </option>)}
          </WrappedSelect>
        </label> : <p ref={empty} tabIndex={-1}>El detalle está vacío.</p>}
        {catalog && <button className={lines.length ? "" : "primary"}
          disabled={locked || lines.length >= 5000} onClick={() => open("add")}>Agregar línea</button>}
        {writer && !correction && <button disabled={locked || dirty} onClick={() => showImport(true)}>Importar líneas</button>}
      </div>
      {line && <>
        <fieldset disabled={locked} ref={fields}>
          <legend>Línea {row + 1} de {lines.length}</legend>
          <LineFields line={line} currency={source.header.moneda} dirty={dirty}
            issue={!busy && issue?.row === row ? issue : undefined} editable={writer}
            previewIssue={totals.issue?.row === row ? totals.issue : undefined}
            update={(field, value) => update({ ...line, [field]: value })} />
        </fieldset>
        {writer && <div className="actions">
          {catalog && <button disabled={locked} onClick={() => open("replace")}>Cambiar insumo</button>}
          <button className="danger" disabled={locked} onClick={() => open("delete")}>Eliminar línea</button>
        </div>}
      </>}
      <div className="line-total">
        <div className="metric">
          <strong>{dirty ? "Vista previa con cambios sin guardar" : "Importes confirmados"}</strong>
          <strong aria-live="polite">Total anual {dirty ? totals.annual ?? "—" : source.header.montoAnual} {currency}</strong>
        </div>
        {totals.issue ? <small id="line-preview-error" className="error">Línea {totals.issue.row + 1}. {totals.issue.message}</small> :
          <dl className="line-codes">{quarters.map(q => <div key={q}>
            <dt>Total T{q}</dt><dd>{totals.parts[q - 1]}</dd>
          </div>)}</dl>}
      </div>
      {!locked && (writer || !correction && canSend(session)) && related.notice}
      <div className="actions">
        {writer && !pending && !stale && <SaveForLater draft={copy} fields={keep} disabled={busy} leave={close} />}
        {writer && <button disabled={!dirty || locked || related.blocked} className={dirty && (lines.length || !catalog) ? "primary" : ""}
          onClick={() => editor.start()}>Guardar detalle</button>}
        {!correction && canSend(session) && <button className={!dirty && lines.length ? "primary" : ""}
          disabled={dirty || locked || related.blocked || !lines.length} onClick={() => open("send")}>Enviar a revisión</button>}
      </div>
    </>}

    {(modal === "add" || modal === "replace") && currency && <ItemPicker currency={currency}
      service={service} verify={verify} close={cancel} choose={(item, priceCurrency) => {
      if (modal === "add") change([...lines, fromCatalog(item, priceCurrency, currency)], lines.length);
      else update(fromCatalog(item, priceCurrency, currency, line));
      cancel();
    }} />}
    {modal === "delete" && <Dialog title="Eliminar línea" close={cancel}>
      <p>Se quitará la línea {row + 1} del insumo {line.codigoInsumo}. Guarda el detalle para aplicar el cambio.</p>
      <div className="actions">
        <button onClick={cancel}>Cancelar</button>
        <button className="danger" onClick={() => {
          change(lines.filter((_, i) => i !== row), row);
          cancel();
          // Al desaparecer el botón Eliminar, continuar antes de las acciones disponibles.
          if (lines.length === 1) requestAnimationFrame(() => empty.current?.focus());
        }}>Quitar línea</button>
      </div>
    </Dialog>}
    {modal === "send" && source && <Dialog title="Enviar a revisión" close={cancel}>
      <p>{lineCount(lines.length)} por {source.header.montoAnual} {currency}. Revisión {source.header.revision}</p>
      <p>Si el periodo y los techos permiten el envío, el requerimiento saldrá de tus borradores.</p>
      <label>Motivo opcional<textarea placeholder="Motivo del envío" value={reason} maxLength={1000} onChange={e => explain(e.target.value)} /></label>
      <div className="actions">
        <button onClick={cancel}>Cancelar</button>
        <SaveForLater draft={copy} fields={keep} leave={close} />
        {blocked && <p role="alert">El periodo no admite envíos. Conservamos tu propuesta.</p>}
        <button disabled={blocked} className="primary" onClick={() => { cancel(); editor.start(reason); }}>Confirmar envío</button>
      </div>
    </Dialog>}
    {modal === "exit" && <Dialog title={back} close={cancel}>
      <p>{warning}</p>
      <div className="actions">
        <button onClick={cancel}>Seguir aquí</button>
        <button className="danger" onClick={close}>{correction ? "Descartar y volver" : "Volver a la lista"}</button>
      </div>
    </Dialog>}
  </section>;
}
