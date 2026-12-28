import { afterEach, expect, it, vi } from "vitest";
import { navigation } from "../../src/app/routes/protected";
import { calendar, readPeriod, readYear, validDate, type Period } from "../../src/features/periods/api/periods";
import { availability, difference, interval, problem, validate } from "../../src/features/periods/model/periods";
import { ApiError, createClient } from "../../src/shared/api/client";

const admin = {
  sujeto: "admin", institucion: "A", tenantId: "101", departamentoId: null,
  rol: "administrador", permisos: ["sesion.consultar", "periodos.administrar"],
};
const planner = { ...admin, rol: "planificador", departamentoId: "11", permisos: ["sesion.consultar", "periodos.consultar"] };
const year = { ejercicioId: "1001", anio: 2026, moneda: "DOP" };
const dates = { desde: "2026-01-01", hasta: "2026-12-31" };
const open: Period = {
  ...year, ...dates, periodoId: "9007199254740993", tenantId: "101", revision: "2", estado: "abierto",
  enPlazo: true, admiteCaptura: true, zonaHoraria: "America/Santo_Domingo", acciones: ["suspender"],
};
const closed: Period = { ...open, revision: "3", estado: "cerrado", acciones: [], admiteCaptura: false };
function service() {
  const api = createClient("https://example.invalid/api/v1", "demo", new AbortController().signal, vi.fn());
  return calendar(api, admin, new AbortController().signal);
}
afterEach(() => vi.unstubAllGlobals());

it("permite la consulta departamental y exige alcance institucional al administrar", () => {
  expect(navigation(planner.permisos, "#periodos", false, "11").current?.id).toBe("periodos");
  expect(navigation(admin.permisos, "#periodos").current?.id).toBe("periodos");
  expect(navigation(admin.permisos, "#periodos", false, "11").current).toBeUndefined();
  expect(navigation(admin.permisos, "#periodos", true).current).toBeUndefined();
  expect(readPeriod(open, planner).acciones).toEqual([]);
  expect(readPeriod(open, { ...admin, departamentoId: "11" }).acciones).toEqual([]);
  expect(() => readPeriod({ ...open, acciones: ["cerrar"] }, admin)).toThrow();
  expect(readPeriod(open, admin).acciones).toEqual(["suspender"]);
});

it("mantiene la fecha civil desde el ejercicio 0001 hasta el 9999, con años bisiestos", () => {
  expect(validDate("0001-01-01", 1)).toBe(true);
  expect(validDate("9999-12-31", 9999)).toBe(true);
  expect(validDate("2000-02-29", 2000)).toBe(true);
  expect(validDate("1900-02-29", 1900)).toBe(false);
  expect(validDate("2026-04-31", 2026)).toBe(false);
  expect(validDate("2026-01-01T04:00:00Z", 2026)).toBe(false);
  expect(interval(dates)).toBe("01/01/2026 – 31/12/2026");
  expect(validate(year, { ...dates, hasta: dates.desde })).toBeUndefined();
  expect(validate(year, { ...dates, desde: "2025-12-31" })).toBeUndefined();
  expect(validate(year, { ...dates, desde: "2024-12-31" })?.field).toBe("desde");
  expect(validDate("0000-12-31", 1)).toBe(false);
  expect(validDate("2027-01-01", 2026)).toBe(false);
  expect(validDate("2024-02-29", 2025)).toBe(true);
  expect(readPeriod({ ...open, desde: "2025-12-20" }, admin).anio).toBe(2026);
  expect(validate(year, { desde: dates.hasta, hasta: dates.desde })?.field).toBe("hasta");
});

it("respeta la fecha efectiva del servidor y los cierres anticipados", () => {
  const outside = readPeriod({ ...open, estado: "programado", acciones: [], enPlazo: false, admiteCaptura: false }, admin);
  expect(availability(outside)).toContain("fecha de inicio");
  expect(availability(open)).toContain("habilitada");
  expect(availability(closed)).toContain("cerrado");
  expect(difference(open, outside)).toContain("vigencia");
  expect(difference(open, closed)).toContain("Revisión 2 → 3");
  expect(difference(open, open)).toBe("");
});

it("descarta respuestas de otro ámbito y combinaciones de calendario incompatibles", () => {
  for (const patch of [{ tenantId: "202" }, { estado: "otro" }, { estado: "cerrado" }, { anio: 2025 },
    { zonaHoraria: "UTC" }, { enPlazo: false }, { acciones: ["reabrir"] }, { hasta: "2026-04-31" }])
    expect(() => readPeriod({ ...open, ...patch }, admin)).toThrow();
  expect(() => readYear({ ...year, anio: 10000 })).toThrow();
});

it("envía el ejercicio y las fechas civiles al crear y el motivo al suspender", async () => {
  const created = { ...open, revision: "1" };
  const paused = { ...open, estado: "suspendido", acciones: ["reanudar"], admiteCaptura: false };
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(created))
    .mockResolvedValueOnce(new Response(JSON.stringify(paused).replace('"9007199254740993"', "9007199254740993")))
    .mockResolvedValueOnce(Response.json(closed));
  vi.stubGlobal("fetch", fetch);
  const state = service();
  const saved = await state.create(year, dates);
  expect(() => state.change(saved, "suspender", " ")).toThrow();
  const opened = await state.change(saved, "suspender", " Revisión interna ");
  expect(opened.periodoId).toBe(open.periodoId);
  const latest = await state.current(opened);
  expect(latest.estado).toBe("cerrado");
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ ejercicioId: "1001", ...dates });
  expect(fetch.mock.calls[1][0].pathname).toBe("/api/v1/periodos/9007199254740993/estado");
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ accion: "suspender", revisionEsperada: "1", motivo: "Revisión interna" });
  expect(fetch.mock.calls[2][0].pathname).toBe("/api/v1/periodos/9007199254740993");
});

it("descarta una lista de otro ejercicio y una transición sin nueva revisión", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json([{ ...open, ejercicioId: "3001" }]))
    .mockResolvedValueOnce(Response.json({ ...closed, revision: open.revision })));
  await expect(service().periods(year)).rejects.toThrow();
  await expect(service().change(open, "suspender", "Revisión")).rejects.toThrow();
  expect(() => service().change(closed, "suspender", "Revisión")).toThrow();
  expect(problem(new ApiError(409, { code: "REVISION_OBSOLETA" })).reload).toBe(true);
  expect(problem(new ApiError(409, { code: "PERIODO_EXISTENTE" })).field).toBe("desde");
});

it("expone el intervalo en conflicto y no presenta detalles incompatibles", () => {
  const dates = "15/11/2026 – 10/12/2026";
  for (const code of ["PERIODO_EXISTENTE", "PERIODO_LIMITE_COMPARTIDO", "PERIODO_SOLAPADO"]) {
    const text = "El periodo " + dates + " coincide con las fechas.";
    const conflict = problem(new ApiError(409, { code, errors: { desde: [text] } }));
    expect(conflict).toEqual({ message: text + " Se conservó tu propuesta.", field: "desde", reload: true });
    const fallback = problem(new ApiError(409, { code, errors: { desde: [{ causa: "interna" }] } }));
    expect(fallback.message).not.toContain("object");
    expect(fallback.reload).toBe(true);
  }
});
