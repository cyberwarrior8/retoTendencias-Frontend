import { displayAmount, summarize, totalQuantity, exclusionReason } from "../../src/features/plans/model/totals";
import { expect, test } from "vitest";
import { navigation } from "../../src/app/routes/protected";
import { parseExact } from "../../src/shared/api/contract/numbers";
import { readPreview, readReceipt, readSnapshot } from "../../src/features/plans/api/consolidation";

const scope = { ejercicioId: "1", periodoId: "2", tenantId: "101", moneda: "DOP" };
const ref = "11111111-1111-4111-8111-111111111111";
const now = "2026-04-01T10:00:00Z";
const source = {
  requerimientoId: "req-1", lineaId: ref, trimestre: 1, revision: 5,
  codigoInsumo: "PAPEL", revisionInsumo: 1, proyectoId: 101, fuenteId: null,
  cantidad: "1.000", precioUnitario: "90071992547409.93", importe: "90071992547409.93",
};
const group = {
  grupoId: 1, trimestre: 1, departamentoId: 11, codigoUnspsc: "14111507", codigoAuxiliar: "211101",
  codigoUnidad: "RES", rubro: "Oficina", moneda: "DOP", importe: source.importe, origenes: [source],
};
const version = {
  ...scope, versionId: "9223372036854775807", referenciaOperacion: ref, corte: now, creada: now,
  criterios: "DEC-09/v1", recuperadaDe: null, total: source.importe,
  grupos: [group], duplicados: [{ ...source, repeticiones: 1 }], exclusiones: [],
};
const batch = { referenciaOperacion: ref, ejercicioId: "1", revisionEsperada: "1" };
const confirmed = { ...batch, periodoId: 2, iniciada: now, estado: "consolidado", codigoError: null, version };

test("reconcilia los centavos y los enteros largos sin sumar las repeticiones", () => {
  const raw = JSON.stringify(confirmed).replace('"9223372036854775807"', "9223372036854775807");
  const plan = readReceipt(parseExact(raw), scope, batch).version;
  expect(plan?.versionId).toBe(version.versionId);
  expect(plan?.total).toBe("90071992547409.93");
  expect(plan?.duplicados[0].repeticiones).toBe("1");
});

test("rechaza referencias ajenas, moneda distinta, diferencias de un centavo y aportes repetidos", () => {
  for (const patch of [{ tenantId: 202 }, { periodoId: 3 }, { ejercicioId: 4 }, { moneda: "USD" },
    { total: "90071992547409.94" }, { grupos: [{ ...group, importe: "90071992547409.94" }] },
    { grupos: [{ ...group, origenes: [source, source] }] },
    { duplicados: [{ ...source, requerimientoId: "otro", repeticiones: 1 }] },
    { exclusiones: [{ requerimiento: "req-1", revision: 4, estado: "aprobado_area", lineas: 1 }] }])
    expect(() => readSnapshot({ ...version, ...patch }, scope)).toThrow();
});

test("una versión confirmada requiere su recibo exacto", () => {
  for (const patch of [{ periodoId: 12 }, { referenciaOperacion: "otra" }, { revisionEsperada: 10 },
    { version: null }, { estado: "sin_confirmar" }, { estado: "en_proceso" },
    { estado: "fallido", codigoError: "REVISION_OBSOLETA" }])
    expect(() => readReceipt({ ...confirmed, ...patch }, scope, batch)).toThrow();
  for (const estado of ["sin_confirmar", "en_proceso"])
    expect(readReceipt({ ...confirmed, estado, version: null }, scope, batch).version).toBeNull();
});

