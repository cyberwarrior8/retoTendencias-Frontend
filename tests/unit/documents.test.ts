import { afterEach, expect, test, vi } from "vitest";
import { createClient } from "../../src/shared/api/client";
import { parseExact } from "../../src/shared/api/contract/numbers";
import { documents, readContent } from "../../src/features/procurement/api/documents";
import { canAttach, inspect, invalidDates, obsolete, readEntry, readHistory, sameAttempt, sha256 } from "../../src/features/procurement/model/documents";
import { begin, prepare, recover } from "../../src/features/procurement/model/upload";

const max = "9223372036854775807";
const session = { tenantId: "101", institucion: "A", sujeto: "demo", departamentoId: null, rol: "compras",
  permisos: ["sesion.consultar", "compras.consultar", "compras.adjuntar"] };
const file = new File(["Acta"], "Acta.txt");
const digest = await sha256(await file.arrayBuffer());
const raw = {
  expedienteId: max, documentoId: crypto.randomUUID(), referenciaOperacion: crypto.randomUUID(), nombre: file.name,
  registrada: "2026-04-01T08:00:00.100007Z", confirmada: "2026-04-01T08:01:00.900003Z",
  longitud: file.size, sha256: digest, vigenteDesde: "0001-01-01", vigenteHasta: "2001-12-01", vigencia: "vencida",
  revisionActual: 2, revisionEsperada: 0, version: 1, descargable: true, estadoCarga: "confirmada", estadoObjeto: "disponible",
};
const entry = readEntry(raw, max);
const waiting = { ...raw, confirmada: null, version: null, descargable: false, vigencia: "sin_confirmar",
  revisionActual: 0, estadoCarga: "pendiente", estadoObjeto: "pendiente" };
const pending = readEntry(waiting, max);
const octets = { "Content-Type": "application/octet-stream" };
afterEach(() => vi.unstubAllGlobals());

test("solo el comprador institucional con lectura y adjuntar puede escribir, sin necesitar iniciar", () => {
  expect(canAttach(session)).toBe(true);
  for (const patch of [{ departamentoId: "11" }, { rol: "administrador" }, { tenantId: "0" },
    { permisos: ["compras.adjuntar"] }, { permisos: ["compras.consultar", "compras.iniciar"] }])
    expect(canAttach({ ...session, ...patch })).toBe(false);
});

test("conserva versión, expediente, huella y fechas extremas. Rechaza estados o cursores contradictorios", () => {
  const rows = Array.from({ length: 6 }, () => ({ ...waiting, referenciaOperacion: crypto.randomUUID() }));
  const data = parseExact(JSON.stringify({ documentos: rows, siguiente: max }).replaceAll('"' + max + '"', max));
  expect(readHistory(data, max).next).toBe(max);
  expect(() => readHistory(data, max, max)).toThrow();
  expect(() => readHistory({ documentos: [raw, raw], siguiente: null }, max)).toThrow();
  expect(invalidDates("0001-01-01", "9999-12-31")).toBe(false);
  expect(invalidDates("2023-02-29", null)).toBe(true);
  for (const patch of [{ expedienteId: 7 }, { version: null }, { longitud: 0 }, { nombre: "../Acta.txt" },
    { estadoObjeto: "ausente" }, { revisionActual: 0 }, { confirmada: null }, { revisionEsperada: max },
    { vigencia: "sin_confirmar" }, { sha256: "01" }, { estadoCarga: "transfiriendo" }])
    expect(() => readEntry({ ...raw, ...patch }, max)).toThrow();
});

test("valida PDF, texto y tamaño y conserva una revisión int64 en la nueva versión", async () => {
  const previous = readEntry({ ...raw, version: max, revisionEsperada: "9223372036854775806", revisionActual: max }, max);
  const intent = await prepare({ ...begin(previous), file });
  expect(intent.document).toBe(raw.documentoId);
  expect(intent.body).toMatchObject({ revisionEsperada: max, sha256: digest, vigenteHasta: null });
  await expect(inspect(new File(["%PDF-1.7\n%%EOF"], "Válido.pdf"))).resolves.toMatchObject({ longitud: 14 });
  for (const invalid of [new File([], "Vacío.txt"), new File(["Acta"], "Acta.pdf"), new File(["a"], "A.exe"),
    new File([new Uint8Array([255])], "Texto.txt"), new File([new Uint8Array(5000001)], "Largo.txt")])
    await expect(inspect(invalid)).rejects.toThrow();
});

test("recupera cada fase con el mismo archivo y crea otra referencia solo sin recibo", async () => {
  const intent = await prepare({ ...begin(pending), file });
  expect(sameAttempt(pending, intent)).toBe(true);
  expect(sameAttempt({ ...pending, nombre: "Otra.txt" }, intent)).toBe(false);
  await expect(prepare({ ...begin(pending), file: new File(["Acto"], file.name) })).rejects.toThrow("original");
  expect(recover(pending).action).toBe("transfer");
  const stale = readEntry({ ...waiting, revisionActual: 1 }, max);
  expect(obsolete(stale)).toBe(true);
  expect(recover(stale).action).toBe("stale");
  const failed = readEntry({ ...waiting, estadoCarga: "incompleta", estadoObjeto: "sin_referencia" }, max);
  const newAttempt = await prepare({ ...begin(failed), file });
  expect(newAttempt.document).toBe(intent.document);
  expect(newAttempt.body.referenciaOperacion).not.toBe(intent.body.referenciaOperacion);
  expect(recover(readEntry({ ...waiting, estadoCarga: "transfiriendo" }, max)).action).toBe("lookup");
  expect(recover(readEntry({ ...waiting, estadoCarga: "por_confirmar", estadoObjeto: "verificado" }, max)).action).toBe("confirm");
});

test("descarga la versión elegida, descarta bytes distintos o truncados y propaga denegación", async () => {
  for (const invalid of [new Response("Acta"), ...["Acto", "A", "Actas"].map(value => new Response(value, { headers: octets }))])
    await expect(readContent(invalid, entry)).rejects.toThrow();
  const fetch = vi.fn().mockResolvedValueOnce(new Response("Acta", { headers: octets }))
    .mockResolvedValueOnce(new Response(null, { status: 403 }));
  vi.stubGlobal("fetch", fetch);
  const signal = new AbortController().signal;
  const deny = vi.fn();
  const service = documents(createClient("https://example.invalid/api/v1", "demo", signal, deny), session, signal, max);
  const result = await service.download(entry);
  expect(await result.text()).toBe("Acta");
  expect(fetch.mock.calls[0][0].pathname).toBe("/api/v1/expedientes/" + max + "/documentos/" + raw.documentoId + "/versiones/1/contenido");
  expect(() => service.download(pending)).toThrow();
  await expect(service.download(entry)).rejects.toMatchObject({ status: 403 });
  expect(deny).toHaveBeenCalledWith("forbidden");
});
