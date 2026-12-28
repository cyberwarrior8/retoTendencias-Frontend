import { requestContext } from "../../../shared/references";
import { References } from "../../../shared/ui/References";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { useRef, useState } from "react";
import { Dialog } from "../../../shared/ui";
import { openPurchase, requestPurchase, type Intent, type Line, type Method, type PurchaseRecord } from "../model/purchases";

export type Selection = { line: Line } | { record: PurchaseRecord };

export function PurchaseDialog({ choice, methods, send, close }: {
  choice: Selection; methods: Method[]; send: (command: Intent) => void; close: () => void;
}) {
  const [selected, pick] = useState("");
  const [error, fail] = useState("");
  const input = useRef<HTMLSelectElement>(null);
  const method = methods.find(m => m.codigo === selected);
  const item = "line" in choice ? choice.line : choice.record.proceso;
  return <Dialog title={"line" in choice ? "Crear expediente" : "Generar solicitud"} close={close}>
    <p><strong>Versión {item.versionId} Grupo {item.grupoId}</strong> <strong>{item.importe} {item.moneda}</strong></p>
    <form onSubmit={e => {
      e.preventDefault();
      if ("line" in choice) {
        if (!method) { fail("Selecciona una modalidad vigente."); input.current?.focus(); return; }
        send(openPurchase(choice.line, selected, methods));
      } else send(requestPurchase(choice.record));
    }}>
      {"line" in choice ? <>
        <p>{choice.line.rubro}, {requestContext(choice.line)} en T{choice.line.trimestre}</p>
        <References values={{ Periodo: choice.line.periodoId, Departamento: choice.line.departamentoId }} />
        <label>Modalidad de contratación
          <WrappedSelect ref={input} value={selected} aria-required="true" aria-invalid={!!error}
            aria-describedby="method-info" onChange={e => { pick(e.target.value); fail(""); }}>
            <option value="">Selecciona una modalidad</option>
            {methods.map(m => <option key={m.codigo} value={m.codigo}>{m.codigo} - {m.nombre}</option>)}
          </WrappedSelect>
        </label>
        <small id="method-info" className={error ? "error" : ""}>{error || (method ?
          method.nombre + " desde " + method.desde + (method.hasta ? " hasta " + method.hasta : ", sin fecha de fin")
          : "Solo se muestran las modalidades vigentes para tu institución.")}</small>
        <p>Al crear el expediente se inicia un proceso sobre todos los orígenes de esta línea.
          Después podrás generar su solicitud.</p>
      </> : <>
        <p>Expediente {choice.record.proceso.expedienteId} del proceso {choice.record.proceso.numero}
          <small>Modalidad {choice.record.proceso.modalidad}</small></p>
        <p>La solicitud conservará el importe y la versión de origen de este proceso.</p>
      </>}
      <div className="actions">
        <button type="button" onClick={close}>Cancelar</button>
        <button className="primary">{"line" in choice ? "Confirmar creación" : "Confirmar solicitud"}</button>
      </div>
    </form>
  </Dialog>;
}
