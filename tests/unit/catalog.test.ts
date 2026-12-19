import { expect, test } from "vitest";
import { ApiError } from "../../src/shared/api/client";
import { parseExact } from "../../src/shared/api/contract/numbers";
import { change, readPage, readResult, rejection, upload } from "../../src/features/catalog/api/catalog";

const query = { vista: "historial", texto: "", pagina: 1, fecha: "2027-01-15", estado: "" } as const;
const base = { ...query, tamano: 20, moneda: "DOP", total: 1 };
const data = {
  codigo: "INS-001", nombre: "Resma de papel", descripcionTecnica: null, estado: "ACTIVO", vigenteDesde: "2027-01-01",
  precioReferencia: "9999999999999999.99", codigoUnspsc: "14111507", codigoUnidad: "RES", codigoAuxiliar: "211101",
};
const item = { ...data, vigente: true, revision: 1, revisionActual: 1 };

test("conserva el decimal máximo y la revisión en el cuerpo de edición", () => {
  const value = JSON.stringify({ ...base, items: [item] }).replace('"revision":1,"revisionActual":1',
    '"revision":9223372036854775807,"revisionActual":9223372036854775807');
  const saved = readPage(parseExact(value), query).items[0];
  const request = change({ ...data, revisionEsperada: saved.revision, referenciaOperacion: "editar" });
  expect(request.path).toBe("catalogo/insumos/INS-001");
  expect(request.method).toBe("PUT");
  expect(JSON.parse(String(request.body))).toMatchObject({
    revisionEsperada: "9223372036854775807", precioReferencia: "9999999999999999.99",
  });
  expect(change({ ...data, referenciaOperacion: "alta" }).method).toBe("POST");
});

test("rechaza otra página, una revisión incoherente o un precio binario", () => {
  expect(() => readPage({ ...base, items: [item], pagina: 2 }, query)).toThrow();
  expect(() => readPage({ ...base, items: [{ ...item, revision: 2 }] }, query)).toThrow();
  expect(() => readPage({ ...base, items: [{ ...item, precioReferencia: 12.5 }] }, query)).toThrow();
});

test("mantiene los bytes del archivo y aplica límites antes de enviarlo", () => {
  const file = new File([new Uint8Array(5000000)], "datos.XLSX");
  expect(upload(file, "a").body).toBe(file);
  expect(upload(file, "a").path).toContain("formato=xlsx");
  expect(() => upload(new File([file, "x"], "datos.csv"), "a")).toThrow();
  expect(() => upload(new File([], "datos.csv"), "a")).toThrow();
  expect(() => upload(new File(["abc"], "datos.xls"), "a")).toThrow();
});

test("rechaza el comprobante de otra operación o una confirmación vacía", () => {
  const batch = { importacionId: "uno", referenciaOperacion: "ref", estado: "CONFIRMADO",
    filas: [{ codigo: "INS-001", fila: 2, revision: 1 }] };
  expect(() => readResult(batch, "otro")).toThrow();
  expect(() => readResult({ ...batch, filas: [] }, "ref")).toThrow();
  expect(readResult(batch, "ref").filas[0].revision).toBe("1");
});

test("distingue conflictos, errores de fila, límite de archivo y resultado desconocido", () => {
  const error = { fila: 3, campo: "codigo_insumo", codigo: "CODIGO_INSUMO_DUPLICADO", valor: "A1" };
  const input = { estado: "RECHAZADO", confirmadas: 0, nivel: "fila", errores: [error] };
  expect(rejection(new ApiError(422, input))?.errors).toEqual([error]);
  expect(rejection(new ApiError(422, { ...input, nivel: "archivo" }))?.message).toContain("Archivo");
  expect(rejection(new ApiError(409, {}))?.message).toContain("conflicto");
  expect(rejection(new ApiError(500, {}))).toBeUndefined();
  expect(rejection(new ApiError(422, { ...input, confirmadas: 1 }))).toBeUndefined();
});
