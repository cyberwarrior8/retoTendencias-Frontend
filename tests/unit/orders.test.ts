import { afterEach, expect, test, vi } from "vitest";
import { navigation } from "../../src/app/routes/protected";
import { createClient } from "../../src/shared/api/client";
import { parseExact } from "../../src/shared/api/contract/numbers";
import { forgetSelection, savedSelection, saveSelection } from "../../src/shared/auth/reportSelection";
import { orders, template } from "../../src/features/reports/api/orders";
import { readReport } from "../../src/features/reports/model/orders";
import { readOptions, selection } from "../../src/features/reports/model/panel";

const max = "9223372036854775807";
const session = { tenantId: "101", sujeto: "demo", institucion: "Pruebas", rol: "autoridad", departamentoId: null,
  permisos: ["sesion.consultar", "reportes.consultar"] };
const periodo = { periodoId: max, ejercicioId: 2, anio: 2026, desde: "2026-01-01", hasta: "2026-12-31", moneda: "DOP" };
const options = readOptions({ periodos: [periodo], departamentos: [{ departamentoId: 11, nombre: "Oficina" }] }, null);
const filters = { periodoId: max, departamentoId: "11", trimestre: 2, corte: "2026-06-30T23:59:59.123456-04:00",
  proyectoId: "7", proveedor: '="Norte & Este + Sur"', partidaId: max };
const selected = selection(options, null, filters);
const project = { proyectoId: 7, codigo: "P", nombre: "Papel" };
const opciones = { proyectos: [project], partidas: [{ partidaId: max, codigo: "PT", nombre: "Impresión" }],
  proveedores: [filters.proveedor] };
const importe = "9999999999999999.99";
const row = { fecha: "2026-06-30", trimestre: 2, departamentoId: 11, departamento: "Oficina", registroId: max,
  tipo: "orden", numero: "OC-1", importe, origenId: null, partidaId: max, partida: "PT", proyectos: [project],
  proveedor: filters.proveedor, codigoAuxiliar: "101", rubro: "A", expedienteId: 5, solicitudId: 6, versionId: 7, grupoId: 8 };
const totales = { orden: importe, contrato: "0.00", recepcion: "0.00", factura: "0.00", pago: "0.00" };
const response = { ...filters, periodo, versionId: max, corte: "2026-07-01T03:59:59.123456+00:00", pagina: 1, limite: 5,
  totalFilas: 1, filas: [row], totales, opciones };
const read = (value: unknown) => readReport(value, selected, filters, 1);
const signal = new AbortController().signal;
const api = createClient("https://example.invalid/api/v1", "demo", signal, vi.fn());
afterEach(() => vi.unstubAllGlobals());

test("int64, monto y corte se conservan. Se rechazan filtros, etapas, totales o fechas que no concuerdan", () => {
  const result = read(parseExact(JSON.stringify(response).replaceAll('"' + max + '"', max)));
  expect(result.rows[0]).toMatchObject({ id: max, amount: importe, version: "7" });
  expect(result.criteria.corte).toBe(response.corte);
  for (const change of [{ partidaId: 7 }, { proyectoId: 8 }, { trimestre: 3 }, { departamentoId: 12 },
    { proveedor: null }, { pagina: 2 }, { limite: 25 }, { corte: response.corte.replace("456", "457") },
    { periodo: { ...periodo, moneda: "USD" } }, { totalFilas: 2 }, { totales: { ...totales, orden: "9999999999999999.98" } }])
    expect(() => read({ ...response, ...change })).toThrow();
  for (const change of [{ fecha: "2026-07-01" }, { proyectos: [] }, { departamento: "Otro" }, { partidaId: 7 },
    { proveedor: "Otro" }, { importe: "1e4" }, { tipo: "pago" }])
    expect(() => read({ ...response, filas: [{ ...row, ...change }] })).toThrow();
});

