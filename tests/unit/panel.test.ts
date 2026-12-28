import { filterFields, savedFilters } from "../../src/features/reports/model/filterCopy";
import { afterEach, expect, test, vi } from "vitest";
import { navigation } from "../../src/app/routes/protected";
import { createClient } from "../../src/shared/api/client";
import { parseExact } from "../../src/shared/api/contract/numbers";
import { reporting } from "../../src/features/reports/api/panel";
import { cents, instant, query, readOptions, readPanel, selection, type Filters } from "../../src/features/reports/model/panel";

const max = "9223372036854775807";
const session = { tenantId: "101", sujeto: "demo", institucion: "Pruebas", rol: "autoridad", departamentoId: null,
  permisos: ["sesion.consultar", "reportes.consultar"] };
const periodo = { periodoId: max, ejercicioId: 2, anio: 2026, desde: "2026-01-01", hasta: "2026-12-31", moneda: "DOP" };
const dept = { departamentoId: 11, nombre: "Oficina" };
const raw = { periodos: [periodo], departamentos: [dept] };
const options = readOptions(parseExact(JSON.stringify(raw).replace('"' + max + '"', max)), null);
const filters: Filters = { periodoId: max, departamentoId: null, trimestre: 3, corte: "2026-06-30T23:59:59.123456-04:00" };
const chosen = selection(options, null, filters);
const total = { estado: "con_datos", planificado: "0.00", ejecutado: "1.50", desviacion: "1.50",
  lineasPendientesInicio: 0, importePendienteInicio: "0.00", pendientePago: "0.00", porcentajeEjecucion: null, variacion: null, cumplimiento: null, tiempoMedioDias: null };
const row = { periodo, corte: "2026-07-01T03:59:59.123456Z", versionId: max,
  departamentoId: null, trimestre: 3, total, trimestres: [{ trimestre: 3, total }], departamentos: [{ ...dept, total }] };
const signal = new AbortController().signal;
const client = createClient("https://example.invalid/api/v1", "demo", signal, vi.fn());
afterEach(() => vi.unstubAllGlobals());

test("la ruta y el servicio respetan el ámbito de cada perfil y la delegación actual", () => {
  for (const [rol, departamentoId, allow] of [
    ["autoridad", null, true], ["auditor", null, true], ["consultor", "11", true], ["consultor", null, false],
    ["autoridad", "11", false], ["auditor", "11", false], ["compras", null, false],
  ] as const) {
    const nav = navigation(session.permisos, "#panel", false, departamentoId, rol);
    expect(!!nav.current).toBe(allow);
    if (allow) expect(reporting(client, { ...session, rol, departamentoId })).toBeDefined();
    else expect(() => reporting(client, { ...session, rol, departamentoId })).toThrow();
  }
  expect(navigation([], "#panel", false, null, "auditor").current).toBeUndefined();
  expect(navigation(session.permisos, "#panel", true, null, "autoridad").current).toBeUndefined();
  expect(() => reporting(client, { ...session, permisos: [] })).toThrow();
});

test("la consulta conserva el periodo int64 y no acepta opciones de otro departamento", () => {
  expect(options.periodos[0].periodoId).toBe(max);
  expect(() => readOptions(raw, "12")).toThrow();
  expect(() => readOptions({ ...raw, periodos: [periodo, periodo] }, null)).toThrow();
  expect(() => readOptions({ ...raw, departamentos: [dept, dept] }, null)).toThrow();
  expect(() => selection(options, "11", filters)).toThrow();
  for (const patch of [{ periodoId: "3" }, { departamentoId: "22" }, { trimestre: 0 }, { trimestre: 5 }])
    expect(() => selection(options, null, { ...filters, ...patch })).toThrow();
  const scoped = { ...filters, departamentoId: "11" };
  expect(selection(options, "11", scoped).quarters).toEqual([3]);
  expect(Object.fromEntries(query(scoped, "DOP"))).toEqual({ periodoId: max, moneda: "DOP",
    departamentoId: "11", trimestre: "3", corte: filters.corte });
});

test("el corte incluye zona y conserva seis decimales al pasar de Santo Domingo a UTC", () => {
  expect(instant(filters.corte)).toBe(instant(row.corte));
  for (const stamp of ["2026-02-29T00:00:00Z", "2026-04-01T00:00:00", "2026-06-30T24:00:00Z",
    "2026-06-30T23:59:59.1234567Z", "2026-06-30T23:59:59+14:01"])
    expect(instant(stamp)).toBeUndefined();
  expect(query({ ...filters, corte: "2026-07-01T03:59:59+00:00" }, "DOP").toString()).toContain("%2B00%3A00");
  expect(() => readPanel({ ...row, corte: row.corte.replace("456", "457") }, chosen, filters)).toThrow();
});

test("el cero del trimestre sin plan conserva el pago. Un indicador sin denominador es nulo", () => {
  const result = readPanel(row, chosen, filters);
  expect(result.version).toBe(max);
  expect(result.total).toEqual(total);
  for (const patch of [{ porcentajeEjecucion: "0.00" }, { variacion: "0.00" }, { pendientePago: null },
    { cumplimiento: "100.01" }, { estado: "sin_datos" }, { ejecutado: "1.5" }, { desviacion: "2.00" }])
    expect(() => readPanel({ ...row, total: { ...total, ...patch } }, chosen, filters)).toThrow();
  const empty = { ...total, estado: "sin_datos", planificado: null, ejecutado: null, lineasPendientesInicio: null, importePendienteInicio: null, pendientePago: null, desviacion: null };
  const data = { ...row, versionId: null, total: empty, trimestres: [{ trimestre: 3, total: empty }],
    departamentos: [{ ...dept, total: empty }] };
  expect(readPanel(data, chosen, filters).total).toEqual(empty);
});

