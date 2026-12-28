import type { Balance, Classifier, Filters } from "../api/budget";

export const labels: Record<Classifier["tipo"] | "auxiliar", string> = {
  partida: "Partida", programa: "Programa", subprograma: "Subprograma", actividad: "Actividad",
  proyecto: "Proyecto", fondo: "Fondo", fuente: "Fuente", financiador: "Financiador", auxiliar: "Auxiliar",
};

export const states: Record<Balance["condicion"], string> = {
  DISPONIBLE: "Con saldo", CERO: "Techo en cero", AGOTADO: "Saldo agotado",
  TECHO_NO_CONFIGURADO: "Sin techo configurado",
};

export function name(item: { codigo: string; nombre: string }) {
  return item.codigo + " - " + item.nombre;
}

export function caption(row: Balance, context: Filters, institution: string) {
  if (row.nivel === "INSTITUCIONAL") return ["Institución", institution];
  if (row.nivel === "DEPARTAMENTAL") return ["Departamento", name(context.department)];
  if (row.nivel === "PARTICIPACION") return ["Participación del departamento",
    name(context.department) + " en " + name(context.project!)];
  return row.fuenteId
    ? ["Proyecto por fuente", name(context.project!) + " con fuente " + name(context.source!)]
    : ["Proyecto", name(context.project!) + (context.source ? " (general)" : "")];
}

export function money(amount: string) {
  const [whole, fraction] = amount.split(".");
  return BigInt(whole).toLocaleString("en-US") + "." + fraction;
}

export function hierarchy(items: Classifier[], row: Classifier, compact = false): string {
  const label = compact ? row.codigo : name(row);
  const type = row.tipo === "actividad" ? "subprograma" : row.tipo === "subprograma" ? "programa" : null;
  if (!type) return label;
  const parent = items.find(i => i.tipo === type && i.id === row.padreId);
  if (!parent) throw new Error("Falta el clasificador superior");
  return hierarchy(items, parent, compact) + " → " + label;
}
