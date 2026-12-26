import { afterEach, expect, test, vi } from "vitest";
import { navigation } from "../../src/app/routes/protected";
import { ApiError, createClient } from "../../src/shared/api/client";
import { parseExact } from "../../src/shared/api/contract/numbers";
import { purchases, rejection, resolve } from "../../src/features/procurement/api/purchases";
import { canConsult, canStart, consistent, matches, openPurchase, readLines, readMethods, readPurchase, readRecord,
  readRecords, requestPurchase } from "../../src/features/procurement/model/purchases";

const max = "9223372036854775807";
const scope = { tenantId: "101", institucion: "A", sujeto: "demo", departamentoId: null, rol: "compras",
  permisos: ["sesion.consultar", "compras.consultar", "compras.iniciar", "compras.adjuntar"] };
const when = "2026-12-15T18:05:12.412315Z";
const origin = { ejercicioId: "1001", anio: 2026, periodoId: "5", versionId: "28", grupoId: max,
  moneda: "DOP", importe: "9007199254740991.99" };
const published = { ...origin, revisionPublicada: 3, corte: when, departamentoId: 11, trimestre: 2,
  codigoUnspsc: "14111507", rubro: "Oficina", codigoUnidad: "RES", codigoAuxiliar: "211101",
  elegible: true, bloqueo: null, origenes: 2, procesosActivos: [] };
const [line] = readLines(parseExact(JSON.stringify([published]).replace('"' + max + '"', max)));
const method = { codigo: "DEMO-A", nombre: "Ensayo", desde: "2026-01-01", hasta: null };
const methods = readMethods([method]);
const opening = openPurchase(line, "DEMO-A", methods);
const process = { ...origin, procesoId: max, numero: "PC-" + max, expedienteId: max, revision: 1, estado: "iniciado",
  modalidad: method.codigo, referenciaOperacion: opening.data.referenciaOperacion, creado: when };
const pending = readRecord({ proceso: process, solicitud: null });
const request = requestPurchase(pending);
const confirmed = readRecord({ proceso: process, solicitud: { solicitudId: max, numero: "SC-" + max,
  referenciaOperacion: request.data.referenciaOperacion, creada: when } });
const occupied = { ...published, elegible: false, bloqueo: "PROCESO_ACTIVO", procesosActivos: [max] };
const files = { methods, lines: readLines([occupied]), records: [confirmed] };

function service() {
  const signal = new AbortController().signal;
  const api = createClient("https://example.invalid/api/v1", "demo", signal, vi.fn());
  return purchases(api, scope, signal);
}
afterEach(() => vi.unstubAllGlobals());

test("el ámbito y permisos delimitan el acceso a compras sin fijar el número de permisos", async () => {
  expect(canStart(scope)).toBe(true);
  const read = { ...scope, permisos: scope.permisos.filter(p => p !== "compras.iniciar") };
  expect(canConsult(read)).toBe(true);
  expect(canStart(read)).toBe(false);
  for (const session of [read, { ...scope, departamentoId: "11" }, { ...scope, tenantId: "0" },
    { ...scope, rol: "administrador" }, { ...scope, permisos: ["compras.iniciar"] }]) {
    expect(canConsult(session)).toBe(session === read);
    const nav = navigation(session.permisos, "#compras", session.tenantId === "0", session.departamentoId, session.rol);
    expect(!!nav.current).toBe(session === read);
  }
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(read))
    .mockResolvedValueOnce(Response.json({ ...scope, tenantId: "202" }));
  vi.stubGlobal("fetch", fetch);
  expect(await service().verify()).toBe(false);
  expect(await service().verify()).toBe(false);
});

test("UX-03 · el año fiscal es independiente del ID y pertenece a la línea y al expediente", () => {
  expect([line.ejercicioId, line.anio, pending.proceso.anio]).toEqual(["1001", "2026", "2026"]);
  for (const anio of [undefined, null, 0, -1, 2026.5, 10000]) {
    expect(() => readLines([{ ...published, anio }])).toThrow();
    expect(() => readPurchase({ ...process, anio })).toThrow();
  }
  const other = readPurchase({ ...process, anio: 2027 });
  expect(other.anio).toBe("2027");
  expect(consistent(files.lines, [{ ...confirmed, proceso: other }])).toBe(false);
  expect(consistent([{ ...files.lines[0], versionId: "29" }], [{ ...confirmed, proceso: other }])).toBe(false);
});

