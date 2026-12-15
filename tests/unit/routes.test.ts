import { expect, it } from "vitest";
import { resolve } from "../../src/app/routes";
import { sample } from "../fixtures/demo";
it("deniega rutas desconocidas y de otro perfil", () => {
  expect(resolve("Planificador", "#bandeja")).toBeUndefined();
  expect(resolve("Aprobador de área", "#correcciones")).toBeUndefined();
  expect(resolve("Planificador", "#otra")).toBeUndefined();
});
it("limita las acciones del adaptador a la etapa y al perfil", () => {
  const base = { year: "2026", institution: "Instituto Norte" };
  expect(
    sample({ ...base, role: "Planificador" }, false).map((r) => r.action),
  ).toEqual(["Editar", "Editar", undefined, undefined]);
  expect(
    sample({ ...base, role: "Aprobador de área" }, false).map((r) => r.action),
  ).toEqual(["Revisar"]);
});
