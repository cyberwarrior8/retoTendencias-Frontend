import { completeAmount, displayQuantity } from "../../src/shared/decimal";
import { afterEach, expect, test, vi } from "vitest";
import { ApiError, createClient } from "../../src/shared/api/client";
import { parseExact } from "../../src/shared/api/contract/numbers";
import { execution, rejection } from "../../src/features/procurement/api/execution";
import { available, command, display, readExecution, receipt, reconcile, remaining,
  validate, type Target } from "../../src/features/procurement/model/execution";
import { readRecord } from "../../src/features/procurement/model/purchases";

const max = "9223372036854775807";
const stamp = "2026-12-13T17:20:21Z";
const header = { solicitudId: max, expedienteId: "9", procesoId: "8", versionId: "7", grupoId: "6", ejercicioId: "5",
  anio: 2026, codigoUnidad: "RES", moneda: "DOP", importe: "7.51", cantidad: "1.5000", registros: [] };
const file = (importe = header.importe) => readRecord({
  proceso: { ...header, periodoId: "2", estado: "iniciado", modalidad: "DEMO-B", revision: "1",
    numero: "PC-8", creado: stamp, referenciaOperacion: crypto.randomUUID(), importe },
  solicitud: { solicitudId: max, numero: "SC-" + max, creada: stamp, referenciaOperacion: crypto.randomUUID() },
});
const record = file();
const raw = { solicitudId: max, expedienteId: "9", registroId: 1, tipo: "orden", numero: "OC-1", origenId: null,
  usuarioId: "10", moneda: "DOP", importe: "7.51", cantidad: "1.5000", fecha: "2026-02-03",
  referenciaOperacion: crypto.randomUUID(), creado: stamp };
const withOrder = readExecution({ ...header, registros: [raw] }, record);
const partial = { ...raw, tipo: "recepcion", registroId: 2, numero: "R-1", origenId: 1,
  importe: "4.00", cantidad: "0.7500", referenciaOperacion: crypto.randomUUID() };
const current = readExecution({ ...header, registros: [raw, partial] }, record);
const target: Target = { tipo: "recepcion", origenId: "1" };
const form = { numero: "r-2", importe: "3.51", cantidad: "0.75", fecha: "2026-02-04" };

afterEach(() => vi.unstubAllGlobals());

test("UX-03 · el historial vacío también debe coincidir con el ejercicio del expediente", () => {
  expect(() => readExecution({ ...header, anio: 2027 }, record)).toThrow();
});

test("proveedor y partida forman parte de la orden, del recibo y de la recuperación", () => {
  const order: Target = { tipo: "orden", origenId: null };
  const partidas = [{ partidaId: max, codigo: "PT", nombre: "Oficina" }];
  const data = readExecution({ ...header, partidas }, record);
  const fields = { ...form, proveedor: "Norte & Este", partidaId: max };
  const sent = command(data, order, fields);
  expect(sent.partidaId).toBe(max);
  expect(sent.proveedor).toBe(fields.proveedor);
  for (const patch of [{ proveedor: " Norte" }, { proveedor: "Norte\u0085Este" }, { proveedor: "📦".repeat(61) },
    { partidaId: "1" }]) expect(() => command(data, order, { ...fields, ...patch })).toThrow();
  expect(() => command(current, target, fields)).toThrow();
  const saved = { ...raw, ...sent };
  const confirmed = receipt(saved, data, sent);
  // Una partida puede cerrarse después de la compra y salir del selector.
  const latest = readExecution({ ...header, registros: [saved] }, record);
  expect(reconcile(data, latest, sent)).toEqual(confirmed);
  for (const patch of [{ proveedor: null }, { partidaId: "1" }]) {
    expect(() => receipt({ ...saved, ...patch }, data, sent)).toThrow();
    expect(() => reconcile(data, latest, { ...sent, ...patch })).toThrow();
  }
  expect(withOrder.movements[0]).toMatchObject({ proveedor: null, partidaId: null });
  expect(command(data, order, form)).not.toHaveProperty("partidaId");
});

test("identificadores int64, centavos y diezmilésimas se conservan al descontar un parcial", () => {
  const importe = "9999999999999999.99";
  const cantidad = "999999999999999999999999.9999";
  const data = { ...header, importe, cantidad, registros: [{ ...raw, registroId: max, importe: "0.01", cantidad: "0.0001" }] };
  const exact = readExecution(parseExact(JSON.stringify(data).replaceAll('"' + max + '"', max)), file(importe));
  expect(exact.solicitudId).toBe(max);
  expect(exact.movements[0].registroId).toBe(max);
  const balance = exact.balances.get(null)!;
  expect(display(available(balance))).toBe("9999999999999999.98");
  expect(display(remaining(balance), 4)).toBe("999999999999999999999999.9998");
  const sent = command(exact, { tipo: "contrato", origenId: max }, { ...form, importe: "0.01", cantidad: "0.0001" });
  expect(sent.origenId).toBe(max);
  expect(sent.moneda).toBe("DOP");
});

test("la vía directa bloquea contratos posteriores y concilia ambos límites con el origen inmediato", () => {
  expect(withOrder.balances.get("1")?.children).toEqual(["contrato", "recepcion"]);
  expect(current.balances.get("1")?.children).toEqual(["recepcion"]);
  expect(validate(current, target, form)).toBeUndefined();
  expect(validate(current, { tipo: "contrato", origenId: "1" }, form)).toBeDefined();
  expect(validate(current, { ...target, origenId: "6" }, form)).toBeDefined();
  expect(current.totals).toEqual({ orden: 751n, contrato: 0n, recepcion: 400n, factura: 0n, pago: 0n });
  for (const patch of [{ numero: "_foo" }, { numero: "á" }, { numero: "A".repeat(51) }, { fecha: "2026-02-29" },
    { fecha: "2027-01-01" }, { fecha: "2026-02-02" }, { importe: "0.00" }, { importe: "03.51" }, { importe: "3.52" },
    { importe: "3.510" }, { importe: "3,51" }, { cantidad: "0.7501" }, { cantidad: "0" }, { cantidad: "1e-1" },
    { cantidad: "0.00001" }]) {
    expect(() => command(current, target, { ...form, ...patch })).toThrow();
  }
  expect(command(current, { tipo: "factura", origenId: "2" }, form).cantidad).toBeNull();
});