test("la elegibilidad exige aprobación presupuestaria", () => {
  const row = { requerimientoId: "req-1", departamentoId: 11, revision: 4,
    estado: "aprobado_area", numeroLineas: 2, elegible: false, montoAnual: null };
  const input = { ...scope, estadoPeriodo: "cerrado", revisionPeriodo: 1, requerimientos: [row] };
  expect(readPreview(input, scope).requerimientos[0].elegible).toBe(false);
  for (const estadoPeriodo of ["abierto", "suspendido", "cerrado", "programado"])
    expect(readPreview({ ...input, estadoPeriodo }, scope).estadoPeriodo).toBe(estadoPeriodo);
  for (const estadoPeriodo of ["cancelado", "__proto__", null])
    expect(() => readPreview({ ...input, estadoPeriodo }, scope)).toThrow();
  expect(() => readPreview({ ...input, requerimientos: [{ ...row, elegible: true, montoAnual: "5.00" }] }, scope))
    .toThrow();
});

test("el menú de consolidación exige administración institucional y permisos de trabajo", () => {
  const grants = ["planes.consultar", "planes.consolidar", "periodos.consultar"];
  const visible = (role: string, department: string | null, allow = grants) =>
    navigation(allow, "#consolidacion", false, department, role).current?.id;
  expect(visible("administrador", null)).toBe("consolidacion");
  expect(visible("administrador", "11")).toBeUndefined();
  expect(visible("auditor", null)).toBeUndefined();
  for (const one of grants) expect(visible("administrador", null, grants.filter(p => p !== one))).toBeUndefined();
});

test("la vista previa suma 125 000 por moneda sin contar el borrador ni repetir solicitudes", () => {
  const common = { departamentoId: 11, revision: 4, estado: "aprobado_presupuesto", elegible: true };
  const rows = [
    { ...common, requerimientoId: "R1", numeroLineas: 2, montoAnual: "80000.00" },
    { ...common, departamentoId: 12, requerimientoId: "R2", numeroLineas: 3, montoAnual: "45000.00" },
    { ...common, elegible: false, estado: "borrador", requerimientoId: "R3", numeroLineas: 4, montoAnual: null },
  ];
  const input = { ...scope, estadoPeriodo: "abierto", revisionPeriodo: 1, requerimientos: rows };
  const { requerimientos } = readPreview(input, scope);
  const totals = summarize(requerimientos);
  expect(totals).toEqual({ amount: 12500000n, approved: 2, excluded: 1, lines: 5 });
  expect(displayAmount(totals.amount, scope.moneda)).toBe("125,000.00 DOP");
  expect(displayAmount(9007199254740993n, "USD")).toBe("90,071,992,547,409.93 USD");
  expect(summarize(requerimientos.filter(row => row.departamentoId === "11")).amount).toBe(8000000n);
  expect(() => readPreview({ ...input, moneda: "USD" }, scope)).toThrow();
  expect(() => readPreview({ ...input, requerimientos: [...rows, rows[0]] }, scope)).toThrow();
});

test("mantiene la precisión de cantidades y del identificador del departamento excluido", () => {
  const raw = JSON.stringify({ ...version, exclusiones: [
    { requerimiento: "otro", estado: "borrador", revision: 2, lineas: 1, departamentoId: version.versionId },
  ] }).replaceAll('"9223372036854775807"', "9223372036854775807");
  expect(readSnapshot(parseExact(raw), scope).exclusiones[0].departamentoId).toBe(version.versionId);
  expect(totalQuantity([{ cantidad: "90071992547409.1234" }, { cantidad: "0.0007" }])).toBe("90071992547409.1241");
  expect(totalQuantity([{ cantidad: "1.1" }, { cantidad: "1.9000" }])).toBe("3");
  expect(() => readSnapshot({ ...version, grupos: [{ ...group, origenes: [
    { ...source, cantidad: "1.00001" },
  ] }] }, scope)).toThrow();
});

test("el motivo de exclusión distingue el reenvío pendiente de las aprobaciones", () => {
  expect(exclusionReason("observado")).toContain("cambios");
  expect(exclusionReason("corregido")).toBe("Falta reenviar la solicitud corregida a revisión.");
  expect(exclusionReason("en_revision")).toBe("Falta la aprobación del área y de Presupuesto.");
  expect(exclusionReason("aprobado_area")).toBe("Falta la aprobación de Presupuesto.");
  expect(exclusionReason("rechazado")).toContain("rechazada");
});
