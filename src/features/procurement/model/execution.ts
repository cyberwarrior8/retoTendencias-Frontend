import { completeAmount } from "../../../shared/decimal";
import type { components } from "../../../shared/api/contract/openapi";
import { id } from "../../../shared/api/contract/id";
import { numberLiteral } from "../../../shared/api/contract/numbers";
import { validSupplier } from "../../../shared/api/contract/supplier";
import { check, fiscalYear, type PurchaseRecord } from "./purchases";

type Schema = components["schemas"];
export const stages = {
  orden: "Orden", contrato: "Contrato", recepcion: "Recepción", factura: "Factura", pago: "Pago",
};
export type Stage = keyof typeof stages;
export type Movement = ReturnType<typeof readMovement>;
export type Execution = ReturnType<typeof readExecution>;
export type Target = { origenId: string | null; tipo: Stage };
export type Command = Schema["RegistrarEjecucion"] & Target & { expedienteId: string };
export type Fields = Pick<Command, "numero" | "fecha" | "importe"> &
  { cantidad: string; proveedor?: string; partidaId?: string };
export type Balance = {
  origin: Movement | null;
  amount: bigint;
  units: bigint;
  usedAmount: bigint;
  usedUnits: bigint;
  children: Stage[];
};

const key = (v: unknown) => id(numberLiteral(v));
const number = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,49}$/;
const money = /^(?:0|[1-9]\d{0,15})\.\d{2}$/;
const quantity = /^(?:0|[1-9]\d{0,23})(?:\.\d{1,4})?$/;
const operation = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;
const next: Record<Stage | "solicitud", Stage[]> = {
  solicitud: ["orden"], orden: ["contrato", "recepcion"], contrato: ["recepcion"], recepcion: ["factura"],
  factura: ["pago"], pago: [],
};
export const quantified = (kind: Stage) => kind !== "factura" && kind !== "pago";
export const available = (b: Balance) => b.amount - b.usedAmount;
export const remaining = (b: Balance) => b.units - b.usedUnits;
export function scaled(value: string, decimals = 2) {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole + fraction.padEnd(decimals, "0"));
}
export function display(value: bigint, decimals = 2) {
  const digits = value.toString().padStart(decimals + 1, "0");
  return digits.slice(0, -decimals) + "." + digits.slice(-decimals);
}

function validDate(day: string, year: string) {
  return typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) && day.slice(0, 4) === year &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
}

function readMovement(value: unknown, header: { solicitudId: string; expedienteId: string; moneda: string; year: string }) {
  const row = value as Schema["RegistroEjecucion"];
  check(key(row?.solicitudId) === header.solicitudId && key(row.expedienteId) === header.expedienteId &&
    row.moneda === header.moneda && typeof row.tipo === "string" && Object.hasOwn(stages, row.tipo));
  const tipo = row.tipo as Stage;
  check(typeof row.numero === "string" && number.test(row.numero) && row.numero.toUpperCase() === row.numero &&
    typeof row.importe === "string" && money.test(row.importe) && scaled(row.importe) > 0n &&
    validDate(row.fecha, header.year) && typeof row.creado === "string" && row.creado.includes("T") &&
    Number.isFinite(Date.parse(row.creado)) && typeof row.referenciaOperacion === "string" &&
    operation.test(row.referenciaOperacion) && /[1-9a-f]/.test(row.referenciaOperacion));
  check(quantified(tipo) ? typeof row.cantidad === "string" && quantity.test(row.cantidad) &&
    scaled(row.cantidad, 4) > 0n : row.cantidad === null);
  const proveedor = row.proveedor ?? null;
  const partidaId = row.partidaId == null ? null : key(row.partidaId);
  check((proveedor === null || validSupplier(proveedor)) &&
    (tipo === "orden" || proveedor === null && partidaId === null));
  return { registroId: key(row.registroId), tipo, numero: row.numero,
    proveedor, partidaId,
    origenId: row.origenId === null ? null : key(row.origenId),
    importe: row.importe, cantidad: row.cantidad, fecha: row.fecha, usuarioId: key(row.usuarioId),
    referenciaOperacion: row.referenciaOperacion, creado: row.creado };
}

function balance(origin: Movement | null, amount: string, units: string | null): Balance {
  return { origin, amount: scaled(amount), units: units ? scaled(units, 4) : 0n,
    usedAmount: 0n, usedUnits: 0n, children: next[origin?.tipo ?? "solicitud"] };
}

