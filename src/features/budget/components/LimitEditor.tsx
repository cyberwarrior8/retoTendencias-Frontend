import { SaveForLater, textFields, useFormDraft } from "../../../shared/ui/FormDraft";
import { useState } from "react";
import { ApiError } from "../../../shared/api/client";
import { numberLiteral, parseExact } from "../../../shared/api/contract/numbers";
import { id } from "../../../shared/api/contract/id";
import { usePortal } from "../../../shared/auth/context";
import { Dialog } from "../../../shared/ui";
import type { Balance, Year } from "../api/budget";
import { money } from "../model/budget";

export function LimitEditor({ row, year, level, scope, refresh, label }: {
  row: Balance; year: Year; level: string; scope: string; refresh: () => void; label?: string;
}) {
  const { session, api } = usePortal();
  const [open, show] = useState(false);
  const [amount, setAmount] = useState("");
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [stale, block] = useState(false);
  const copy = useFormDraft(["techo", row.ejercicioId, row.moneda, row.nivel, row.departamentoId,
    row.proyectoId, row.fuenteId, row.techoId], row.revision);
  if (session.departamentoId !== null || !session.permisos.includes("techos.administrar")) {
    return row.monto === null
      ? <small>Solicita el alta a la administración institucional o a un responsable de Presupuesto.</small>
      : null;
  }
  const action = row.techoId ? "Ajustar techo" : "Crear techo";
  const close = () => {
    if (!busy) {
      show(false);
      if (stale) refresh();
    }
  };
  async function save(form: HTMLFormElement) {
    if (busy || stale) return;
    const input = String(new FormData(form).get("monto")).trim().replace(",", ".");
    if (!/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/.test(input)) return fail("Usa un monto no negativo con hasta dos decimales.");
    const [whole, fraction = ""] = input.split(".");
    const monto = whole + "." + fraction.padEnd(2, "0");
    const { ejercicioId, techoId, moneda, nivel, departamentoId, proyectoId, fuenteId } = row;
    const body = techoId ? { moneda, monto, revisionEsperada: row.revision }
      : { moneda, monto, nivel, departamentoId, proyectoId, fuenteId };
    wait(true);
    fail("");
    try {
      await api("presupuesto/" + ejercicioId + "/techos" + (techoId ? "/" + techoId : ""), result => {
        const data = result as Record<string, unknown>;
        if (data.monto !== monto || data.moneda !== moneda || data.nivel !== nivel ||
            id(numberLiteral(data.ejercicioId)) !== ejercicioId ||
            (techoId && id(numberLiteral(data.techoId)) !== techoId)) throw new Error();
      }, { parseJson: parseExact, method: techoId ? "PUT" : "POST", signal: AbortSignal.timeout(30000),
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      copy.forget();
      show(false);
      refresh();
    } catch (e) {
      const code = e instanceof ApiError && (e.problem as { code?: string } | null)?.code;
      if (code === "MONTO_RESERVADO") fail("El monto no puede ser inferior al importe reservado.");
      else if (e instanceof ApiError && code === "REPARTO_EXCEDIDO") {
        const message = (e.problem as { errors?: { monto?: string[] } }).errors?.monto?.[0];
        fail(typeof message === "string" ? message : "Revisa los importes asignados antes de continuar.");
      }
      else if (e instanceof ApiError && e.status === 422) fail("Revisa la moneda, el monto y el ámbito.");
      else {
        block(true);
        fail("No se pudo confirmar el cambio. Cierra para volver a consultar el saldo y la revisión.");
      }
    } finally { wait(false); }
  }
  return <>
    <button onClick={() => { fail(""); setAmount(copy.saved?.monto ?? row.monto ?? ""); show(true); }}>{label ?? action}</button>
    {open && <Dialog title={action + " " + level} close={close}>
      <p>{scope}<small>Ejercicio {year.anio}</small></p>
      {row.monto && row.disponible && <><p>Techo actual {money(row.monto)} {row.moneda}</p><p>Disponible {money(row.disponible)} {row.moneda}</p></>}
      <form onSubmit={e => { e.preventDefault(); void save(e.currentTarget); }}>
        <fieldset className="budget-editor" disabled={busy}>
          <label>Monto del techo ({row.moneda})<input required inputMode="decimal" placeholder={row.nivel === "PARTICIPACION" && row.techoId
              ? "0.00 para retirar" : "0.00"} name="monto" readOnly={stale}
            value={amount} onChange={event => setAmount(event.target.value)} /></label>
          {row.nivel === "PARTICIPACION" && row.techoId && /^0([.,]0{1,2})?$/.test(amount.trim()) &&
            <p role="status">Se retirará la participación si no tiene reservas.</p>}
          {error && <p role="alert">{error}</p>}
          <div className="actions">
            <button type="button" onClick={close}>{stale ? "Cerrar y actualizar" : "Cancelar"}</button>
            {!stale && <SaveForLater draft={copy} fields={form => textFields(form, "monto")} leave={close} />}
            <button className="primary" disabled={stale}>Guardar techo</button>
          </div>
        </fieldset>
      </form>
    </Dialog>}
  </>;
}
