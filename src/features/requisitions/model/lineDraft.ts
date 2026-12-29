import type { Fields } from "../../../shared/auth/forms";
import type { Line } from "./lines";

// La propuesta puede estar incompleta. Los importes los vuelve a calcular la vista previa.
export function lineFields(lines: Line[], row: number, reason: string): Fields {
  return {
    fila: String(row), motivo: reason,
    lineas: JSON.stringify(lines.map(line => ({
      lineaId: line.lineaId, codigoInsumo: line.codigoInsumo, revisionInsumo: line.revisionInsumo,
      nombreInsumo: line.nombreInsumo, codigoUnidad: line.codigoUnidad,
      codigoUnspsc: line.codigoUnspsc, codigoAuxiliar: line.codigoAuxiliar,
      nombreUnidad: line.nombreUnidad, nombreAuxiliar: line.nombreAuxiliar, nombreUnspsc: line.nombreUnspsc,
      rubro: line.rubro, descripcionTecnica: line.descripcionTecnica, precioUnitario: line.precioUnitario,
      cantidadT1: line.cantidadT1, cantidadT2: line.cantidadT2, cantidadT3: line.cantidadT3, cantidadT4: line.cantidadT4,
    }))),
  };
}

export function resumeLines(saved: Fields | undefined, original: Line[]) {
  if (!saved?.lineas) return;
  const originals = new Map(original.map(line => [line.lineaId, line]));
  const ids = new Set(originals.keys());
  let rows: unknown;
  try { rows = JSON.parse(saved.lineas); } catch { return; }
  if (!Array.isArray(rows) || rows.length > 5000) return;
  const lines: Line[] = [];
  for (const line of rows) {
    if (!line || typeof line !== "object" || Array.isArray(line)) return;
    const { lineaId, codigoInsumo, revisionInsumo, nombreInsumo, codigoUnidad, codigoUnspsc, codigoAuxiliar,
      rubro, descripcionTecnica, precioUnitario, cantidadT1, cantidadT2, cantidadT3, cantidadT4 } = line;
    if ((lineaId !== undefined && (typeof lineaId !== "string" || !ids.delete(lineaId))) ||
      ![codigoInsumo, nombreInsumo, codigoUnidad, codigoUnspsc, codigoAuxiliar].every(v => typeof v === "string" && v.trim()) ||
      typeof revisionInsumo !== "string" || !/^[1-9]\d{0,18}$/.test(revisionInsumo) ||
      (rubro !== null && typeof rubro !== "string") || (descripcionTecnica !== null && typeof descripcionTecnica !== "string") ||
      ![precioUnitario, cantidadT1, cantidadT2, cantidadT3, cantidadT4].every(v => typeof v === "string")) return;
    const source = originals.get(lineaId);
    const labels = source && source.codigoInsumo === codigoInsumo && source.revisionInsumo === revisionInsumo &&
      source.codigoUnidad === codigoUnidad && source.codigoUnspsc === codigoUnspsc && source.codigoAuxiliar === codigoAuxiliar
      ? source : line;
    const name = (value: unknown) => typeof value === "string" && value.trim() ? value : undefined;
    lines.push({ lineaId, codigoInsumo, revisionInsumo, nombreInsumo, codigoUnidad, codigoUnspsc, codigoAuxiliar,
      nombreUnidad: name(labels.nombreUnidad), nombreAuxiliar: name(labels.nombreAuxiliar), nombreUnspsc: name(labels.nombreUnspsc),
      rubro, descripcionTecnica, precioUnitario, cantidadT1, cantidadT2, cantidadT3, cantidadT4,
      importeT1: "", importeT2: "", importeT3: "", importeT4: "", importeAnual: "" });
  }
  const row = Number(saved.fila);
  return { lines, row: Number.isInteger(row) && row >= 0 && row < lines.length ? row : 0 };
}
