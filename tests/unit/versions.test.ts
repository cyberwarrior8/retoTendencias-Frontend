import { expect, test } from "vitest";
import { navigation } from "../../src/app/routes/protected";
import { parseExact } from "../../src/shared/api/contract/numbers";
import { readSnapshot } from "../../src/features/plans/api/consolidation";
import { readConfirmation, refused } from "../../src/features/plans/api/versions";
import { actionFor, command, readHistory, readPeriods, validateReason } from "../../src/features/plans/model/versions";
import { readDifferences } from "../../src/features/plans/model/differences";
import { ApiError } from "../../src/shared/api/client";

const max = "9223372036854775807";
const reference = "6fbb4978-cca9-4ff0-ae88-fbcba59c5d11";
const when = "2026-12-01T10:03:00.123456Z";
const [period] = readPeriods([{ ejercicioId: 1001, periodoId: 21, anio: 2026, desde: "2026-01-01",
  hasta: "2026-12-31", moneda: "DOP" }], "101");
const published = { versionId: "1", revision: 3, estado: "publicado", actual: false, publicadaVigente: true,
  creada: when, corte: when, criterios: "DEC-09/v1", moneda: "DOP", total: "90071992547409.93",
  recuperadaDe: null, referenciaOperacion: reference, sujeto: "admin", motivo: null };
const latest = { ...published, versionId: "9223372036854775806", revision: 1, estado: "consolidado",
  actual: true, publicadaVigente: false, referenciaOperacion: crypto.randomUUID() };
const history = { ...period, revisionPeriodo: max, estadoPeriodo: "abierto", versiones: [latest, published] };
const list = readHistory(history, period);
const [selected, origin] = list.versiones;
const administrator = { sujeto: "admin", tenantId: "101", departamentoId: null, institucion: "A",
  rol: "administrador", permisos: ["sesion.consultar", "planes.consultar", "planes.recuperar"] };
const authority = { ...administrator, sujeto: "actor", rol: "autoridad",
  permisos: ["sesion.consultar", "planes.consultar", "planes.aprobar", "planes.publicar"] };
const line = { requerimientoId: "REQ", lineaId: reference, trimestre: 1, revision: 5,
  codigoInsumo: "PAPEL", revisionInsumo: 1, proyectoId: max, fuenteId: null, cantidad: "1",
  precioUnitario: published.total, importe: published.total };
const group = { grupoId: max, trimestre: 1, departamentoId: 11, codigoUnspsc: "14111507", codigoAuxiliar: "211101",
  codigoUnidad: "RES", rubro: "Oficina", moneda: "DOP", importe: line.importe, origenes: [line] };
const snapshot = { ...period, ...published, grupos: [group], duplicados: [], exclusiones: [] };

test("distingue la última candidata de la versión publicada sin perder identificadores ni revisiones", () => {
  const exact = JSON.stringify(history).replace(/"(922337203685477580[67])"/g, "$1");
  const result = readHistory(parseExact(exact), period);
  expect(result.revisionPeriodo).toBe(max);
  expect(result.versiones[0]).toMatchObject({ versionId: latest.versionId, actual: true, publicadaVigente: false });
  expect(result.versiones[1]).toMatchObject({ versionId: "1", actual: false, publicadaVigente: true });
  for (const patch of [{ tenantId: 202 }, { periodoId: 2 }, { versiones: [published] },
    { versiones: [latest, { ...published, publicadaVigente: false }] },
    { versiones: [{ ...latest, revision: 2 }] }, { versiones: [{ ...latest, recuperadaDe: 10, motivo: "Copia" }] }])
    expect(() => readHistory({ ...history, ...patch }, period)).toThrow();
});

test("solo habilita cada transición en su rol, ámbito y estado", () => {
  expect(actionFor(administrator, list, origin)).toBe("Recuperar");
  expect(actionFor(authority, list, origin)).toBeUndefined();
  expect(actionFor(authority, list, selected)).toBe("AprobarVersion");
  for (const patch of [{ rol: "auditor" }, { tenantId: "202" }, { departamentoId: "11" },
    { permisos: ["planes.consultar", "planes.publicar"] }])
    expect(actionFor({ ...authority, ...patch }, list, selected)).toBeUndefined();
  const approved = readHistory({ ...history, versiones: [{ ...latest, estado: "aprobado_autoridad", revision: 2 }] }, period);
  expect(actionFor(authority, approved, approved.versiones[0])).toBe("Publicar");
  expect(actionFor(authority, { ...approved, estadoPeriodo: "suspendido" }, approved.versiones[0])).toBeUndefined();
  expect(() => command(authority, list, selected, "Publicar", "")).toThrow();
  expect(navigation(["planes.consultar"], "#versiones", false, null, "auditor").current?.id).toBe("versiones");
  expect(navigation(["planes.consultar"], "#versiones", false, "11", "director").current).toBeUndefined();
  expect(navigation([], "#versiones", false, null, "autoridad").current).toBeUndefined();
});

