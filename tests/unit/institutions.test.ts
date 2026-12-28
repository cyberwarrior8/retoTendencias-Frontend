import { afterEach, expect, it, vi } from "vitest";
import { ApiError, createClient } from "../../src/shared/api/client";
import { readInstitution, registry } from "../../src/features/administration/api/institutions";
import { accessConflicts, draft, failure, regionField, validate } from "../../src/features/administration/model/institutions";

const example = {
  tenantId: 101, ejercicioId: 1001, codigo: "A", nombre: "Institución A",
  dominio: "a.example.invalid", moneda: "DOP" as const, anio: 2026, activa: true,
  revision: "9007199254740993", logoPng: null,
  ejercicios: [{ ejercicioId: 1001, anio: 2026, moneda: "DOP" }],
  parametros: { region: "Norte", opciones: [true, 2, null], otros: { exigeFirma: false } },
};
const row = readInstitution(example, "101");

it("compara los accesos activos sin mezclar la propia institución ni los códigos parciales", () => {
  const centro = { ...row, codigo: "CENTRO", nombre: "Centro de formación" };
  const data = { codigo: "OTRA", nombre: " cEnTrO " };
  expect(accessConflicts(data, [centro])).toEqual({ nombre: expect.any(String) });
  expect(accessConflicts(data, [{ ...centro, activa: false }])).toEqual({});
  expect(accessConflicts(data, [centro], centro.tenantId)).toEqual({});
  for (const [codigo, nombre] of [["ſede", "SEDE"], ["ıntec", "INTEC"], ["ß", "SS"], ["SEDE", "ſede"]]) {
    expect(accessConflicts({ codigo, nombre: "Otra" }, [{ ...centro, nombre }])).toHaveProperty("codigo");
    expect(accessConflicts({ codigo, nombre: "Otra" }, [{ ...centro, nombre, activa: false }])).toHaveProperty("codigo");
  }
  expect(accessConflicts({ codigo: "SS", nombre: "Otra" }, [{ ...centro, nombre: "ß" }])).toEqual({});
  expect(accessConflicts({ ...data, nombre: " centro DE FORMACIÓN " }, [centro])).toHaveProperty("nombre");
  expect(accessConflicts({ ...data, nombre: "Cent" }, [centro])).toEqual({});
  expect(accessConflicts({ codigo: "norte", nombre: "Sede" }, [{ ...centro, nombre: " NORTE " }]))
    .toEqual({ codigo: expect.any(String) });
});

it("conserva el campo al detectar una colisión más reciente en el servidor", () => {
  const issue = failure(new ApiError(409, { code: "ACCESO_AMBIGUO", errors: { nombre: ["Revisa el nombre."] } }));
  expect(issue.message).toContain("acceso institucional");
  expect(issue.fields).toEqual({ nombre: "Revisa el nombre." });
  expect(issue.reload).toBeUndefined();
});

it("conserva parámetros JSON, revisión int64 y logo explícito", () => {
  expect(row.revision).toBe("9007199254740993");
  const form = draft(row);
  expect(validate({ ...form, moneda: "dop", dominio: " A.EXAMPLE.INVALID " })).toEqual({
    input: { codigo: "A", nombre: row.nombre, dominio: row.dominio,
      moneda: "DOP", anio: 2026, parametros: example.parametros, logoPng: null },
  });
});

it("rechaza respuestas incompatibles y datos de otra institución", () => {
  expect(() => readInstitution(example, "202")).toThrow();
  expect(readInstitution(example, "0").tenantId).toBe("101");
  for (const patch of [{ revision: Number.MAX_SAFE_INTEGER + 1 }, { activa: 1 }, { logoPng: undefined },
    { parametros: [] }, { parametros: null }, { anio: true }, { ejercicioId: null }])
    expect(() => readInstitution({ ...example, ...patch }, "101")).toThrow();
});

