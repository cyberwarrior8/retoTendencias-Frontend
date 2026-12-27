import { expect, it, vi } from "vitest";
import { ApiError } from "../../src/shared/api/client";
import { readHeader } from "../../src/features/requisitions/api/headers";
import { compareSaved, fileError, imports, readReport, refused, validReference, type Upload } from "../../src/features/requisitions/api/imports";

const session = {
  sujeto: "planner", tenantId: "101", institucion: "A", rol: "planificador", departamentoId: "11",
  permisos: ["sesion.consultar", "requerimientos.consultar", "requerimientos.editar"],
};
const header = readHeader({
  ejercicioId: "9007199254740993", periodoId: 2, anio: 2026, proyectoId: 1, fuenteId: 2, areaId: 3, responsableId: 4,
  montoAnual: "20.03", numeroLineas: 1, moneda: "DOP", requerimientoId: "R-1", revision: "9007199254740993",
  estado: "borrador", estadoPeriodo: "abierto", departamentoId: "11",
}, session);
const file = new File(["PACC-REQ-V1"], "muestra.CSV");
const request: Upload = { header, file, format: "csv", reference: crypto.randomUUID() };
const row = {
  fila: 2, lineaId: null, estado: "VALIDADA", codigoInsumo: "PAPEL", revisionInsumo: "9007199254740993",
  codigoAuxiliar: "211101", codigoUnidad: "RES", codigoUnspsc: "14111507", nombreInsumo: "Resma",
  importeAnual: "99999999999999.99",
};
const data = {
  referenciaOperacion: request.reference, formato: "csv", versionPlantilla: "PACC-REQ-V1", estrategia: "REEMPLAZO_TOTAL",
  estado: "VALIDADO", requerimientoId: header.requerimientoId, ejercicioId: header.ejercicioId, anio: header.anio,
  periodoId: 2, revisionEsperada: header.revision, revision: null, moneda: "DOP", lineasAnteriores: 1,
  validadas: 1, confirmadas: 0, montoAnual: row.importeAnual, huellaValidacion: "A".repeat(64), filas: [row],
};
const confirmed = { ...row, lineaId: crypto.randomUUID(), estado: "CONFIRMADA" };
const saved = { ...data, estado: "CONFIRMADO", confirmadas: 1, revision: "9007199254740994", filas: [confirmed] };
const preview = readReport(data, request);

it("filtra archivos vacíos, tamaño, extensión y referencias antes de llamar a la API", () => {
  expect(fileError(file, "csv")).toBeUndefined();
  expect(fileError(file, "xlsx")).toContain("formato");
  expect(fileError(new File([], "a.xlsx"), "xlsx")).toContain("vacío");
  expect(fileError(new File([new Uint8Array(5_000_001)], "a.csv"), "csv")).toContain("límite");
  expect(validReference("00000000-0000-0000-0000-000000000000")).toBe(false);
  expect(validReference("../otra")).toBe(false);
  const api = vi.fn();
  const blocked = imports(api, { ...session, rol: "consultor" }, new AbortController().signal);
  expect(() => blocked.post(request)).toThrow();
  expect(() => blocked.lookup(request)).toThrow();
  const allowed = imports(api, session, new AbortController().signal);
  expect(() => allowed.post({ ...request, header: { ...header, departamentoId: "22" } })).toThrow();
  expect(api).not.toHaveBeenCalled();
});

it("vincula la propuesta al ejercicio, periodo, revisión, formato y cantidad de líneas anteriores", () => {
  expect(preview.rows[0].revisionInsumo).toBe(row.revisionInsumo);
  expect(preview.annual).toBe("99999999999999.99");
  for (const patch of [{ ejercicioId: 3 }, { periodoId: 3 }, { anio: 2025 }, { revisionEsperada: 8 },
    { moneda: "USD" }, { requerimientoId: "R-2" }, { formato: "xlsx" }, { estrategia: "PARCIAL" },
    { referenciaOperacion: "otra" }, { versionPlantilla: "PACC-CAT-V1" }, { lineasAnteriores: 2 },
    { confirmadas: 1 }, { montoAnual: "99999999999999.98" }, { filas: [{ ...row, lineaId: "1" }] }])
    expect(() => readReport({ ...data, ...patch }, request)).toThrow();
});

