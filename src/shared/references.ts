import type { components } from "./api/contract/openapi";

type Context = components["schemas"]["ContextoRequerimiento"];
type Request = {
  contexto?: Context | null;
  anio: number | string;
  departamentoId: string;
  periodoId: string;
};

export function titleOf(value: unknown, fallback: string) {
  return typeof value === "string" && value.trim() ? value : fallback;
}

export function civilInterval({ desde, hasta }: { desde: string; hasta: string }) {
  const civil = (date: string) => date.split("-").reverse().join("/");
  return civil(desde) + " – " + civil(hasta);
}

export function periodDates(context?: Context | null) {
  const iso = (date: unknown) => typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
  return context && iso(context.desde) && iso(context.hasta) && context.desde <= context.hasta
    ? civilInterval(context) : "";
}

export function departmentName(row: { departamentoId: string; departamento?: string | null }) {
  return titleOf(row.departamento, "Departamento " + row.departamentoId);
}

export function requestContext(row: Request) {
  const unit = titleOf(row.contexto?.departamento, "Departamento " + row.departamentoId);
  const dates = periodDates(row.contexto) || "Periodo " + row.periodoId;
  return [row.anio, unit, dates].join(", ");
}

// Una abreviatura de lectura. La navegación, las búsquedas y las copias usan la clave completa.
export function shortKey(value: string) {
  return value.length > 20 ? value.slice(0, 8) + "…" + value.slice(-6) : value;
}

// Solo para comparar o buscar. El nombre presentado y las claves de escritura no cambian.
export function labelKey(text: string) {
  return text.trim().replace(/\s+/gu, " ").normalize("NFC").toLocaleLowerCase("es");
}

export function matchesRequest(row: Request & { requerimientoId: string }, query: string) {
  const term = labelKey(query);
  return [row.requerimientoId, shortKey(row.requerimientoId), row.departamentoId, row.periodoId,
    requestContext(row), row.contexto?.desde, row.contexto?.hasta]
    .some(field => typeof field === "string" && labelKey(field).includes(term));
}

// Dos versiones de la misma unidad pueden conservar nombre y código.
export function departmentLabels(rows: readonly { departamentoId: string; departamento?: string | null }[]) {
  return distinctLabels(new Map(rows.map(row => [row.departamentoId, departmentName(row)])), "Departamento ");
}

export function distinctLabels(names: ReadonlyMap<string, string>, prefix = "ID ") {
  const used = new Set<string>();
  const duplicates = new Set<string>();
  for (const name of names.values()) {
    const key = labelKey(name);
    if (used.has(key)) duplicates.add(key);
    used.add(key);
  }
  return (id: string) => {
    const name = names.get(id) ?? prefix + id;
    return duplicates.has(labelKey(name)) ? name + " (ID " + id + ")" : name;
  };
}
