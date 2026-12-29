import { departmentLabels, distinctLabels, matchesRequest, periodDates } from "../../../shared/references";
import type { Entry } from "../api/approvals";

export type Criteria = { anio: string; periodo: string; departamento: string; texto: string };

export function criteria(saved?: Partial<Criteria>): Criteria {
  return { anio: saved?.anio ?? "", periodo: saved?.periodo ?? "",
    departamento: saved?.departamento ?? "", texto: saved?.texto ?? "" };
}

// Las opciones se derivan de toda la bandeja autorizada, antes de buscar o paginar.
export function choices(rows: Entry[], year: string, institution: boolean) {
  const years = [...new Set(rows.map(row => String(row.anio)))].sort((a, b) => Number(b) - Number(a));
  const periods = new Map<string, string>();
  for (const row of rows) {
    if (year && String(row.anio) !== year) continue;
    const dates = periodDates(row.contexto) || "Periodo " + row.periodoId;
    periods.set(row.periodoId, year ? dates : row.anio + " - " + dates);
  }
  const period = distinctLabels(periods);
  const units = institution ? [...new Set(rows.map(row => row.departamentoId))] : [];
  const department = departmentLabels(rows.map(row => ({
    departamentoId: row.departamentoId, departamento: row.contexto?.departamento,
  })));
  return {
    years, periods: Array.from(periods.keys(), id => ({ id, label: period(id) })),
    departments: units.length < 2 ? [] : units.map(id => ({ id, label: department(id) }))
      .sort((a, b) => a.label.localeCompare(b.label, "es")),
  };
}

// Una decisión o una recarga puede retirar la última fila de una opción guardada.
export function reconcile(rows: Entry[], current: Criteria, institution: boolean): Criteria {
  const anio = rows.some(row => String(row.anio) === current.anio) ? current.anio : "";
  const options = choices(rows, anio, institution);
  const periodo = options.periods.some(item => item.id === current.periodo) ? current.periodo : "";
  const departamento = options.departments.some(item => item.id === current.departamento) ? current.departamento : "";
  return { anio, periodo, departamento, texto: current.texto };
}

export function matches(row: Entry, filter: Criteria) {
  return (!filter.anio || String(row.anio) === filter.anio) &&
    (!filter.periodo || row.periodoId === filter.periodo) &&
    (!filter.departamento || row.departamentoId === filter.departamento) &&
    (!filter.texto || matchesRequest(row, filter.texto));
}
