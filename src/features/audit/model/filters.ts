export const initial = { actor: "", accion: "", desde: "", hasta: "", limite: "25" };
export type Filters = typeof initial;
export type FilterKey = keyof Filters;
export type Issue = { message: string; field?: FilterKey };

const iso = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(Z|([+-])(\d{2}):(\d{2}))$/;

// Date proporciona el calendario. Los microsegundos se mantienen fuera de su precisión de milisegundos.
export function instant(text: string) {
  const parts = typeof text === "string" && iso.exec(text);
  if (!parts || parts[1].startsWith("0000")) return;
  const wall = new Date(parts[1] + "Z");
  if (!Number.isFinite(wall.getTime()) || wall.toISOString().slice(0, 19) !== parts[1]) return;
  const minutes = Number(parts[6] ?? 0);
  const offset = Number(parts[5] ?? 0) * 60 + minutes;
  if (minutes > 59 || offset > 14 * 60) return;
  const utc = wall.getTime() - (parts[4] === "-" ? -1 : 1) * offset * 60_000;
  const fraction = (parts[2] ?? "").padEnd(6, "0");
  const normalized = new Date(utc);
  if (normalized.getUTCFullYear() < 1 || normalized.getUTCFullYear() > 9999) return;
  const micros = BigInt(utc) * 1000n + BigInt(fraction);
  if (micros === -62135596800000000n) return;
  return { micros, utc: normalized.toISOString().slice(0, 19).replace("T", " ") + "." + fraction + " UTC" };
}

export function validate(draft: Filters): Issue | undefined {
  for (const field of ["actor", "accion"] as const) {
    const value = draft[field];
    if (value && (!value.trim() || value.length > 255 || /\p{Cc}/u.test(value)))
      return { field, message: "Usa hasta 255 caracteres sin controles. Borra el campo para omitirlo." };
  }
  for (const field of ["desde", "hasta"] as const) {
    if (draft[field] && !instant(draft[field]))
      return { field, message: "Indica una fecha y hora válidas con segundos, hasta seis decimales y zona Z o ±hh:mm." };
  }
  if (draft.desde && draft.hasta && instant(draft.desde)!.micros >= instant(draft.hasta)!.micros)
    return { field: "hasta", message: "El fin debe ser posterior al inicio, teniendo en cuenta la zona horaria." };
  if (!/^(?:[1-9]\d?|100)$/.test(draft.limite))
    return { field: "limite", message: "Indica un número entero del 1 al 100." };
}

export function query(filters: Filters, cursor?: string) {
  if (validate(filters)) throw new Error("Filtros inválidos");
  const params = new URLSearchParams({ limite: filters.limite });
  for (const name of ["actor", "accion", "desde", "hasta"] as const)
    if (filters[name]) params.set(name, filters[name].trim());
  if (cursor) params.set("cursor", cursor);
  return "auditoria?" + params;
}
