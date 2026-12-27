import { expect, it, vi } from "vitest";
import { ApiError } from "../../src/shared/api/client";
import { navigation } from "../../src/app/routes/protected";
import { parseExact } from "../../src/shared/api/contract/numbers";
import { readHeader } from "../../src/features/requisitions/api/headers";
import { canFollow, corrections, failure, nextAction, readCorrections, readUpdate, type Decision }
  from "../../src/features/requisitions/api/corrections";
import { readHistory } from "../../src/features/requisitions/api/reviews";

const actor = { tenantId: "101", departamentoId: "11", rol: "planificador", sujeto: "plan", institucion: "A",
  permisos: ["sesion.consultar", "requerimientos.consultar", "requerimientos.editar", "requerimientos.enviar"] };
const stamp = "2026-02-02T12:00:00Z";
const row = { estadoPeriodo: "abierto", departamentoId: 11, periodoId: "9007199254740993", anio: 2026, requerimientoId: "R-1",
  numeroLineas: 1, revisionActual: 4, estado: "observado", montoAnual: "20.03", moneda: "DOP", instante: stamp };
const [ticket] = readCorrections([row], actor);
const history = ["Crear", "GuardarLineas", "EnviarRevision", "Observar"].map((accion, i) => ({
  accion, autor: i === 3 ? "director" : "plan", motivo: i === 3 ? "Indicar cantidades" : null, instante: stamp,
  revision: i + 1, estadoAnterior: [null, "borrador", "borrador", "en_revision"][i],
  estado: ["borrador", "borrador", "en_revision", "observado"][i],
}));
const file = { ticket, events: readHistory(history), revision: "4", state: "observado", annual: "20.03", currency: "DOP", lines: [] };
const decision: Decision = { accion: "Corregir", revisionEsperada: "4", referenciaOperacion: crypto.randomUUID(), motivo: "Derivado" };

it("ESC-025 · consulta departamental, corrección y reenvío requieren permisos y estados distintos", () => {
  const reader = { ...actor, permisos: ["requerimientos.consultar"] };
  expect(canFollow(reader)).toBe(true);
  expect(navigation(reader.permisos, "#correcciones", false, "11", "planificador").current).toBeDefined();
  expect(navigation(reader.permisos, "#correcciones", false, "11", "consultor").current).toBeUndefined();
  expect(navigation(reader.permisos, "#correcciones", false, null, "planificador").current).toBeUndefined();
  expect(nextAction(reader, "observado")).toBeUndefined();
  expect(nextAction({ ...reader, permisos: [...reader.permisos, "requerimientos.enviar"] }, "corregido")).toBe("EnviarRevision");
  expect(nextAction(actor, "observado")).toBe("Corregir");
  expect(nextAction({ ...actor, permisos: actor.permisos.slice(0, 3) }, "corregido")).toBeUndefined();
  for (const state of ["rechazado", "aprobado_area", "borrador", "en_revision"])
    expect(nextAction(actor, state)).toBeUndefined();
  for (const change of [{ departamentoId: null }, { tenantId: "0" }, { rol: "director" }, { permisos: [] }])
    expect(canFollow({ ...actor, ...change })).toBe(false);
});

it("rechaza entradas ajenas, duplicadas o fuera de la bandeja y conserva enteros de 64 bits", () => {
  const input = parseExact(JSON.stringify([row]).replace('"9007199254740993"', "9007199254740993"));
  expect(readCorrections(input, actor)[0].periodoId).toBe("9007199254740993");
  for (const change of [{ estado: "borrador" }, { departamentoId: 12 }, { montoAnual: "8.888" }, { revisionActual: -1 }])
    expect(() => readCorrections([{ ...row, ...change }], actor)).toThrow();
  expect(() => readCorrections([row, row], actor)).toThrow();
  const header = { ...row, ejercicioId: 1, revision: 4, proyectoId: 1, fuenteId: 1, responsableId: 1, areaId: 2 };
  expect(() => readHeader(header, actor, "R-1")).toThrow();
  expect(readHeader(header, actor, "R-1", true).estado).toBe("observado");
  expect(() => readHeader({ ...header, estado: "rechazado" }, actor, "R-1", true)).toThrow();
});

it("conserva los comentarios asociados a su revisión y rechaza cronologías incompletas", () => {
  expect(file.events[3]).toMatchObject({ autor: "director", motivo: "Indicar cantidades", revision: "4" });
  expect(() => readHistory(history.slice(1))).toThrow();
  for (const change of [{ revision: 6 }, { motivo: null }, { autor: "" }, { estadoAnterior: "corregido" }, { instante: "?" }])
    expect(() => readHistory([...history.slice(0, 3), { ...history[3], ...change }])).toThrow();
});

it("no transmite una acción no autorizada aunque el usuario pueda leer el expediente", () => {
  const api = vi.fn();
  const service = corrections(api, actor, new AbortController().signal);
  for (const change of [{ state: "rechazado" }, { revision: "5" }, { ticket: { ...ticket, departamentoId: "12" } }])
    expect(() => service.execute({ ...file, ...change }, decision)).toThrow();
  expect(() => service.execute(file, { ...decision, accion: "EnviarRevision" })).toThrow();
  expect(api).not.toHaveBeenCalled();
});

it("contrasta UUID, revisión, monto, solicitud y estado de un recibo antes de mostrar éxito", () => {
  const receipt = { ...row, accion: "Corregir", referenciaOperacion: decision.referenciaOperacion,
    revisionActual: 5, estado: "corregido" };
  expect(readUpdate(receipt, file, decision).revisionActual).toBe("5");
  for (const change of [{ referenciaOperacion: "x" }, { revisionActual: 4 }, { montoAnual: "20.05" },
    { requerimientoId: "R-2" }, { moneda: "USD" }, { estado: "en_revision" }, { accion: "EnviarRevision" }])
    expect(() => readUpdate({ ...receipt, ...change }, file, decision)).toThrow();
});

it("distingue campo requerido, conflicto, importe restringido e interrupción sin confirmación", () => {
  expect(failure(new ApiError(422, { code: "MOTIVO_REQUERIDO" }))?.field).toBe(true);
  expect(failure(new ApiError(409, { code: "REVISION_OBSOLETA" }))?.stale).toBe(true);
  expect(failure(new ApiError(409, { code: "PRESUPUESTO_INSUFICIENTE", errors: { montoAnual: ["PROYECTO"] } }))?.message)
    .toBe("PROYECTO");
  expect(failure(new ApiError(503, { code: "AUDITORIA_NO_DISPONIBLE" }))?.message).toContain("revirtió");
  expect(failure(new ApiError(503, null))).toBeUndefined();
  expect(failure(new TypeError("Desconexión"))).toBeUndefined();
});