test("solo la publicación válida y una modalidad disponible pueden abrir un expediente", () => {
  expect(line.grupoId).toBe(max);
  expect(line.importe).toBe(origin.importe);
  expect(opening.data).toEqual({ grupoId: max, versionId: "28", revisionEsperada: "3", modalidad: "DEMO-A",
    referenciaOperacion: expect.any(String) });
  for (const patch of [{ importe: 25 }, { importe: "0.001" }, { revisionPublicada: 1 }, { trimestre: 0 },
    { grupoId: "9223372036854775808" }, { procesosActivos: [1] }, { elegible: false }, { origenes: 0 }])
    expect(() => readLines([{ ...published, ...patch }])).toThrow();
  expect(() => readMethods([method, method])).toThrow();
  expect(() => readMethods([{ ...method, hasta: "2026-02-29" }])).toThrow();
  expect(() => openPurchase(line, "OTRA", methods)).toThrow();
  expect(() => openPurchase(files.lines[0], "DEMO-A", methods)).toThrow();
  expect(() => requestPurchase(confirmed)).toThrow();
});

test("las dos escrituras requieren recibos coherentes con su propia intención", () => {
  expect(matches(pending, opening)).toBe(true);
  expect(matches(pending, request)).toBe(false);
  expect(matches(confirmed, request)).toBe(true);
  expect(request.data).toEqual({ revisionEsperada: "1", referenciaOperacion: expect.any(String) });
  expect(() => readRecords([pending, confirmed])).toThrow();
  expect(() => readPurchase({ ...process, numero: "PC-1" })).toThrow();
  for (const patch of [{ grupoId: "2" }, { ejercicioId: "1" }, { anio: "2027" }, { periodoId: "2" }, { versionId: "9" },
    { moneda: "USD" }, { importe: "9007199254740991.98" }, { modalidad: "B" }, { referenciaOperacion: crypto.randomUUID() }]) {
    const other = { ...confirmed, proceso: { ...confirmed.proceso, ...patch } };
    expect(matches(other, opening)).toBe(false);
    expect(matches(other, request)).toBe(false);
  }
  expect(() => resolve(request, files, { ...confirmed, solicitud: null })).toThrow();
  expect(() => resolve(request, files, { ...confirmed, proceso: { ...confirmed.proceso, expedienteId: "2" } })).toThrow();
});

test("los orígenes compartidos conservan el proceso anterior y bloquean una segunda apertura", () => {
  const [merged] = readLines([{ ...occupied, versionId: 29, importe: "123.45" }]);
  expect(consistent([merged], [confirmed])).toBe(true);
  expect(consistent([line], [confirmed])).toBe(false);
  expect(consistent([merged], [])).toBe(false);
  expect(consistent(files.lines, [confirmed])).toBe(true);
  const original = openPurchase({ ...merged, procesosActivos: [], bloqueo: null, elegible: true }, "DEMO-A", methods);
  const result = resolve(original, { ...files, lines: [merged] });
  expect(result.record).toEqual(confirmed);
  expect(result.error).toContain("Otro proceso");
  expect(result.retry).toBeUndefined();
});

test("distingue respuesta perdida, conflicto, expediente incompleto y reintento", () => {
  expect(resolve(opening, files, pending)).toMatchObject({ confirmed: true, record: confirmed });
  expect(resolve(request, files)).toMatchObject({ confirmed: true, record: confirmed });
  const rejected = resolve(request, files, undefined, "Conflicto de referencia");
  expect(rejected).toEqual({ record: confirmed, error: "Conflicto de referencia" });
  expect(resolve(opening, { methods, lines: [line], records: [] })).toEqual({ retry: true });
  expect(resolve(request, { ...files, records: [pending] })).toEqual({ retry: true, record: pending });
  expect(resolve(requestPurchase(pending), files).error).toContain("ya tiene una solicitud");
  expect(resolve(opening, { methods, lines: [], records: [] }).error).toContain("publicación cambió");
  expect(rejection(new ApiError(409, { code: "PROCESO_ACTIVO" }))).toContain("Otro proceso");
  expect(rejection(new ApiError(503, null))).toBeUndefined();
});

test("un enlace de solicitud exige la misma ficha", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(confirmed))
    .mockResolvedValueOnce(Response.json({ ...confirmed, proceso: { ...process, expedienteId: "2" } }));
  vi.stubGlobal("fetch", fetch);
  expect(await service().detail(confirmed)).toEqual(confirmed);
  expect(fetch.mock.calls[0][0].pathname).toEqual("/api/v1/compras/solicitudes/" + max);
  await expect(service().detail(confirmed)).rejects.toThrow();
});