export function readExecution(value: unknown, record: PurchaseRecord) {
  const row = value as Schema["EjecucionCompra"];
  const p = record.proceso;
  check(record.solicitud && key(row?.solicitudId) === record.solicitud.solicitudId &&
    key(row.expedienteId) === p.expedienteId && key(row.procesoId) === p.procesoId &&
    key(row.versionId) === p.versionId && key(row.grupoId) === p.grupoId && key(row.ejercicioId) === p.ejercicioId &&
    row.moneda === p.moneda && row.importe === p.importe && money.test(row.importe) &&
    typeof row.codigoUnidad === "string" && row.codigoUnidad.trim() &&
    typeof row.cantidad === "string" && /^(?:0|[1-9]\d{0,25})\.\d{4}$/.test(row.cantidad) && Array.isArray(row.registros));
  const year = fiscalYear(row.anio);
  check(year === p.anio);
  const header = { year, solicitudId: record.solicitud.solicitudId, expedienteId: p.expedienteId,
    moneda: row.moneda, unit: row.codigoUnidad, quantity: row.cantidad };
  const balances = new Map<string | null, Balance>([[null, balance(null, row.importe, row.cantidad)]]);
  const totals = { orden: 0n, contrato: 0n, recepcion: 0n, factura: 0n, pago: 0n };
  const numbers = new Set<string>();
  const operations = new Set<string>();
  let last = 0n;
  const movements = row.registros.map(item => {
    const doc = readMovement(item, header);
    const name = doc.tipo + "/" + doc.numero;
    const parent = balances.get(doc.origenId);
    check(parent && parent.children.includes(doc.tipo) && (!parent.origin || parent.origin.fecha <= doc.fecha) &&
      BigInt(doc.registroId) > last && !numbers.has(name) && !operations.has(doc.referenciaOperacion));
    last = BigInt(doc.registroId);
    operations.add(doc.referenciaOperacion);
    numbers.add(name);
    const current = balance(doc, doc.importe, doc.cantidad);
    // Cada hijo consume solo su origen inmediato. El primero fija la vía de la orden.
    parent.children = [doc.tipo];
    parent.usedAmount += current.amount;
    parent.usedUnits += current.units;
    check(available(parent) >= 0n && remaining(parent) >= 0n);
    totals[doc.tipo] += current.amount;
    balances.set(doc.registroId, current);
    return doc;
  });
  const partidas = (row.partidas ?? []).map(p => {
    check(typeof p.codigo === "string" && p.codigo.trim() && typeof p.nombre === "string" && p.nombre.trim());
    return { partidaId: key(p.partidaId), codigo: p.codigo, nombre: p.nombre };
  });
  check(new Set(partidas.map(p => p.partidaId)).size === partidas.length);
  return { ...header, movements, balances, totals, partidas };
}

export function validate(data: Execution, target: Target, form: Fields) {
  const parent = data.balances.get(target.origenId);
  if (!parent?.children.includes(target.tipo))
    return { field: null, message: "El origen ya no admite este documento. Revisa la vía de la orden." };
  if (!number.test(form.numero))
    return { field: "numero", message: "Usa de 1 a 50 letras A-Z, dígitos, puntos, barras o guiones. Empieza por letra o dígito." };
  if (!validDate(form.fecha, data.year) || parent.origin && form.fecha < parent.origin.fecha)
    return { field: "fecha", message: "Usa una fecha del ejercicio " + data.year + " igual o posterior a la del origen." };
  const amount = completeAmount(form.importe);
  if (!money.test(amount) || scaled(amount) === 0n)
    return { field: "importe", message: "Indica un importe positivo con punto y hasta dos decimales." };
  if (scaled(amount) > available(parent))
    return { field: "importe", message: "El importe supera el saldo disponible del origen." };
  if (quantified(target.tipo)) {
    if (!quantity.test(form.cantidad) || scaled(form.cantidad, 4) === 0n)
      return { field: "cantidad", message: "Indica una cantidad positiva con hasta cuatro decimales y punto." };
    if (scaled(form.cantidad, 4) > remaining(parent))
      return { field: "cantidad", message: "La cantidad supera el saldo disponible del origen." };
  }
  if (form.proveedor && (target.tipo !== "orden" || !validSupplier(form.proveedor)))
    return { field: "proveedor", message: "Usa hasta 120 caracteres, sin controles ni espacios en los extremos." };
  if (form.partidaId && (target.tipo !== "orden" || !data.partidas.some(p => p.partidaId === form.partidaId)))
    return { field: "partidaId", message: "Selecciona una partida activa de este ejercicio." };
}

export function command(data: Execution, target: Target, form: Fields): Command {
  check(!validate(data, target, form));
  return { expedienteId: data.expedienteId, tipo: target.tipo, origenId: target.origenId,
    moneda: data.moneda, importe: completeAmount(form.importe), numero: form.numero.toUpperCase(), fecha: form.fecha,
    cantidad: quantified(target.tipo) ? display(scaled(form.cantidad, 4), 4) : null,
    ...(form.proveedor && { proveedor: form.proveedor }), ...(form.partidaId && { partidaId: form.partidaId }),
    referenciaOperacion: crypto.randomUUID() };
}

export function matches(doc: Movement, sent: Command) {
  return doc.tipo === sent.tipo && doc.numero === sent.numero && doc.origenId === sent.origenId &&
    doc.importe === sent.importe && doc.cantidad === sent.cantidad && doc.fecha === sent.fecha &&
    doc.proveedor === (sent.proveedor ?? null) && doc.partidaId === (sent.partidaId ?? null) &&
    doc.referenciaOperacion === sent.referenciaOperacion;
}

export function receipt(value: unknown, data: Execution, sent: Command) {
  const doc = readMovement(value, data);
  check(matches(doc, sent));
  return doc;
}

export function reconcile(previous: Execution, current: Execution, sent?: Command, received?: Movement) {
  check(current.year === previous.year && current.unit === previous.unit && current.quantity === previous.quantity &&
    previous.movements.every((item, index) => JSON.stringify(item) === JSON.stringify(current.movements[index])));
  const saved = current.movements.find(m => m.referenciaOperacion === sent?.referenciaOperacion);
  if (received) check(saved && JSON.stringify(received) === JSON.stringify(saved));
  if (sent && saved) check(matches(saved, sent));
  return saved;
}