test("se rechazan vínculos, tipos, fechas, referencias y acumulados incompatibles", () => {
  for (const patch of [{ anio: 2025 }, { versionId: 9 }, { grupoId: 1 }, { solicitudId: 1 }, { expedienteId: "8" },
    { codigoUnidad: "" }, { importe: "7.50" }, { moneda: "USD" }, { cantidad: "1.0000" },
    { registros: [partial, raw] }, { registros: [raw, raw] }])
    expect(() => readExecution({ ...header, registros: [raw], ...patch }, record)).toThrow();
  for (const patch of [{ referenciaOperacion: raw.referenciaOperacion }, { tipo: "pago", cantidad: null },
    { fecha: "2026-01-02" }, { moneda: "USD" }, { expedienteId: "12" }, { importe: "7.52" }, { cantidad: "1.5001" },
    { origenId: null }, { tipo: "toString" }, { cantidad: null }, { usuarioId: -1 }, { registroId: 0 }])
    expect(() => readExecution({ ...header, registros: [raw, { ...partial, ...patch }] }, record)).toThrow();
  const third = { ...partial, registroId: 3, importe: "3.51", referenciaOperacion: crypto.randomUUID() };
  expect(() => readExecution({ ...header, registros: [raw, partial, third] }, record)).toThrow();
  expect(() => readExecution({ ...header, registros: [raw, partial, { ...third, tipo: "contrato" }] }, record)).toThrow();
});

test("la confirmación exige la propuesta exacta y preserva todos los registros previos", () => {
  const sent = command(current, target, form);
  expect(sent.numero).toBe("R-2");
  expect(sent.cantidad).toBe("0.7500");
  const saved = { ...raw, ...sent, registroId: 3 };
  const post = receipt(saved, current, sent);
  const verified = readExecution({ ...header, registros: [raw, partial, saved] }, record);
  expect(reconcile(current, verified, sent, post)).toEqual(post);
  expect(reconcile(current, verified, sent)).toEqual(post);
  expect(reconcile(current, current, sent)).toBeUndefined();
  expect(() => reconcile(current, current, sent, post)).toThrow();
  expect(() => reconcile(current, withOrder)).toThrow();
  expect(() => reconcile(current, verified, { ...sent, fecha: "2026-02-05" })).toThrow();
  expect(() => receipt({ ...saved, importe: "1.20" }, current, sent)).toThrow();
  expect(() => receipt({ ...saved, solicitudId: "3" }, current, sent)).toThrow();
});

test("la consulta requiere el ámbito de compras y el registro requiere compras.iniciar", async () => {
  const signal = new AbortController().signal;
  const scope = { tenantId: "101", institucion: "A", sujeto: "demo", departamentoId: null, rol: "compras",
    permisos: ["sesion.consultar", "compras.consultar", "compras.adjuntar"] };
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(header));
  vi.stubGlobal("fetch", fetch);
  const api = createClient("https://example.invalid/api/v1", "demo", signal, vi.fn());
  const reader = execution(api, scope, record, signal);
  expect(() => execution(api, { ...scope, departamentoId: "11" }, record, signal)).toThrow();
  expect((await reader.read()).movements).toEqual([]);
  expect(fetch.mock.calls[0][0].pathname).toBe("/api/v1/compras/solicitudes/" + max + "/ejecucion");
  expect(() => reader.submit(current, command(current, target, form))).toThrow();
  expect(fetch).toHaveBeenCalledTimes(1);
  for (const [code, message] of [["NUMERO_DUPLICADO", "duplicado"], ["IMPORTE_EXCEDIDO", "importe"],
    ["ORIGEN_INCOMPATIBLE", "origen"], ["CANTIDAD_EXCEDIDA", "cantidad"], ["MONEDA_INCOMPATIBLE", "moneda"]])
    expect(rejection(new ApiError(409, { code }))).toContain(message);
  expect(rejection(new ApiError(503, null))).toBeUndefined();
});

test("completa los centavos del formulario antes de validar y construir la operación", () => {
  for (const raw of ["3", "3.", "3.0", "3.00"]) {
    expect(command(current, target, { ...form, importe: raw }).importe).toBe("3.00");
  }
  expect(completeAmount("15.1")).toBe("15.10");
  expect(completeAmount("9999999999999999.9")).toBe("9999999999999999.90");
  for (const raw of ["", ".", "0.", "03", "3.000", "1,0", "3.5.1", "1e0", "1 ", "-1", "4."]) {
    expect(validate(current, target, { ...form, importe: raw })?.field).toBe("importe");
  }
  expect(() => readExecution({ ...header, registros: [{ ...raw, importe: "3." }] }, record)).toThrow();
});

test("la cantidad visible conserva precisión y no oculta formatos inválidos", () => {
  for (const [value, expected] of [["0.0000", "0"], ["3.0000", "3"], ["15.0010", "15.001"],
    ["0.0001", "0.0001"], ["12.00000", "12.00000"], ["12.", "12."], ["200", "200"]]) {
    expect(displayQuantity(value)).toBe(expected);
  }
});
