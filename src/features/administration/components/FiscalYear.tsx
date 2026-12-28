import { SaveForLater, useFormDraft } from "../../../shared/ui/FormDraft";
import { useEffect, useRef, useState } from "react";
import { Dialog } from "../../../shared/ui";
import { nextYear, type Institution, type registry } from "../api/institutions";
import { currencies, failure, type Failure } from "../model/institutions";

type Props = {
  row: Institution;
  service: ReturnType<typeof registry>;
  close: (reload: boolean) => void;
  saved: (record: Institution, message: string) => void;
};

type Currency = keyof typeof currencies;

export function FiscalYear({ row, service, close, saved }: Props) {
  const next = nextYear(row);
  const year = row.anio + 1;
  const copy = useFormDraft(["ejercicio", row.tenantId, year], row.revision);
  const [money, select] = useState<Currency>((copy.saved?.moneda ?? row.moneda) === "USD" ? "USD" : "DOP");
  const [busy, sending] = useState(false);
  const [issue, explain] = useState<Failure>();

  const currency = useRef<HTMLSelectElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!issue || busy) return;
    if (!issue.reload && issue.fields?.moneda && currency.current) currency.current.focus();
    else back.current?.focus();
  }, [issue, busy]);

  async function submit() {
    if (busy || issue?.reload) return;
    sending(true);
    explain(undefined);
    try {
      const result = await service.fiscalYear(row, next ? undefined : money);
      copy.forget();
      saved(result, next ? "Ejercicio " + year + " vigente."
        : "Ejercicio " + year + " preparado. El ejercicio vigente sigue siendo " + row.anio + ".");
    } catch (error) {
      explain(failure(error));
      sending(false);
    }
  }

  return <Dialog title={next ? "¿Establecer " + year + " como vigente?" : "Preparar ejercicio " + year}
    close={() => { if (!busy) close(!!issue?.reload); }}>
    <p><strong>{row.nombre}</strong><small>Vigente {row.anio} {row.moneda}</small></p>
    {next ? <p>El ejercicio {year} {next.moneda} será el vigente. Se conserva el historial de {row.anio}.
      Las fechas de los periodos no cambian. No se puede volver al ejercicio anterior desde aquí.</p>
      : <>
        <p>Podrás configurar techos y periodos para {year} sin cambiar el ejercicio vigente.
          La moneda quedará fija al confirmar.</p>
        <label>Moneda del nuevo ejercicio
          <select ref={currency} value={money} disabled={busy || issue?.reload} aria-invalid={!!issue?.fields?.moneda}
            aria-describedby={issue?.fields?.moneda ? "year-problem" : "year-hint"}
            onChange={e => { select(e.target.value as Currency); explain(undefined); }}>
            {Object.entries(currencies).map(([code, name]) =>
              <option key={code} value={code}>{code} - {name}</option>)}
          </select>
        </label>
        <small id="year-hint">{money === row.moneda ? "Los importes mantienen su moneda."
          : "Solo se puede cambiar de moneda sin precios registrados. Confirma la vigencia antes de cargar el primer precio."}</small>
      </>}
    {issue && <p role="alert" id="year-problem" className="error">{issue.message}</p>}
    <div className="actions">
      <button ref={back} disabled={busy} onClick={() => close(!!issue?.reload)}>{issue?.reload ? "Actualizar lista" : "Cancelar"}</button>
      {!next && !issue?.reload && <SaveForLater draft={copy} fields={{ moneda: money }} disabled={busy}
        leave={() => close(false)} />}
      <button className="primary" disabled={busy || issue?.reload} onClick={submit}>
        {next ? "Confirmar vigencia" : "Confirmar preparación"}
      </button>
    </div>
  </Dialog>;
}