it("distingue campos y exige un objeto de parámetros", () => {
  expect(validate({ ...draft(null), dominio: "http://a.example.invalid", moneda: "EURO" }))
    .toMatchObject({ fields: { codigo: expect.any(String), nombre: expect.any(String),
      dominio: expect.any(String), moneda: expect.any(String), anio: expect.any(String) } });
  for (const parametros of ["null", "{", "[]", '{"":1}', "1e400", "0.125", '{"n":Infinity}'])
    expect(validate({ ...draft(row), parametros })).toMatchObject({ fields: { parametros: expect.any(String) } });
});

it("traduce conflictos de campo y distingue cambios pendientes de verificar", () => {
  const problem = { code: "DOMINIO_OCUPADO", errors: { dominio: ["Dominio ocupado."] } };
  expect(failure(new ApiError(409, problem)).fields).toEqual({ dominio: "Dominio ocupado." });
  expect(failure(new ApiError(409, { code: "REVISION_OBSOLETA" })).reload).toBe(true);
  expect(failure(new Error()).reload).toBe(true);
});

it("la sesión institucional limita altas y cambios de estado antes del envío", () => {
  const session = { sujeto: "a", tenantId: "101", rol: "administrador", departamentoId: null,
    permisos: ["instituciones.administrar"], institucion: row.nombre };
  const api = vi.fn();
  const signal = new AbortController().signal;
  const service = registry(api, session, signal);
  expect(() => service.fiscalYear({ ...row, tenantId: "202" }, "DOP")).toThrow();
  expect(() => service.fiscalYear({ ...row, activa: false }, "DOP")).toThrow();
  expect(() => service.fiscalYear(row)).toThrow();
  expect(() => service.fiscalYear({ ...row, anio: 9999 }, "DOP")).toThrow();
  expect(() => registry(api, { ...session, permisos: [] }, signal).fiscalYear(row, "DOP")).toThrow();
  expect(() => service.save(null, example)).toThrow();
  expect(() => service.toggle({ ...row, tenantId: "202" })).toThrow();
  expect(() => service.toggle({ ...row, activa: false })).toThrow();
  expect(() => registry(api, { ...session, permisos: [] }, signal).toggle(row)).toThrow();
  expect(api).not.toHaveBeenCalled();
});

afterEach(() => vi.unstubAllGlobals());

const numeric = '{"huge":1e400,"small":1e-400,"objetos":[{"n":99999999999999.99,"id":9007199254740993}],"tasa":0.1234567890123456789}';

it("conserva literales numéricos y cadenas en altas con valores anidados", () => {
  const verified = validate({ ...draft(row), parametros: numeric });
  if (!("input" in verified)) throw new Error("Se descartaron parámetros válidos");
  expect(JSON.stringify(verified.input.parametros)).toBe(numeric);
});

it("mantiene números sin redondear desde el GET hasta el PUT y su respuesta", async () => {
  const stored = JSON.stringify({ ...example, parametros: {} }).replace("{}", numeric);
  const response = stored.replace("9007199254740993", "9007199254740994");
  const send = vi.fn().mockResolvedValueOnce(new Response("[" + stored + "]"))
    .mockResolvedValueOnce(new Response(response));
  vi.stubGlobal("fetch", send);
  const session = { sujeto: "a", tenantId: "101", rol: "administrador", departamentoId: null,
    permisos: ["instituciones.administrar"], institucion: row.nombre };
  const signal = new AbortController().signal;
  const service = registry(createClient("https://pacc.example.invalid/api/v1", "demo", signal, vi.fn()), session, signal);
  const [saved] = await service.list();
  const form = draft(saved);
  expect(form.parametros.replace(/\s/g, "")).toBe(numeric);
  const result = validate({ ...form, nombre: "Otro nombre" });
  if (!("input" in result)) throw new Error("Se descartó la edición");
  const updated = await service.save(saved, result.input);
  expect(send.mock.calls[1][1].body).toContain('"parametros":' + numeric);
  expect(draft(updated).parametros).toBe(form.parametros);
});