test("una recuperación envía la versión actual y exige el mismo corte y los mismos orígenes", () => {
  expect(validateReason("Recuperar", "   ")).toBeTruthy();
  expect(validateReason("AprobarVersion", "📦".repeat(1000))).toBeUndefined();
  expect(validateReason("Publicar", "📦".repeat(1001))).toBeTruthy();
  const request = command(administrator, list, origin, "Recuperar", "  Recuperar el corte  ");
  expect(request.data).toMatchObject({ revisionPeriodo: max, versionActualId: selected.versionId,
    revisionEsperada: "1", motivo: "Recuperar el corte" });
  const source = readSnapshot(snapshot, period);
  const data = { ...snapshot, versionId: max, recuperadaDe: "1", referenciaOperacion: request.data.referenciaOperacion };
  expect(readConfirmation(data, request, "admin", source)).toMatchObject({ versionId: max, revision: "1" });
  for (const patch of [{ grupos: [{ ...group, origenes: [{ ...line, revision: 8 }] }] },
    { exclusiones: [{ requerimiento: "OTRO", revision: 1, estado: "borrador", lineas: 1 }] },
    { duplicados: [{ ...line, repeticiones: 2 }] },
    { recuperadaDe: 3 }, { corte: "2026-12-02T10:03:00Z" }, { versionId: latest.versionId }])
    expect(() => readConfirmation({ ...data, ...patch }, request, "admin", source)).toThrow();
});

test("solo confirma la decisión de la autoridad con la acción y referencia originales", () => {
  const request = command(authority, list, selected, "AprobarVersion", "Conforme");
  const source = readSnapshot({ ...snapshot, ...latest }, period);
  const event = { ...period, ...latest, ...request.data, revision: 2, estadoAnterior: "consolidado",
    estado: "aprobado_autoridad", sujeto: "actor", instante: when };
  expect(readConfirmation(event, request, "actor", source)).toMatchObject({ revision: "2" });
  for (const patch of [{ sujeto: "otro" }, { motivo: null }, { referenciaOperacion: reference }, { revision: 3 },
    { accion: "Publicar" }, { estado: "publicado" }, { versionId: 1 }, { periodoId: 1 }, { total: "0.00" }])
    expect(() => readConfirmation({ ...event, ...patch }, request, "actor", source)).toThrow();
  expect(refused(new ApiError(409, { code: "REVISION_OBSOLETA" }))).toContain("cambiaron");
  expect(refused(new ApiError(503, null))).toBeUndefined();
});

test("normaliza NEL y BOM exteriores antes de validar y de cotejar el recibo", () => {
  const inside = "Corte\u0085en\uFEFFdos partes";
  const pasted = " \u0085\uFEFF\u0085" + inside + "\uFEFF\u0085 ";
  expect(command(administrator, list, origin, "Recuperar", pasted).data.motivo).toBe(inside);
  expect(validateReason("Recuperar", "\u0085")).toBeTruthy();
  expect(validateReason("Recuperar", " \u0085\uFEFF")).toBeTruthy();
  expect(validateReason("AprobarVersion", "\u0085" + "📦".repeat(1000) + "\uFEFF")).toBeUndefined();
  const source = readSnapshot({ ...snapshot, ...latest }, period);
  for (const [input, expected] of [[pasted, inside], ["\u0085", null], ["\uFEFF\u0085 ", null]] as const) {
    const request = command(authority, list, selected, "AprobarVersion", input);
    expect(request.data.motivo).toBe(expected);
    const event = { ...period, ...latest, ...request.data, motivo: expected, revision: 2, estadoAnterior: "consolidado",
      estado: "aprobado_autoridad", sujeto: "actor", instante: when };
    expect(readConfirmation(event, request, "actor", source)).toMatchObject({ revision: "2", motivo: expected });
  }
  expect(readHistory({ ...history, versiones: [{ ...latest, motivo: "\uFEFF" }] }, period)
    .versiones[0].motivo).toBe("\uFEFF");
});

