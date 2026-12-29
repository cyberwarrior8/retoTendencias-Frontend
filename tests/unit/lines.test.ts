import { lineFields, resumeLines } from "../../src/features/requisitions/model/lineDraft";
import { expect, it, vi } from "vitest";
import { ApiError } from "../../src/shared/api/client";
import { readHeader, headers } from "../../src/features/requisitions/api/headers";
import { canViewQueue, checkResult, detailService, readDetail } from "../../src/features/requisitions/api/lines";
import { canSend, editedLines, fromCatalog, input, intent, preview, sameLines, validate } from "../../src/features/requisitions/model/lines";
import { rejection } from "../../src/features/requisitions/model/rejection";

const actor = {
  sujeto: "planner", tenantId: "101", institucion: "A", rol: "planificador", departamentoId: "11",
  permisos: ["sesion.consultar", "requerimientos.consultar", "requerimientos.editar", "requerimientos.enviar"],
};
const header = readHeader({
  ejercicioId: 1, periodoId: 2, anio: 2026, proyectoId: 1, fuenteId: 2, areaId: 3, responsableId: 4, numeroLineas: 1,
  montoAnual: "20.03", moneda: "DOP", requerimientoId: "R-1", revision: "9007199254740993",
  estado: "borrador", estadoPeriodo: "abierto", departamentoId: "11",
}, actor);
const paper = {
  codigo: "PAPEL", revision: "9007199254740993", revisionActual: "9007199254740994", nombre: "Resma",
  codigoAuxiliar: "211101", codigoUnidad: "RES", codigoUnspsc: "14111507", descripcionTecnica: "A4",
  precioReferencia: "10.01", vigenteDesde: "2000-01-01", estado: "ACTIVO", vigente: true,
};
const line = {
  ...fromCatalog(paper, "DOP", "DOP"), lineaId: "9229f109-d4eb-4ce4-a2b5-b091ed62dc7d", rubro: "Oficina",
  cantidadT1: "0.5000", cantidadT2: "1.5000", importeT1: "5.01", importeT2: "15.02",
  importeT3: "0.00", importeT4: "0.00", importeAnual: "20.03",
};
const source = { header, lines: [line] };
const detail = { ...header, revision: "9007199254740994", lineas: source.lines };

it("al deshacer cantidades recupera la línea confirmada sin ocultar texto inválido", () => {
  const saved = [{ ...line, cantidadT1: "7.0000", cantidadT2: "7.0800", cantidadT3: "0.0000" }];
  const compact = { ...line, cantidadT1: "7", cantidadT2: "7.08", cantidadT3: "0" };
  expect(editedLines(saved, [compact])).toBe(saved);
  expect(editedLines(saved, [{ ...compact, cantidadT1: "7.0" }])).toBe(saved);
  for (const cantidadT1 of ["7.", "7.00000", "7.0001", "", "7.01", "7,0"]) {
    const changed = [{ ...compact, cantidadT1 }];
    expect(editedLines(saved, changed)).toBe(changed);
  }
});

it("ESC-017 · redondea cada trimestre antes de sumar la línea y el total", () => {
  expect(preview([line])).toEqual({ annual: "20.03", parts: ["5.01", "15.02", "0.00", "0.00"] });
  const second = { ...line, precioUnitario: "12.50", cantidadT1: "2", cantidadT2: "0", cantidadT3: "3", cantidadT4: "1" };
  expect(preview([line, second])).toEqual({ annual: "95.03", parts: ["30.01", "15.02", "37.50", "12.50"] });
  const extreme = { ...line, precioUnitario: "9999999999999999.99", cantidadT1: "1", cantidadT2: "0" };
  expect(preview([extreme]).annual).toBe("9999999999999999.99");
  expect(preview([line, extreme]).issue?.row).toBe(1);
  expect(preview([{ ...extreme, precioUnitario: "1", cantidadT1: "99999999999999.9999" }]).annual)
    .toBe("100000000000000.00");
});

it("rechaza signos, cantidades ambiguas, escala sobrante y rubros vacíos sin redondear entradas", () => {
  for (const precioUnitario of ["-1", "10.005", "1e-400", "10,01", "10000000000000000", " 1"])
    expect(validate([{ ...line, precioUnitario }])?.field).toBe("precioUnitario");
  for (const cantidadT3 of ["+3", "-1", "1,000", "0.00001", "100000000000000"])
    expect(validate([line, { ...line, cantidadT3 }])).toMatchObject({ row: 1, field: "cantidadT3" });
  expect(validate([{ ...line, rubro: " " }])?.field).toBe("rubro");
  expect(validate([{ ...line, descripcionTecnica: "á".repeat(2001) }])?.field).toBe("descripcionTecnica");
  expect(validate([])).toBeUndefined();
});

