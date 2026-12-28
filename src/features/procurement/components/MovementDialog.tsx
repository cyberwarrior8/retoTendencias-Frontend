import { SaveForLater, type FormDraft } from "../../../shared/ui/FormDraft";
import { completeAmount, displayQuantity } from "../../../shared/decimal";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Dialog } from "../../../shared/ui";
import { command, quantified, stages, validate, type Command, type Execution, type Fields, type Stage, type Target } from "../model/execution";
import { BalanceView } from "./ExecutionHistory";

export type Pending = { sent: Command; finish: () => void; retry?: boolean };
type Props = {
  copy: FormDraft;
  other?: Stage;
  alternative?: FormDraft["saved"];
  warn: (message: string | null) => void;
  data: Execution;
  target: Target;
  pending?: Pending;
  error: string;
  busy: string;
  close: () => void;
  submit: (sent: Command, lookup?: boolean) => void;
};

export function MovementDialog({ copy, other, alternative, warn, data, target, pending, busy, error, close, submit }: Props) {
  const [accepted, accept] = useState<FormDraft["saved"]>();
  const blocked = !!other && !!alternative && alternative !== accepted;
  const [fields, update] = useState<Fields>(() => ({
    numero: copy.saved?.numero ?? "", fecha: copy.saved?.fecha ?? "",
    importe: copy.saved?.importe ?? "", cantidad: quantified(target.tipo) ? copy.saved?.cantidad ?? "" : "",
    proveedor: target.tipo === "orden" ? copy.saved?.proveedor ?? "" : "",
    partidaId: target.tipo === "orden" ? copy.saved?.partidaId ?? "" : "",
  }));
  const [issue, setIssue] = useState<ReturnType<typeof validate>>();
  const notice = useRef<HTMLParagraphElement>(null);
  const parent = data.balances.get(target.origenId)!.origin;
  const disabled = !!busy || !!pending;
  const units = quantified(target.tipo);
  const dirty = Object.entries(fields).some(([key, value]) => value !== (copy.saved?.[key] ?? ""));

  useLayoutEffect(() => {
    warn(pending ? "El resultado sigue sin verificar. Conserva la referencia. ¿Salir?"
      : dirty ? "Se perderán los datos de la propuesta. ¿Salir?" : null);
    return () => warn(null);
  }, [warn, dirty, pending]);

  useEffect(() => {
    if (!busy && error) notice.current?.focus();
  }, [error, busy]);

  function cancel() {
    if (busy) return;
    if (pending) {
      if (!window.confirm("El resultado sigue sin verificar. Conserva la referencia y consulta el historial antes de volver a registrar. ¿Salir?"))
        return;
    } else if (dirty && !window.confirm("Se perderán los datos de la propuesta. ¿Descartarla?"))
      return;
    close();
  }

  function input(name: Exclude<keyof Fields, "partidaId">, label: string, hint: string) {
    const date = name === "fecha";
    const problem = issue?.field === name;
    return <div>
      <label htmlFor={"movement-" + name}>{label}</label>
      <input placeholder={date ? undefined : name === "numero" ? "Ej. DOC-001" : name === "importe" ? "Ej. 15.00"
        : name === "cantidad" ? "Ej. 0.7501" : "Nombre del proveedor"}
        id={"movement-" + name} name={name} aria-describedby={"hint-" + name} aria-required={name !== "proveedor"}
        readOnly={disabled} type={date ? "date" : "text"} inputMode={name === "importe" || name === "cantidad" ? "decimal" : undefined}
        min={date ? parent?.fecha ?? data.year + "-01-01" : undefined} max={date ? data.year + "-12-31" : undefined}
        onBlur={() => {
          if (disabled) return;
          if (name === "importe") update(previous => ({ ...previous, importe: completeAmount(previous.importe) }));
          if (name === "cantidad") update(previous => ({ ...previous, cantidad: displayQuantity(previous.cantidad) }));
        }}
        value={fields[name] ?? ""} aria-invalid={problem} onChange={e => {
          update({ ...fields, [name]: e.target.value });
          setIssue(undefined);
        }} />
      <small hidden={!problem} id={"hint-" + name} className={problem ? "error" : ""}>{problem ? issue.message : hint}</small>
    </div>;
  }

  return <Dialog title={"Registrar " + stages[target.tipo].toLowerCase()} close={cancel}>
    <p>Origen <strong>{parent ? stages[parent.tipo] + " " + parent.numero : "SC-" + data.solicitudId}</strong>
      <small>Expediente {data.expedienteId}</small></p>
    <BalanceView data={data} origin={target.origenId} />
    {other && !alternative && <p>La primera vinculación fija la vía para toda la orden, por contrato o recepción directa.</p>}
    {target.tipo === "pago" && <p>El registro documenta un pago. No se transfieren fondos desde el portal.</p>}
    <form noValidate onSubmit={e => {
      e.preventDefault();
      if (disabled || blocked) return;
      const invalid = validate(data, target, fields);
      setIssue(invalid);
      if (!invalid) {
        const sent = command(data, target, fields);
        update({ ...fields, importe: sent.importe, cantidad: displayQuantity(fields.cantidad) });
        submit(sent);
      } else if (invalid.field) document.getElementById("movement-" + invalid.field)?.focus();
    }}>
      {pending && <h3>Propuesta por verificar</h3>}
      <div className="movement-fields">
        {input("numero", "Número del documento", "Único por tipo en la institución. Se guarda en mayúsculas.")}
        {input("fecha", "Fecha del documento", "Desde " + (parent?.fecha ?? data.year + "-01-01") + " hasta " + data.year + "-12-31")}
        {input("importe", "Importe en " + data.moneda, "Hasta dos decimales. Por ejemplo, 15 o 15.50.")}
        {units && input("cantidad", "Cantidad en " + data.unit, "Hasta cuatro decimales, por ejemplo 0.7501")}
        {target.tipo === "orden" && <>
          {input("proveedor", "Proveedor (opcional)", "Nombre exacto para los reportes. Máximo 120 caracteres.")}
          <div>
            <label htmlFor="movement-partidaId">Partida (opcional)</label>
            <WrappedSelect id="movement-partidaId" disabled={disabled} value={fields.partidaId ?? ""}
              aria-describedby="hint-partida" aria-invalid={issue?.field === "partidaId"} onChange={e => {
                update({ ...fields, partidaId: e.target.value });
                setIssue(undefined);
              }}>
              <option value="">Sin partida</option>
              {fields.partidaId && !data.partidas.some(p => p.partidaId === fields.partidaId) &&
                <option value={fields.partidaId} disabled>Partida {fields.partidaId} no disponible</option>}
              {data.partidas.map(p => <option value={p.partidaId} key={p.partidaId}>{p.codigo} - {p.nombre}</option>)}
            </WrappedSelect>
            <small hidden={issue?.field !== "partidaId"} id="hint-partida" className={issue?.field === "partidaId" ? "error" : ""}>
              {issue?.field === "partidaId" ? issue.message : "Partida presupuestaria del ejercicio " + data.year}
            </small>
          </div>
        </>}
      </div>
      {!pending && other && alternative && <div className="related-copies">
        <p>Esta orden ya tiene una copia de {other === "contrato" ? "contrato" : "recepción directa"}.
          Solo se puede usar una de las dos vías.</p>
        <label>
          <input type="checkbox" checked={!blocked} disabled={disabled}
            onChange={event => accept(event.target.checked ? alternative : undefined)} />
          Descartar esa copia al confirmar el registro
        </label>
      </div>}
      {pending && <small>Referencia {pending.sent.referenciaOperacion}</small>}
      {busy && <p role="status">{busy}</p>}
      {issue?.field === null && <p role="alert" className="error">{issue.message}</p>}
      {error && <p role="alert" tabIndex={-1} ref={notice} className="error">{error}</p>}
      <div className="actions">
        <button type="button" disabled={!!busy} onClick={cancel}>{pending ? "Cerrar" : "Cancelar"}</button>
        {!pending && <SaveForLater draft={copy} disabled={disabled} leave={close} fields={{
          numero: fields.numero, fecha: fields.fecha, importe: fields.importe, cantidad: fields.cantidad,
          proveedor: fields.proveedor ?? "", partidaId: fields.partidaId ?? "",
        }} />}
        {pending ? <>
          <button type="button" disabled={!!busy} onClick={() => submit(pending.sent, true)}>Consultar resultado</button>
          {pending.retry && <button type="button" className="primary" disabled={!!busy}
            onClick={() => submit(pending.sent)}>Reintentar la misma operación</button>}
        </> : <button className="primary" disabled={disabled || blocked}>Confirmar registro</button>}
      </div>
    </form>
  </Dialog>;
}
