import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Changes } from "../../src/features/requisitions/components/HeaderFields";
import { afterEach, expect, it, vi } from "vitest";
import { canWrite, confirmed, headers, readHeader, readOptions } from "../../src/features/requisitions/api/headers";
import { attempt, choices, comparedLabels, initial, merge, problem, select, validate, values } from "../../src/features/requisitions/model/headers";
import { ApiError, createClient } from "../../src/shared/api/client";

const actor = {
  sujeto: "test", tenantId: "101", institucion: "A", rol: "planificador", departamentoId: "11",
  permisos: ["sesion.consultar", "requerimientos.consultar", "requerimientos.editar"],
};
const scope = { ejercicioId: "1001", anio: 2026, moneda: "DOP", periodoId: "9007199254740993" };
const data = {
  periodos: [{ ...scope, desde: "2026-01-01", hasta: "2026-12-31" }],
  departamentos: [{ departamentoId: 11, codigo: "D", nombre: "Oficina" }],
  proyectos: [{ proyectoId: 1, ejercicioId: 1001, codigo: "P", nombre: "Equipos" }],
  fuentes: [{ fuenteId: 2, ejercicioId: 1001, codigo: "F", nombre: "Fondos" }],
  areas: [{ areaId: 3, departamentoId: 11, codigo: "A", nombre: "Archivo" }],
  responsables: [{ responsableId: 4, departamentoId: 11, nombre: "Responsable" }],
};
const refs = readOptions(data, actor);
const row = readHeader({
  ...scope, proyectoId: 1, fuenteId: 2, areaId: 3, responsableId: 4, numeroLineas: 3,
  montoAnual: "9999999999999999.99", requerimientoId: "A-001", revision: "9007199254740993",
  estado: "borrador", estadoPeriodo: "abierto", departamentoId: "11",
}, actor);
const info = values(row);

afterEach(() => vi.unstubAllGlobals());

it("exige rol, permisos y departamento para editar y rechaza referencias de otros ámbitos", () => {
  expect(canWrite(actor)).toBe(true);
  for (const patch of [{ tenantId: "0" }, { permisos: ["requerimientos.consultar"] },
    { rol: "consultor" }, { departamentoId: null }]) {
    expect(canWrite({ ...actor, ...patch })).toBe(false);
    expect(() => readOptions(data, { ...actor, ...patch })).toThrow();
  }
  for (const name of ["departamentos", "areas", "responsables"] as const)
    expect(() => readOptions({ ...data, [name]: [{ ...data[name][0], departamentoId: 12 }] }, actor)).toThrow();
  const advance = readOptions({ ...data, periodos: [{ ...data.periodos[0], desde: "2025-12-01" }] }, actor);
  expect(advance.periodos[0]).toMatchObject({ anio: 2026, parent: "1001" });
  expect(() => readOptions({ ...data, periodos: [{ ...data.periodos[0], desde: "2024-12-31" }] }, actor)).toThrow();
});

it("verifica la identidad, estado, ámbito y representación del importe sin perder centavos", () => {
  expect(row.montoAnual).toBe("9999999999999999.99");
  for (const change of [{ departamentoId: "12" }, { montoAnual: 1.32 }, { numeroLineas: -1 }, { estado: "en_revision" }])
    expect(() => readHeader({ ...row, ...change }, actor)).toThrow();
  expect(() => readHeader(row, actor, "B")).toThrow();
  expect(readHeader(row, { ...actor, departamentoId: null })).toEqual(row);
});

it("mantiene solo valores del padre seleccionado y señala referencias que han caducado", () => {
  expect(initial(refs, "999").periodoId).toBe("");
  expect(select(info, "ejercicioId", "1002", refs)).toEqual({
    ...info, ejercicioId: "1002", periodoId: "", proyectoId: "", fuenteId: "",
  });
  expect(select(info, "departamentoId", "21", refs)).toEqual({ ...info, departamentoId: "21", areaId: "", responsableId: "" });
  expect(validate({ ...refs, fuentes: [] }, info)?.errors?.fuenteId).toBeTruthy();
  expect(() => attempt(refs, { ...info, proyectoId: "999" })).toThrow();
});

it("asigna UUID por intención, distingue alta parcial de sustitución y comprueba la confirmación", () => {
  const create = attempt(refs, initial(refs));
  expect(create.id).toBeUndefined();
  expect(create.data.revisionEsperada).toBeUndefined();
  expect(create.data.areaId).toBeNull();
  const edit = attempt(refs, info, row);
  expect(edit.data.referenciaOperacion).not.toBe(create.data.referenciaOperacion);
  expect(edit.data.revisionEsperada).toBe(row.revision);
  expect(edit.id).toBe(row.requerimientoId);
  const saved = { ...row, revision: "9007199254740994" };
  expect(confirmed(saved, edit)).toBe(true);
  for (const patch of [{ fuenteId: null }, { revision: "9007199254740995" }, { requerimientoId: "B" }])
    expect(confirmed({ ...saved, ...patch }, edit)).toBe(false);
});