it("no acepta confirmaciones parciales ni filas que cambian después de prevalidar", () => {
  for (const patch of [{ revision: header.revision }, { estado: "PARCIAL" }, { confirmadas: 0 },
    { huellaValidacion: "B".repeat(64) }, { filas: [{ ...confirmed, codigoUnidad: "UND" }] },
    { filas: [{ ...confirmed, fila: 3 }] }, { filas: [{ ...confirmed, lineaId: null }] }])
    expect(() => readReport({ ...saved, ...patch }, request, preview)).toThrow();
  const both = { ...saved, montoAnual: "199999999999999.98", confirmadas: 2, validadas: 2,
    filas: [confirmed, { ...confirmed, fila: 4 }] };
  expect(() => readReport(both, request)).toThrow();
  expect(readReport({ ...both, filas: [confirmed, { ...confirmed, fila: 4, lineaId: crypto.randomUUID() }] }, request)
    .rows.map(item => item.fila)).toEqual([2, 4]);
});

it("distingue el resultado histórico de otra edición y contrasta el detalle de la revisión confirmada", () => {
  const report = readReport(saved, request, preview);
  const latest = { header: { ...header, revision: saved.revision, montoAnual: report.annual },
    lines: [{ ...confirmed, rubro: "Oficina", descripcionTecnica: null, precioUnitario: row.importeAnual,
      cantidadT1: "1", cantidadT2: "0", cantidadT3: "0", cantidadT4: "0",
      importeT1: row.importeAnual, importeT2: "0.00", importeT3: "0.00", importeT4: "0.00" }] };
  expect(compareSaved(report, latest)).toBe("same");
  expect(() => compareSaved(report, { ...latest, lines: [] })).toThrow();
  expect(() => compareSaved(report, { ...latest, lines: [{ ...latest.lines[0], lineaId: crypto.randomUUID() }] })).toThrow();
  const current = { ...header, revision: "9007199254740995" };
  expect(compareSaved(report, { ...latest, header: current })).toBe("newer");
  expect(readReport(saved, { header: current, reference: request.reference })).toEqual(report);
  expect(() => readReport(data, { header: current, reference: request.reference })).toThrow();
});

it("envía los mismos bytes, referencia y revisión, agrega la huella solo al confirmar y consulta sin escribir", () => {
  const api = vi.fn();
  const service = imports(api, session, new AbortController().signal);
  service.post(request);
  service.post(request, preview);
  service.lookup(request, preview);
  const [first, final, lookup] = api.mock.calls;
  expect(first[0]).toContain("/importaciones/prevalidar?");
  expect(first[0]).not.toContain("huellaValidacion");
  for (const [url, , options] of [first, final]) {
    expect(url).toContain("referenciaOperacion=" + request.reference);
    expect(url).toContain("revisionEsperada=" + header.revision);
    expect(options.body).toBe(file);
  }
  expect(final[0]).toContain("confirmarReemplazo=true");
  expect(final[0]).toContain("huellaValidacion=" + preview.fingerprint);
  expect(lookup[0]).toBe("requerimientos/R-1/importaciones/" + request.reference);
  expect(lookup[2].body).toBeUndefined();
});

it("separa errores de fila, rechazo total y respuesta ambigua", () => {
  const result = refused(new ApiError(422, { estado: "RECHAZADO", nivel: "fila", confirmadas: 0,
    filasValidadas: [2], errores: [{ fila: 5, campo: "cantidad_t2", codigo: "CELDA_ERROR", valor: "#REF!" }] }));
  expect(result?.valid).toEqual([2]);
  expect(result?.errors?.[0].valor).toBe("#REF!");
  expect(refused(new ApiError(409, { code: "REVISION_OBSOLETA" }))?.refresh).toBe(true);
  expect(refused(new ApiError(409, { code: "PREVALIDACION_OBSOLETA" }))?.message).toContain("catálogo");
  expect(refused(new ApiError(503, { code: "AUDITORIA_NO_DISPONIBLE" }))?.message).toContain("revirtió");
  expect(refused(new ApiError(503, null))).toBeUndefined();
});