test("conserva cambios de composición por idéntico importe e identifica el trimestre y la revisión", () => {
  const base = { ...period, antes: published, despues: latest, cambioCriterios: false };
  const groups = [{ tipo: "cambio", clave: group, grupoAnteriorId: max, grupoPosteriorId: 3,
    importeAnterior: line.importe, importePosterior: line.importe, cambioProcedencia: true }];
  const source = { tipo: "cambio", antes: line, despues: { ...line, revision: 6, cantidad: "3",
    precioUnitario: "30023997515803.31" }, cambioClave: false, grupoAnteriorId: max, grupoPosteriorId: 3 };
  const diff = { ...base, grupos: groups, origenes: [source] };
  const result = readDifferences(diff, period, origin, selected);
  expect(result.sources[0].before).toMatchObject({ revision: "5", grupoId: max, trimestre: 1 });
  expect(result.sources[0].after).toMatchObject({ revision: "6", grupoId: "3", proyectoId: max });
  for (const patch of [{ periodoId: 5 }, { antes: latest }, { origenes: [source, source] },
    { grupos: [{ ...groups[0], importePosterior: "90071992547409.94" }] },
    { origenes: [{ ...source, despues: { ...line, requerimientoId: "otro" } }] }])
    expect(() => readDifferences({ ...diff, ...patch }, period, origin, selected)).toThrow();
});

test("una recuperación tolera el cambio de rótulos entre despliegues y conserva la comprobación del contenido", () => {
  const request = command(administrator, list, origin, "Recuperar", "Repetir el corte");
  const before = readSnapshot(snapshot, period);
  const receipt = { ...snapshot, versionId: max, recuperadaDe: "1", referenciaOperacion: request.data.referenciaOperacion };
  const labeled = { ...group, departamento: "D1 - Compras", nombreUnidad: "Resma", nombreAuxiliar: "Útiles",
    nombreUnspsc: "Papel", origenes: [
      { ...line, nombreInsumo: "Hoja", proyecto: "PR1 - Equipamiento", fuente: null },
    ] };
  const named = readSnapshot({ ...snapshot, grupos: [labeled] }, period);
  for (const original of [before, named]) {
    for (const candidate of [group, labeled, { ...labeled, nombreUnidad: "Resmas",
      nombreUnspsc: "Papel blanco", nombreAuxiliar: "Oficina", departamento: "D1 - Servicios", origenes: [
      { ...line, nombreInsumo: "Papel blanco", proyecto: "PR1 - Equipos", fuente: null },
    ] }]) {
      expect(readConfirmation({ ...receipt, grupos: [candidate] }, request, "admin", original)).toMatchObject({ versionId: max });
    }
    for (const change of [{ codigoInsumo: "OTRO" }, { revisionInsumo: 3 },
      { precioUnitario: "1.01" }, { cantidad: "2" }, { proyectoId: 123 }, { fuenteId: 456 }]) {
      expect(() => readConfirmation({ ...receipt, grupos: [
        { ...labeled, origenes: [{ ...labeled.origenes[0], ...change }] },
      ] }, request, "admin", original)).toThrow();
    }
  }
});

test("una recuperación permite renombrar el departamento de la exclusión sin alterar la solicitud", () => {
  const request = command(administrator, list, origin, "Recuperar", "Repetir el corte");
  const row = { requerimiento: "OTRO", revision: 1, estado: "borrador", lineas: 1 };
  const original = readSnapshot({ ...snapshot, exclusiones: [row] }, period);
  const receipt = { ...snapshot, versionId: max, recuperadaDe: "1", referenciaOperacion: request.data.referenciaOperacion };
  const recover = (patch: object) => readConfirmation({ ...receipt, exclusiones: [
    { ...row, departamentoId: 11, departamento: "D1 - Compras", ...patch },
  ] }, request, "admin", original);
  expect(recover({})).toMatchObject({ versionId: max });
  for (const patch of [{ revision: 2 }, { estado: "en_revision" }, { requerimiento: "OTRA" }, { lineas: 2 }])
    expect(() => recover(patch)).toThrow();
});