it("conserva aportes concurrentes en campos sin editar y explica errores junto a los controles", () => {
  const proposal = { ...info, responsableId: "" };
  const latest = { ...row, proyectoId: null, revision: "9007199254740994" };
  expect(merge(row, proposal, latest)).toEqual({ ...proposal, proyectoId: "" });
  expect(problem(new ApiError(422, { errors: { anio: ["Selecciona otro año."] } }))?.errors?.ejercicioId).toContain("año");
  expect(problem(new ApiError(409, { code: "PERIODO_NO_DISPONIBLE" }))?.errors?.periodoId).toContain("cerrado");
  expect(problem(new ApiError(503, { code: "AUDITORIA_NO_DISPONIBLE" }))?.message).toContain("auditoría");
  expect(problem(new Error())).toBeUndefined();
});

it("mantiene int64 de la confirmación y consulta la revisión actual por separado", async () => {
  const api = createClient("https://example.invalid/api/v1", "demo", new AbortController().signal, vi.fn());
  const service = headers(api, actor, new AbortController().signal);
  const edit = attempt(refs, info, row);
  const body = JSON.stringify({ ...row, revision: "9007199254740994" }).replaceAll('"9007199254740993"', "9007199254740993");
  const fetch = vi.fn().mockResolvedValueOnce(new Response(body)).mockResolvedValueOnce(new Response(body))
    .mockResolvedValueOnce(Response.json({ ...row, revision: "9007199254740995" }));
  vi.stubGlobal("fetch", fetch);
  const saved = await service.save(edit);
  expect(saved.periodoId).toBe(row.periodoId);
  const receipt = await service.operation(edit.data.referenciaOperacion);
  const current = await service.detail(receipt.requerimientoId);
  expect(current.revision).toBe("9007199254740995");
  expect(fetch.mock.calls[0][0].pathname).toBe("/api/v1/requerimientos/A-001/cabecera");
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ revisionEsperada: row.revision, periodoId: row.periodoId });
  expect(fetch.mock.calls[1][0].pathname).toBe("/api/v1/requerimientos/operaciones/" + edit.data.referenciaOperacion);
  expect(fetch.mock.calls[2][0].pathname).toBe("/api/v1/requerimientos/A-001");
});

it("distingue responsables del mismo nombre y conserva sus claves al elegir", () => {
  const options = readOptions({ ...data, responsables: [4, 5].map(responsableId =>
    ({ responsableId, departamentoId: 11, nombre: "Sandra Mora" })) }, actor);
  const managers = choices(options, values(row)).responsableId;
  expect(managers.map(person => [person.id, person.label])).toEqual([
    ["4", "Sandra Mora (ID 4)"], ["5", "Sandra Mora (ID 5)"],
  ]);
});

it("identifica el cambio de persona incluso si la anterior ya no figura entre las opciones", () => {
  const name = "Sandra Mora";
  const oldId = "9007199254740993";
  const source = { ...row, responsable: name, responsableId: oldId };
  const current = { ...row, responsable: name, revision: "9007199254740994" };
  const options = readOptions({ ...data, responsables: [{ ...data.responsables[0], nombre: name }] }, actor);
  const html = renderToStaticMarkup(createElement(Changes, { source, draft: values(source), current, options }));
  expect(html).toContain("Actual Sandra Mora (ID 4)");
  expect(html).toContain("Tu propuesta Sandra Mora (ID " + oldId + ")");
  expect(comparedLabels(oldId, name, "4", "SANDRA MORA")).toEqual([
    "Sandra Mora (ID " + oldId + ")", "SANDRA MORA (ID 4)",
  ]);
  expect(comparedLabels("4", name, "4", name)).toEqual([name, name]);
  expect(comparedLabels(null, "Sin asignar", "4", name)).toEqual(["Sin asignar", name]);
});

it("expone las claves de responsables que se leen igual al colapsar espacios y combinar acentos", () => {
  const oldName = "Jose\u0301  Mora";
  expect(comparedLabels("9007199254740993", oldName, "5", "José Mora")).toEqual([
    oldName + " (ID 9007199254740993)", "José Mora (ID 5)",
  ]);
  expect(comparedLabels("1", "José Mora", "5", "Jose Mora")).toEqual(["José Mora", "Jose Mora"]);
});

it("limita la selección automática al ejercicio elegido y conserva el año fiscal de la captura anticipada", () => {
  const next = { ejercicioId: 1002, anio: 2027, moneda: "DOP", periodoId: 22,
    desde: "2026-11-01", hasta: "2026-12-15" };
  const parallel = readOptions({ ...data, periodos: [...data.periodos, next] }, actor);
  const blank = initial(parallel);
  expect(blank.periodoId).toBe("");
  const future = select(blank, "ejercicioId", "1002", parallel);
  expect(future.periodoId).toBe("22");
  expect(attempt(parallel, future).data).toMatchObject({ anio: 2027, periodoId: "22", ejercicioId: "1002" });
  expect(select(future, "ejercicioId", "1001", parallel).periodoId).toBe(scope.periodoId);
  const overlap = readOptions({ ...data, periodos: [...data.periodos, next, { ...next, periodoId: 23 }] }, actor);
  const explicit = select(blank, "ejercicioId", "1002", overlap);
  expect(explicit.periodoId).toBe("");
  expect(choices(overlap, explicit).periodoId.map(p => p.id)).toEqual(["22", "23"]);
  expect(() => attempt(overlap, explicit)).toThrow();
  expect(() => attempt(refs, future)).toThrow();
});