test("solo una consulta sin filas admite al proveedor ausente de las opciones del corte", () => {
  const criteria = { ...filters, corte: "2000-01-01T00:00:00Z", proyectoId: null, partidaId: null };
  const empty = { ...response, ...criteria, filas: [], totalFilas: 0,
    opciones: { proveedores: [], proyectos: [], partidas: [] }, totales: { ...totales, orden: "0.00" } };
  const result = readReport(empty, selected, criteria, 1);
  expect(result.criteria.proveedor).toBe(filters.proveedor);
  expect(result.choices.suppliers).toEqual([]);
  expect(() => readReport({ ...empty, proveedor: null }, selected, criteria, 1)).toThrow();
  expect(() => readReport({ ...empty, totales }, selected, criteria, 1)).toThrow();
  expect(() => read({ ...response, opciones: { ...opciones, proveedores: [] } })).toThrow();
});

test("página y descarga comparten moneda, filtros y corte. Solo se pagina la consulta", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ ...response, pagina: 2, totalFilas: 6 }));
  vi.stubGlobal("fetch", fetch);
  const service = orders(api, session);
  const snapshot = await service.list(options, filters, 2, signal);
  const list = new URLSearchParams(fetch.mock.calls[0][0].search);
  expect(Object.fromEntries(list)).toEqual({ ...filters, trimestre: "2", moneda: "DOP", pagina: "2", limite: "5" });
  for (const [format, mime, magic] of [["csv", "text/csv; charset=utf-8", '\ufeff"Período"'],
    ["digecog", "text/csv", '\ufeff"Plantilla"'], ["pdf", "application/pdf", "%PDF-1"],
    ["xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "PK\u0003\u0004xx"]] as const) {
    fetch.mockResolvedValueOnce(new Response(magic, { headers: { "Content-Type": mime } }));
    expect(await service.download(snapshot, format, signal)).toBeInstanceOf(Blob);
    const url = fetch.mock.lastCall![0] as URL;
    expect(url.pathname).toBe("/api/v1/reportes/compras/exportar");
    expect(Object.fromEntries(url.searchParams)).toEqual({ ...filters, trimestre: "2", corte: response.corte, moneda: "DOP",
      formato: format, ...(format === "digecog" ? { versionPlantilla: template } : {}) });
  }
  for (const type of ["application/pdf", "text/html"]) {
    fetch.mockResolvedValueOnce(new Response("<html>", { headers: { "Content-Type": type } }));
    await expect(service.download(snapshot, "pdf", signal)).rejects.toThrow();
  }
});

test("el cierre de sesión y la consulta pueden continuar si el navegador bloquea el almacenamiento", () => {
  const blocked = () => { throw new DOMException("Acceso bloqueado", "SecurityError"); };
  const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  function verify() {
    expect(() => forgetSelection()).not.toThrow();
    expect(savedSelection(session)).toBeUndefined();
    expect(saveSelection(session, filters)).toBe(false);
  }
  try {
    Object.defineProperty(globalThis, "sessionStorage", { configurable: true, get: blocked });
    verify();
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true, value: { removeItem: blocked, getItem: blocked, setItem: blocked },
    });
    verify();
  } finally {
    if (original) Object.defineProperty(globalThis, "sessionStorage", original);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  }
});

test("la selección no se reutiliza al cambiar usuario, institución, permisos o departamento", () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("sessionStorage", { getItem: storage.get.bind(storage), removeItem: storage.delete.bind(storage),
    setItem: storage.set.bind(storage) });
  const bookmark = { criteria: filters, currency: "DOP", page: 2 };
  for (const change of [{ sujeto: "otro" }, { tenantId: "202" }, { permisos: [] }, { rol: "auditor" }, { departamentoId: "12" }]) {
    saveSelection(session, bookmark);
    expect(savedSelection(session)).toEqual(bookmark);
    expect(savedSelection({ ...session, ...change })).toBeUndefined();
    expect(storage.size).toBe(0);
  }
  expect(navigation(session.permisos, "#reportes", false, null, "consultor").current).toBeUndefined();
  expect(navigation(session.permisos, "#reportes", false, "11", "consultor").current).toBeDefined();
  expect(navigation([], "#reportes", false, null, "auditor").current).toBeUndefined();
  expect(navigation(session.permisos, "#reportes", true, null, "autoridad").current).toBeUndefined();
  const consultant = orders(api, { ...session, rol: "consultor", departamentoId: "12" });
  expect(() => consultant.list(options, filters, 1, signal)).toThrow();
  expect(() => consultant.download(read(response), "pdf", signal)).toThrow();
});
