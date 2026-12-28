import type { Preview } from "../api/consolidation";
import { cents } from "../api/values";

type Rows = Preview["requerimientos"];

// Cada vista previa pertenece a un único ejercicio, periodo y moneda, validados al leer la API.
export function summarize(rows: Rows) {
  let amount = 0n;
  let approved = 0;
  let lines = 0;
  for (const row of rows) {
    if (!row.elegible) continue;
    amount += cents(row.montoAnual!);
    approved++;
    lines += row.numeroLineas;
  }
  return { amount, lines, approved, excluded: rows.length - approved };
}

export function displayAmount(amount: bigint, currency: string) {
  const units = (amount / 100n).toLocaleString("es-DO");
  const fraction = String(amount % 100n).padStart(2, "0");
  return units + "." + fraction + " " + currency;
}

export function listed(values: string[]) {
  return Array.from(new Set(values)).sort((a, b) => a.localeCompare(b, "es", { numeric: true }));
}
