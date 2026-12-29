import { labelKey, titleOf } from "./references";

export const categoryLabel = "Categoría de compra (UNSPSC)";

// Mantener el código permite distinguir nombres iguales sin usar la etiqueta como clave.
export function catalogLabel(name: unknown, code: string) {
  return titleOf(name, "Nombre no disponible") + " (" + code + ")";
}

export function categoryLabels(rows: { codigoUnspsc: string; nombreUnspsc?: string | null }[]) {
  const names = new Map<string, string>();
  for (const { codigoUnspsc: code, nombreUnspsc: name } of rows) {
    if (typeof name !== "string" || !name.trim()) continue;
    const previous = names.get(code);
    names.set(code, previous && labelKey(previous) !== labelKey(name) ? "Nombre ambiguo" : name);
  }
  return (code: string) => catalogLabel(names.get(code), code);
}