it("editar región conserva valores anidados y precisión sin interpretar el estado", () => {
  const source = '{"activo":false,"detalle":{"cuenta":9007199254740993,"precio":99999999999999.99},"region":"Este"}';
  const field = regionField(source)!;
  expect(field.value).toBe("Este");
  expect(field.change("Oeste").replace(/\s/g, "")).toBe(source.replace("Este", "Oeste"));
  expect(field.change("").replace(/\s/g, "")).toBe(source.replace(',"region":"Este"', ''));
  expect(regionField("{}")?.value).toBe("");
  const full = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [i, "x"]));
  expect(regionField(JSON.stringify(full))?.full).toBe(true);
  for (const invalid of ["[1]", "{", '{"region":null}', '{"region":{"zona":1}}', '{"region":"a\\nb"}'])
    expect(regionField(invalid)).toBeUndefined();
});

it("ofrece DOP y USD y rechaza códigos arbitrarios en el ejercicio", () => {
  expect(draft(null).moneda).toBe("DOP");
  for (const moneda of ["DOP", "USD"]) {
    expect(validate({ ...draft(row), moneda })).toMatchObject({ input: { moneda } });
  }
  expect(validate({ ...draft(row), moneda: "XYZ" })).toMatchObject({ fields: { moneda: expect.any(String) } });
  const issue = failure(new ApiError(409, { code: "MONEDA_CATALOGO_INCOMPATIBLE",
    errors: { moneda: ["Conserve la moneda actual."] } }));
  expect(issue.message).toContain("catálogo");
  expect(issue.fields?.moneda).toContain("moneda actual");
});

it("respeta los ejercicios históricos y permite renombrar sin reasignar monedas heredadas", () => {
  const old = readInstitution({ ...example, moneda: "EUR", ejercicios: [
    { ejercicioId: 1001, anio: 2026, moneda: "EUR" }, { ejercicioId: 1002, anio: 2025, moneda: "USD" },
  ] }, "101");
  expect(validate({ ...draft(old), nombre: "Centro" }, old)).toMatchObject({ input: { moneda: null } });
  for (const anio of ["2025", "2027"]) {
    expect(validate({ ...draft(old), anio }, old)).toMatchObject({ fields: { moneda: expect.any(String) } });
  }
  expect(() => readInstitution({ ...example, moneda: "USD" }, "101")).toThrow();
  expect(() => readInstitution({ ...example, ejercicios: [...example.ejercicios, ...example.ejercicios] }, "101")).toThrow();
});

it("distingue preparación, activación y respuestas incompatibles sin redondear los identificadores", async () => {
  const next = { anio: 2027, moneda: "DOP", ejercicioId: "9100000000000001" };
  const prepared = { ...example, ejercicios: [next, ...example.ejercicios] };
  const active = { ...prepared, ...next, revision: "9007199254740994" };
  const send = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(prepared)))
    .mockResolvedValueOnce(new Response(JSON.stringify(active)))
    .mockResolvedValueOnce(new Response(JSON.stringify(active)))
    .mockResolvedValueOnce(new Response(JSON.stringify(prepared)));
  vi.stubGlobal("fetch", send);
  const session = { sujeto: "a", tenantId: "101", rol: "administrador", departamentoId: null,
    permisos: ["instituciones.administrar"], institucion: row.nombre };
  const signal = new AbortController().signal;
  const service = registry(createClient("https://pacc.example.invalid/api/v1", "demo", signal, vi.fn()), session, signal);
  const pending = await service.fiscalYear(row, "DOP");
  expect(pending.anio).toBe(2026);
  expect(() => service.fiscalYear(pending, "DOP")).toThrow();
  expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({ anio: 2027, moneda: "DOP", revisionEsperada: row.revision });
  expect((await service.fiscalYear(pending)).anio).toBe(2027);
  expect(JSON.parse(send.mock.calls[1][1].body)).toEqual({ ejercicioId: next.ejercicioId, revisionEsperada: row.revision });
  await expect(service.fiscalYear(row, "DOP")).rejects.toThrow();
  await expect(service.fiscalYear(pending)).rejects.toThrow();
  expect(failure(new ApiError(409, { code: "EJERCICIO_PREPARADO" })).reload).toBe(true);
});
