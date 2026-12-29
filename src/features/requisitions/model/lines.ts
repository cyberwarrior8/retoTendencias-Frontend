import type { components } from "../../../shared/api/contract/openapi";
import { displayQuantity } from "../../../shared/decimal";
import type { Session } from "../../../shared/api/contract/session";
import type { CatalogItem } from "../../catalog";
import type { Header } from "../api/headers";

type Schema = components["schemas"];
export type Line = Omit<Schema["LineaBorrador"], "lineaId" | "revisionInsumo"> & {
  lineaId?: string; revisionInsumo: string;
};
export type Snapshot = { header: Header; lines: Line[] };
export const quarters = [1, 2, 3, 4] as const;
export const editable = ["rubro", "descripcionTecnica", "precioUnitario",
  "cantidadT1", "cantidadT2", "cantidadT3", "cantidadT4"] as const;
export type Field = typeof editable[number];
export type Issue = { message: string; row?: number; field?: Field; code?: string };
export type Intent = { type: "save"; data: Schema["GuardarLineas"] } |
  { type: "send"; data: Schema["AccionRequerimiento"] };

export function canSend(session: Session) {
  return session.tenantId !== "0" && !!session.departamentoId && session.rol === "planificador" &&
    session.permisos.includes("requerimientos.consultar") && session.permisos.includes("requerimientos.enviar");
}

export function fromCatalog(item: CatalogItem, priceCurrency: string | null, currency: string, current?: Line): Line {
  return {
    codigoInsumo: item.codigo, revisionInsumo: item.revision, nombreInsumo: item.nombre,
    codigoAuxiliar: item.codigoAuxiliar, codigoUnspsc: item.codigoUnspsc, codigoUnidad: item.codigoUnidad,
    nombreUnspsc: item.nombreUnspsc, nombreAuxiliar: item.nombreAuxiliar, nombreUnidad: item.nombreUnidad,
    rubro: current?.rubro ?? "", lineaId: current?.lineaId,
    descripcionTecnica: current ? current.descripcionTecnica : item.descripcionTecnica,
    precioUnitario: current?.precioUnitario ?? (priceCurrency === currency ? item.precioReferencia : ""),
    cantidadT1: current?.cantidadT1 ?? "0", cantidadT2: current?.cantidadT2 ?? "0",
    cantidadT3: current?.cantidadT3 ?? "0", cantidadT4: current?.cantidadT4 ?? "0",
    importeT1: "", importeT2: "", importeT3: "", importeT4: "", importeAnual: "",
  };
}

export function input(line: Line): Schema["DatosLinea"] {
  return {
    lineaId: line.lineaId, codigoInsumo: line.codigoInsumo, revisionInsumo: line.revisionInsumo,
    rubro: line.rubro?.trim() ?? "", descripcionTecnica: line.descripcionTecnica,
    precioUnitario: line.precioUnitario, cantidadT1: line.cantidadT1, cantidadT2: line.cantidadT2,
    cantidadT3: line.cantidadT3, cantidadT4: line.cantidadT4,
  };
}

// DEC-04. Precio en centavos y cantidades en diezmilésimas, sin pasar por coma flotante.
const maximum = 999999999999999999n;
export function scaled(text: string, places: 2 | 4) {
  if (typeof text !== "string" || !/^\d+(?:\.\d+)?$/.test(text)) return;
  const [whole, part = ""] = text.split(".");
  const digits = whole.replace(/^0+/, "");
  if (digits.length + places > 18 || part.length > places) return;
  return BigInt(digits + part.padEnd(places, "0"));
}

export function amount(cents: bigint) {
  return String(cents / 100n) + "." + String(cents % 100n).padStart(2, "0");
}

export function calculate(line: Line) {
  const price = scaled(line.precioUnitario, 2);
  if (price === undefined) return { field: "precioUnitario" as const, message: "Usa un precio no negativo con punto y hasta dos decimales." };
  const parts: string[] = [];
  let annual = 0n;
  for (const q of quarters) {
    const field = `cantidadT${q}` as const;
    const quantity = scaled(line[field], 4);
    if (quantity === undefined) return { field, message: "Usa una cantidad no negativa con punto y hasta cuatro decimales." };
    const cents = (price * quantity + 5000n) / 10000n;
    annual += cents;
    if (annual > maximum) return { field, message: "El importe de la línea supera el máximo admitido." };
    parts.push(amount(cents));
  }
  return { parts, annual };
}

export function preview(lines: Line[]) {
  let total = 0n;
  const totals = [0n, 0n, 0n, 0n];
  for (const [row, line] of lines.entries()) {
    const result = calculate(line);
    if (result.field) return { issue: { row, field: result.field, message: result.message } };
    total += result.annual;
    if (total > maximum) return { issue: { row, message: "El total anual supera el máximo admitido." } };
    result.parts.forEach((part, index) => { totals[index] += scaled(part, 2)!; });
  }
  return { annual: amount(total), parts: totals.map(amount) };
}

export function validate(lines: Line[]): Issue | undefined {
  for (const [row, line] of lines.entries()) {
    const category = line.rubro?.trim() ?? "";
    if (!category || [...category].length > 120 || /\p{Cc}/u.test(category))
      return { row, field: "rubro", message: "Indica un rubro de 1 a 120 caracteres sin saltos de línea." };
    if ([...line.descripcionTecnica ?? ""].length > 2000 || line.descripcionTecnica?.includes("\0"))
      return { row, field: "descripcionTecnica", message: "Usa hasta 2 000 caracteres válidos." };
  }
  return preview(lines).issue;
}

export function intent(source: Snapshot, lines: Line[], reason?: string): Intent {
  const common = { revisionEsperada: source.header.revision, referenciaOperacion: crypto.randomUUID() };
  if (reason !== undefined) {
    if (lines !== source.lines) throw new Error("Hay cambios sin guardar.");
    return { type: "send", data: { ...common, accion: "EnviarRevision", motivo: reason.trim() || null } };
  }
  return { type: "save", data: { ...common, lineas: lines.map(input) } };
}

// Si la edición se deshizo por completo, recuperar también los importes confirmados.
// Ignorar solo los ceros que la interfaz oculta en las cantidades. Conservar el texto del rubro.
export function editedLines(original: Line[], proposal: Line[]) {
  if (original === proposal) return original;
  const restored = original.length === proposal.length && original.every((line, i) => {
    const next = proposal[i];
    return line === next || (line.lineaId === next.lineaId && line.codigoInsumo === next.codigoInsumo &&
      line.revisionInsumo === next.revisionInsumo && editable.every(key => {
        const before = line[key] ?? "", after = next[key] ?? "";
        return before === after || (key.startsWith("cantidad") && displayQuantity(before) === displayQuantity(after));
      }));
  });
  return restored ? original : proposal;
}

// Recuperar la propuesta sobre otra revisión solo si las líneas de partida siguen intactas.
export function sameLines(first: Line[], other: Line[]) {
  return first.length === other.length &&
    first.every((line, index) => JSON.stringify(input(line)) === JSON.stringify(input(other[index])));
}
