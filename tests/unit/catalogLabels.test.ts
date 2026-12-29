import { expect, test } from "vitest";
import { catalogLabel, categoryLabels } from "../../src/shared/catalogLabels";

test("nombres vacíos, repetidos y contradictorios conservan su código en la lectura del plan", () => {
  const category = categoryLabels([
    { codigoUnspsc: "01", nombreUnspsc: "Papel" }, { codigoUnspsc: "01", nombreUnspsc: "Papel blanco" },
    { codigoUnspsc: "02", nombreUnspsc: "Papel" }, { codigoUnspsc: "03", nombreUnspsc: "Papel" },
    { codigoUnspsc: "04", nombreUnspsc: "  " },
  ]);
  expect(category("01")).toBe("Nombre ambiguo (01)");
  expect(category("02")).toBe("Papel (02)");
  expect(category("03")).toBe("Papel (03)");
  expect(category("04")).toBe("Nombre no disponible (04)");
  expect(catalogLabel(null, "UND")).toBe("Nombre no disponible (UND)");
});
