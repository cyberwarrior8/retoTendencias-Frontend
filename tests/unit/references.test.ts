import { expect, it } from "vitest";
import { departmentLabels, distinctLabels, matchesRequest, periodDates, requestContext, shortKey } from "../../src/shared/references";

const row = { departamentoId: "9007199254740993", periodoId: "17", anio: 2027,
  requerimientoId: "acef4322-0000-4a12-8120-111111111111",
  contexto: { departamento: "D1 - Servicios", desde: "2026-12-15", hasta: "2027-01-12" } };

it("permite buscar la clave completa, la forma abreviada, el departamento y las fechas", () => {
  expect(requestContext(row)).toBe("2027, D1 - Servicios, 15/12/2026 – 12/01/2027");
  for (const term of [row.requerimientoId, shortKey(row.requerimientoId), row.departamentoId, "17",
    "servicios", "D1", "15/12/2026", "2027-01-12"]) expect(matchesRequest(row, term)).toBe(true);
  expect(matchesRequest(row, "Sin coincidencias")).toBe(false);
  expect(shortKey("RQ-08")).toBe("RQ-08");
});

it("no asigna nombres o fechas inventados a un registro anterior", () => {
  expect(requestContext({ ...row, contexto: null })).toBe("2027, Departamento 9007199254740993, Periodo 17");
  expect(periodDates({ ...row.contexto, hasta: "2027-02-30" })).toBe("");
  expect(periodDates({ ...row.contexto, hasta: "2025-01-01" })).toBe("");
});

it("solo distingue homónimos de unidades distintas, aunque una unidad aporte varias líneas", () => {
  const name = departmentLabels([
    { departamentoId: "11", departamento: "D - Tesorería" },
    { departamentoId: "11", departamento: "D - Tesorería" },
    { departamentoId: "12", departamento: "D - Apoyo" },
    { departamentoId: "13", departamento: "D - Apoyo" },
  ]);
  expect(name("11")).toBe("D - Tesorería");
  expect(name("12")).toBe("D - Apoyo (ID 12)");
  expect(name("13")).toBe("D - Apoyo (ID 13)");
  expect(name("99")).toBe("Departamento 99");
});

it("distingue nombres que el navegador muestra iguales sin cambiar el texto de origen", () => {
  const original = "Jose\u0301  Mora";
  const label = distinctLabels(new Map([["3", original], ["4", "JOSÉ Mora"], ["5", "Jose Mora"]]));
  expect(label("3")).toBe(original + " (ID 3)");
  expect(label("4")).toBe("JOSÉ Mora (ID 4)");
  expect(label("5")).toBe("Jose Mora");
});