test("no se mezclan alcances, divisas ni montos que difieren en un centavo", () => {
  expect(cents("9999999999999999.99") - cents("9999999999999999.98")).toBe(1n);
  const altered = { ...total, pendientePago: "0.01" };
  for (const patch of [{ periodo: { ...periodo, moneda: "USD" } }, { departamentoId: 11 }, { versionId: null },
    { trimestres: [{ trimestre: 2, total }] }, { departamentos: [{ ...dept, departamentoId: 12, total }] },
    { departamentos: [{ ...dept, total: altered }] }, { trimestres: [{ trimestre: 3, total: altered }] }])
    expect(() => readPanel({ ...row, ...patch }, chosen, filters)).toThrow();
});

test("la sesión se compara antes y después de consultar y la URL solo usa los filtros admitidos", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(session)).mockResolvedValueOnce(Response.json(raw))
    .mockResolvedValueOnce(Response.json(row)).mockResolvedValueOnce(Response.json({ ...session, tenantId: 202 }))
    .mockResolvedValueOnce(Response.json({ ...session, permisos: ["sesion.consultar"] }));
  vi.stubGlobal("fetch", fetch);
  const service = reporting(client, session);
  expect(await service.verify(signal)).toBe(true);
  expect((await service.panel(await service.options(signal), filters, signal)).total).toEqual(total);
  const url = fetch.mock.calls[2][0] as URL;
  expect(url.pathname).toBe("/api/v1/reportes/panel");
  expect(Object.fromEntries(url.searchParams)).toEqual({ periodoId: max, moneda: "DOP", trimestre: "3", corte: filters.corte });
  expect(await service.verify(signal)).toBe(false);
  expect(await service.verify(signal)).toBe(false);
});

test("el conteo de líneas es entero, no negativo y concilia con ambos desgloses", () => {
  for (const n of [-1, "-1", "2.1", "02", "", " 2", "2e3", 0.1, null, undefined, 2147483648, "2147483648"]) {
    const invalid = { ...total, lineasPendientesInicio: n };
    expect(() => readPanel({ ...row, total: invalid, trimestres: [{ trimestre: 3, total: invalid }],
      departamentos: [{ ...dept, total: invalid }] }, chosen, filters)).toThrow();
  }
  for (const n of ["0", "2", "2147483647"]) {
    const quoted = { ...total, lineasPendientesInicio: n };
    const actual = readPanel({ ...row, total: quoted, trimestres: [{ trimestre: 3, total: quoted }],
      departamentos: [{ ...dept, total: quoted }] }, chosen, filters);
    expect(actual.total.lineasPendientesInicio).toBe(Number(n));
  }
  const altered = { ...total, lineasPendientesInicio: 1 };
  expect(() => readPanel({ ...row, trimestres: [{ trimestre: 3, total: altered }] }, chosen, filters)).toThrow();
  expect(() => readPanel({ ...row, departamentos: [{ ...dept, total: altered }] }, chosen, filters)).toThrow();
});

test("el importe pendiente de iniciar concilia por alcance y admite líneas sin precio positivo", () => {
  const planned = { ...total, planificado: "12.50", desviacion: "-11.00", porcentajeEjecucion: "12.00",
    variacion: "-88.00", importePendienteInicio: "12.50", lineasPendientesInicio: 1 };
  const response = (data: object) => ({ ...row, total: data, trimestres: [{ trimestre: 3, total: data }],
    departamentos: [{ ...dept, total: data }] });
  expect(readPanel(response(planned), chosen, filters).total.importePendienteInicio).toBe("12.50");
  for (const amount of [null, undefined, "12.51", "-1.00", "12.5", "12,50", 12.50]) {
    expect(() => readPanel(response({ ...planned, importePendienteInicio: amount }), chosen, filters)).toThrow();
  }
  expect(() => readPanel(response({ ...planned, lineasPendientesInicio: 0 }), chosen, filters)).toThrow();
  const altered = { ...planned, importePendienteInicio: "0.00" };
  expect(readPanel(response(altered), chosen, filters).total.importePendienteInicio).toBe("0.00");
  expect(() => readPanel({ ...response(planned), trimestres: [{ trimestre: 3, total: altered }] }, chosen, filters)).toThrow();
  expect(() => readPanel({ ...response(planned), departamentos: [{ ...dept, total: altered }] }, chosen, filters)).toThrow();
});

test("restaura un corte sin terminar solo si se conservan el periodo, la moneda y el ámbito", () => {
  const edited = { ...filters, departamentoId: "11", corte: "2026-12-31T" };
  const fields = filterFields(edited, options);
  expect(savedFilters(fields, options, "11")).toEqual(edited);
  expect(savedFilters(fields, options, null)).toEqual(edited);
  expect(savedFilters(fields, options, "12")).toBeUndefined();
  expect(savedFilters({ ...fields, departamentoId: "" }, options, "11")).toBeUndefined();
  const invalid: Record<string, string>[] = [
    { moneda: "USD" }, { departamentoId: "12" }, { periodoId: "1" }, { trimestre: "5" },
  ];
  for (const change of invalid) {
    expect(savedFilters({ ...fields, ...change }, options, null)).toBeUndefined();
  }
  expect(savedFilters(filterFields(filters, options), options, null)).toEqual(filters);
});
