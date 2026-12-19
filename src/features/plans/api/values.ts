import { id } from "../../../shared/api/contract/id";
import { numberLiteral } from "../../../shared/api/contract/numbers";

export function requireValue(ok: unknown): asserts ok {
  if (!ok) throw new Error("El resultado del corte no se pudo conciliar");
}
export const key = (value: unknown) => id(numberLiteral(value));
export const optional = (value: unknown) => value === null ? null : key(value);
export const text = (value: string) => typeof value === "string" && !!value.trim();
export const stamp = (value: string) => text(value) && Number.isFinite(Date.parse(value));
export const uuid = (value: string) => text(value) &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export const count = (value: unknown) => {
  requireValue(Number.isSafeInteger(value) && Number(value) >= 0);
  return Number(value);
};
export function quarter(value: unknown) {
  const result = count(value);
  requireValue(result >= 1 && result <= 4);
  return result;
}
export function cents(amount: string) {
  requireValue(typeof amount === "string" && /^\d{1,30}\.\d{2}$/.test(amount));
  return BigInt(amount.replace(".", ""));
}
export function identity(row: { requerimientoId: string; lineaId: string; trimestre: number | string }) {
  requireValue(text(row.requerimientoId) && uuid(row.lineaId));
  return JSON.stringify([row.requerimientoId, row.lineaId, quarter(row.trimestre)]);
}
