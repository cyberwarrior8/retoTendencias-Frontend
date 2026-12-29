import { displayQuantity } from "../../../shared/decimal";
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

// Un grupo comparte unidad y trimestre. Sumar diezmilésimas evita redondeos intermedios.
export function totalQuantity(rows: { cantidad: string }[]) {
  const total = rows.reduce((sum, { cantidad }) => {
    const [units, decimals = ""] = cantidad.split(".");
    return sum + BigInt(units + decimals.padEnd(4, "0"));
  }, 0n);
  return displayQuantity(String(total / 10000n) + "." + String(total % 10000n).padStart(4, "0"));
}

export function exclusionReason(state: string) {
  switch (state) {
    case "borrador": return "La solicitud aún no se ha enviado a revisión.";
    case "en_revision": return "Falta la aprobación del área y de Presupuesto.";
    case "observado": return "Se solicitaron cambios en la solicitud.";
    case "corregido": return "Falta reenviar la solicitud corregida a revisión.";
    case "aprobado_area": return "Falta la aprobación de Presupuesto.";
    case "rechazado": return "La solicitud fue rechazada.";
    default: return "Sin aprobación presupuestaria.";
  }
}