it("usa la revisión vigente y conserva cantidades al sustituir insumo, omite derivados e importes al guardar", () => {
  const next = fromCatalog({ ...paper, codigo: "OTRO", codigoUnidad: "UND", precioReferencia: "20.00" }, "DOP", "DOP", line);
  expect(next).toMatchObject({ lineaId: line.lineaId, precioUnitario: "10.01", cantidadT2: "1.5000", codigoUnidad: "UND" });
  const payload = input(next);
  expect(payload.revisionInsumo).toBe(paper.revision);
  expect(payload).not.toHaveProperty("codigoUnidad");
  expect(payload).not.toHaveProperty("importeT1");
  expect(payload).not.toHaveProperty("importeAnual");
  expect(sameLines([line], [next])).toBe(false);
  expect(sameLines([line], [{ ...line }])).toBe(true);
  expect(sameLines([line], [{ ...line, precioUnitario: "20.03" }])).toBe(false);
});

it("rechaza revisiones e importes incompatibles al guardar y exige la misma referencia al enviar", () => {
  const action = intent(source, [line]);
  expect(checkResult(detail, header, action)).toMatchObject({ type: "save", revision: detail.revision });
  for (const patch of [{ importeAnual: "20.02" }, { importeT2: "15.01" }, { cantidadT1: "0.5001" },
    { revisionInsumo: "9007199254740994" }])
    expect(() => checkResult({ ...detail, lineas: [{ ...line, ...patch }] }, header, action)).toThrow();
  expect(() => readDetail({ ...detail, lineas: [line, line], montoAnual: "40.06" }, "R-1")).toThrow();
  expect(() => intent(source, [line], "Enviar")).toThrow();
  const submission = intent(source, source.lines, "  Enviar ");
  const receipt = { ...submission.data, estado: "en_revision", revisionActual: detail.revision, montoAnual: "20.03",
    moneda: "DOP", instante: "2026-05-01T12:00:00Z", requerimientoId: "R-1" };
  expect(checkResult(receipt, header, submission).type).toBe("send");
  for (const patch of [{ referenciaOperacion: "otra" }, { revisionActual: header.revision }, { montoAnual: "20.02" }])
    expect(() => checkResult({ ...receipt, ...patch }, header, submission)).toThrow();
});

it("separa consulta de envío, verifica el ámbito y evita llamadas no autorizadas", () => {
  const reader = { ...actor, permisos: ["requerimientos.consultar"] };
  expect(canViewQueue(reader)).toBe(true);
  expect(canSend(actor)).toBe(true);
  for (const patch of [reader, { tenantId: "0" }, { departamentoId: null }, { rol: "consultor" }])
    expect(canSend({ ...actor, ...patch })).toBe(false);
  expect(canViewQueue({ ...reader, rol: "consultor" })).toBe(false);
  const api = vi.fn();
  const signal = new AbortController().signal;
  const service = detailService(api, reader, signal, headers(api, reader, signal));
  expect(() => service.catalog("", 1, signal)).toThrow();
  expect(() => service.execute(header, intent(source, [line]))).toThrow();
  expect(() => service.execute(header, intent(source, source.lines, ""))).toThrow();
  expect(api).not.toHaveBeenCalled();
});

it("solo acepta envíos del departamento asignado al planificador", async () => {
  const signal = new AbortController().signal;
  const api = vi.fn();
  const service = detailService(api, actor, signal, headers(api, actor, signal));
  await service.queue();
  const [path, decode] = api.mock.calls[0];
  expect(path).toBe("requerimientos/en-revision");
  const sent = { ...header, revisionActual: header.revision, estado: "en_revision", instante: "2026-11-20T10:30:00Z" };
  expect(decode([sent])).toMatchObject([{ requerimientoId: "R-1", departamentoId: "11" }]);
  expect(() => decode([sent, { ...sent, requerimientoId: "R-2", departamentoId: "12" }])).toThrow();
});

