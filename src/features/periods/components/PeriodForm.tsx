import { SaveForLater, type FormDraft } from "../../../shared/ui/FormDraft";
import { useEffect, useRef } from "react";
import type { Dates, Year } from "../api/periods";
import type { Failure } from "../model/periods";

type Props = {
  copy: FormDraft;
  year: Year;
  dates: Dates;
  busy: boolean;
  issue?: Failure;
  change: (dates: Dates) => void;
  create: () => void;
};

export function PeriodForm({ copy, year, dates, busy, issue, change, create }: Props) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (issue?.field && !busy) {
      const field = form.current?.elements.namedItem(issue.field);
      if (field instanceof HTMLElement) field.focus();
    }
  }, [issue, busy]);

  const earliest = String(Math.max(1, year.anio - 1)).padStart(4, "0");
  const iso = String(year.anio).padStart(4, "0");
  function field(name: keyof Dates, label: string) {
    return <label>{label}
      <input type="date" required disabled={busy} name={name} min={earliest + "-01-01"} max={iso + "-12-31"}
        value={dates[name]} onChange={event => change({ ...dates, [name]: event.target.value })}
        aria-invalid={issue?.field === name} aria-describedby={issue?.field === name ? "period-problem" : undefined} />
    </label>;
  }
  return <form ref={form} noValidate onSubmit={event => { event.preventDefault(); create(); }}>
    <h3>Nuevo periodo</h3>
    <small>Apertura y cierre automáticos en horario de Santo Domingo. Se incluyen ambas fechas. Inicio desde {Number(earliest)}.</small>
    <div className="period-dates">
      {field("desde", "Desde")}
      {field("hasta", "Hasta")}
      <SaveForLater draft={copy} fields={{ ejercicioId: year.ejercicioId, desde: dates.desde, hasta: dates.hasta }} disabled={busy} />
      <button className="primary" disabled={busy}>Crear periodo</button>
    </div>
  </form>;
}
