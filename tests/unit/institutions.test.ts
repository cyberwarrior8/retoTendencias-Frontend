import { expect, it, vi } from "vitest";
import { ApiError } from "../../src/shared/api/client";
import { readInstitution, registry } from "../../src/features/administration/api/institutions";
import { draft, failure, validate } from "../../src/features/administration/model/institutions";

const example = {
  tenantId: 101, ejercicioId: 1001, codigo: "A", nombre: "Institución A",
  dominio: "a.example.invalid", moneda: "DOP", anio: 2026, activa: true,
  revision: "9007199254740993", logoPng: null,
  parametros: { region: "Norte", opciones: [true, 2, null], otros: { exigeFirma: false } },
};
const row = readInstitution(example, "101");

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

it("distingue campos y evita alterar números no representables", () => {
  expect(validate({ ...draft(null), dominio: "http://a.example.invalid", moneda: "EURO" }))
    .toMatchObject({ fields: { codigo: expect.any(String), nombre: expect.any(String),
      dominio: expect.any(String), moneda: expect.any(String), anio: expect.any(String) } });
  for (const parametros of ["null", "{", "[]", '{"":1}', '{"n":1e400}', '{"n":9007199254740993}'])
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
  expect(() => service.save(null, example)).toThrow();
  expect(() => service.toggle({ ...row, tenantId: "202" })).toThrow();
  expect(() => service.toggle({ ...row, activa: false })).toThrow();
  expect(() => registry(api, { ...session, permisos: [] }, signal).toggle(row)).toThrow();
  expect(api).not.toHaveBeenCalled();
});