it("localiza línea y campo, muestra el nivel de techo y distingue respuestas inciertas", () => {
  expect(rejection(new ApiError(422, { code: "LINEA_INVALIDA", errors: { "lineas[2].cantidadT3": ["Corrige T3"] } })))
    .toMatchObject({ message: "Corrige T3", row: 2, field: "cantidadT3" });
  expect(rejection(new ApiError(422, { code: "CABECERA_INCOMPLETA", errors: { areaId: ["Completa"] } }))
    ?.message).toContain("Área");
  expect(rejection(new ApiError(409, { code: "PRESUPUESTO_INSUFICIENTE", errors: { montoAnual: ["Saldo PROYECTO"] } }))
    ?.message).toContain("PROYECTO");
  expect(rejection(new ApiError(503, { code: "AUDITORIA_NO_DISPONIBLE" }))?.message).toContain("revirtió");
  expect(rejection(new ApiError(502, null))).toBeUndefined();
});

it("comprueba el periodo de un remitente sin permiso para editar ni consultar el calendario", async () => {
  const sender = { ...actor, permisos: ["sesion.consultar", "requerimientos.consultar", "requerimientos.enviar"] };
  const signal = new AbortController().signal;
  const api = vi.fn().mockResolvedValueOnce({ ...header, estadoPeriodo: "suspendido" }).mockResolvedValueOnce(header);
  const service = detailService(api, sender, signal, headers(api, sender, signal));
  expect(await service.periodOpen(header)).toBe(false);
  expect(await service.periodOpen(header)).toBe(true);
  expect(api.mock.calls.map(([route]) => route)).toEqual(["requerimientos/R-1", "requerimientos/R-1"]);
});

it("06 · deshacer restaura los importes y habilita el envío sobre la revisión original", () => {
  const restored = editedLines(source.lines, [fromCatalog(paper, "DOP", "DOP", line)]);
  expect(restored).toBe(source.lines);
  expect(restored[0].importeAnual).toBe("20.03");
  expect(intent(source, restored, "").type).toBe("send");
  expect(editedLines(source.lines, [{ ...line, rubro: "Oficina " }])[0].rubro).toBe("Oficina ");
  const changed = editedLines(source.lines, [{ ...line, revisionInsumo: "9007199254740994" }]);
  expect(() => intent(source, changed, "")).toThrow("Hay cambios sin guardar.");
});

it("no convierte el precio de referencia al cambiar de moneda", () => {
  expect(fromCatalog(paper, "USD", "DOP").precioUnitario).toBe("");
  expect(fromCatalog(paper, "USD", "DOP", line).precioUnitario).toBe(line.precioUnitario);
});

it("reanuda líneas incompletas sin importes calculados ni autorización de envío", () => {
  const next = { ...fromCatalog(paper, "DOP", "DOP"), cantidadT1: "0.", precioUnitario: "" };
  const fields = lineFields([line, next], 1, "Revisar");
  expect(fields.lineas).not.toContain("importe");
  expect(fields.lineas).not.toContain("referenciaOperacion");
  const restored = resumeLines(fields, source.lines);
  expect(restored?.row).toBe(1);
  expect(restored?.lines[0]).toMatchObject({ revisionInsumo: "9007199254740993", importeAnual: "" });
  expect(restored?.lines[1]).toMatchObject({ precioUnitario: "", cantidadT1: "0." });
  expect(resumeLines(lineFields([], 1, ""), source.lines)).toEqual({ lines: [], row: 0 });
  expect(resumeLines(fields, [])).toBeUndefined();
  expect(resumeLines(lineFields([line, line], 0, ""), source.lines)).toBeUndefined();
  expect(resumeLines({ lineas: "{" }, source.lines)).toBeUndefined();
});

it("recupera nombres actuales para el mismo insumo y conserva los de la nueva línea sin enviarlos", () => {
  const next = fromCatalog({ ...paper, nombreUnidad: "Resma", nombreAuxiliar: "Útiles", nombreUnspsc: "Papel" },
    "DOP", "DOP");
  const fields = lineFields([{ ...line, nombreUnidad: "Nombre anterior" }, next], 0, "");
  const restored = resumeLines(fields, [{ ...line, nombreUnidad: "Nombre vigente" }])!;
  expect(restored.lines[0].nombreUnidad).toBe("Nombre vigente");
  expect(restored.lines[1]).toMatchObject({ nombreUnidad: "Resma", nombreAuxiliar: "Útiles", nombreUnspsc: "Papel" });
  expect(input(restored.lines[1])).toEqual(input(fromCatalog(paper, "DOP", "DOP")));
  expect(sameLines([line], [restored.lines[0]])).toBe(true);
});
