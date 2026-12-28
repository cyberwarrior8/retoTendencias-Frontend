import { afterEach, expect, it, vi } from "vitest";
import { navigation } from "../../src/app/routes/protected";
import { ApiError, createClient } from "../../src/shared/api/client";
import { organization, readNode, type Kind, type OrgNode } from "../../src/features/administration/api/organization";
import { conflict, directory, draft, validate } from "../../src/features/administration/model/organization";

function node(nodoId: string, tipo: Kind, padreId: string | null, activa = true): OrgNode {
  return {
    nodoId, tipo, padreId, activa, codigo: "N" + nodoId, nombre: "Nivel " + nodoId,
    responsableId: null, responsableNombre: null, revision: "1",
  };
}

const root = node("1", "direccion", null);
const dept = node("2", "departamento", "1");
const unit = node("3", "unidad", "2");
const former = { ...unit, nodoId: "4", activa: false };
const other = node("5", "departamento", "1");
const center = node("6", "centro_costo", "3");
const area = node("7", "area", "3");
const branch = node("8", "direccion", null);
const extra = node("9", "departamento", "8");
const staff = ["2", "5", "9"].map(id => ({ nombre: "Persona", usuarioId: id, departamentoId: id }));
const tree = directory([root, dept, unit, former, other, center, area, branch, extra], staff);
afterEach(() => vi.unstubAllGlobals());

it("exige permiso de organización y alcance de toda la institución", () => {
  const allowed = ["organizacion.administrar"];
  expect(navigation(allowed, "#organizacion").current?.id).toBe("organizacion");
  expect(navigation(allowed, "#organizacion", true).current).toBeUndefined();
  expect(navigation(allowed, "#organizacion", false, "2").current).toBeUndefined();
  expect(navigation(["usuarios.administrar"], "#organizacion").current).toBeUndefined();
});

it("separa versiones por ID y excluye niveles cerrados de las relaciones nuevas", () => {
  expect(tree.byId.get(former.nodoId)).toBe(former);
  expect(tree.byId.get(unit.nodoId)).toBe(unit);
  expect(tree.parents("area")).toEqual([unit]);
  expect(tree.path(center)).toEqual([root, dept, unit, center]);
  expect(validate(draft(null, former), tree, null)?.field).toBe("codigo");
  expect(validate({ ...draft(center, null), padreId: "4" }, tree, center)?.field).toBe("padreId");
});

it("limita las asignaciones a departamentos vigentes que pertenecen al nivel seleccionado", () => {
  expect(tree.managers(root, root)).toEqual(staff.slice(0, 2));
  for (const record of [dept, unit, center, area])
    expect(tree.managers(record, record)).toEqual([staff[0]]);
  expect(tree.managers(draft(null, root), null)).toEqual([]);
  expect(tree.managers(draft(null, null), null)).toEqual([]);
  const moved = { ...unit, padreId: "5", responsableId: "2" };
  expect(tree.managers(moved, unit)).toEqual([staff[1]]);
  expect(validate(moved, tree, unit)?.field).toBe("responsableId");
  expect(validate({ ...moved, responsableId: null }, tree, unit)).toBeUndefined();
});

it("rechaza versiones incoherentes, duplicados, padres ausentes e IDs imprecisos", () => {
  expect(() => directory([root, root], [])).toThrow();
  expect(() => directory([unit], [])).toThrow();
  expect(() => directory([root, dept, former, { ...area, padreId: "4" }], [])).toThrow();
  expect(() => directory([root, { ...unit, padreId: root.nodoId }], [])).toThrow();
  expect(() => readNode({ ...unit, responsableId: "1" })).toThrow();
  expect(() => readNode({ ...unit, nodoId: 9007199254740992 })).toThrow();
});

it("distingue el conflicto de un hijo de un responsable inválido en el formulario", () => {
  const child = conflict(new ApiError(409, { code: "RESPONSABLE_SUBORDINADO" }));
  expect(child.message).toContain("centro de costo");
  expect(child.field).toBeUndefined();
  expect(conflict(new ApiError(422, { code: "RESPONSABLE_NO_DISPONIBLE" })).field).toBe("responsableId");
  expect(conflict(new ApiError(409, { code: "REVISION_OBSOLETA" })).reload).toBe(true);
  expect(conflict(new Error()).reload).toBe(true);
});

it("respeta int64, los dos nulos explícitos y la revisión al modificar o cerrar", async () => {
  const api = createClient("https://example.invalid/api/v1", "demo", new AbortController().signal, vi.fn());
  const service = organization(api, new AbortController().signal);
  const source = JSON.stringify(root).replace('"nodoId":"1"', '"nodoId":9007199254740993');
  const fetch = vi.fn()
    .mockResolvedValueOnce(new Response(source))
    .mockResolvedValueOnce(new Response(source))
    .mockResolvedValueOnce(new Response(source.replace('"activa":true', '"activa":false')));
  vi.stubGlobal("fetch", fetch);
  const input = draft(root, null);
  const record = await service.save(null, input);
  expect(record.nodoId).toBe("9007199254740993");
  await service.save(record, input);
  await service.close(record);
  const requests = fetch.mock.calls.map(([url, init]) => [url.pathname, init.method, JSON.parse(init.body)]);
  expect(requests).toEqual([
    ["/api/v1/organizacion", "POST", { ...input, responsableId: null, padreId: null }],
    ["/api/v1/organizacion/9007199254740993", "PUT", { ...input, revisionEsperada: "1" }],
    ["/api/v1/organizacion/9007199254740993/estado", "PUT", { activa: false, revisionEsperada: "1" }],
  ]);
});

it("no resuelve un código numérico como el ID de otra unidad ni confunde versiones históricas", () => {
  const a = { ...dept, codigo: "D1", nombre: "Compras" };
  const b = { ...other, codigo: "2", nombre: "Servicios" };
  const c = { ...extra, codigo: "9", nombre: "2" };
  const alias = { ...former, nodoId: "10" };
  const data = directory([root, branch, a, b, c, former, alias], []);
  expect(data.search(" 2 ")).toEqual([a, b, c]);
  expect(data.search("9")).toEqual([c]);
  expect(data.search("compR")).toEqual([a]);
  expect(data.search("D1")).toEqual([a]);
  expect(data.search("N3")).toEqual([former, alias]);
  expect(data.search("  ")).toEqual([]);
  expect(data.title(a)).toBe("Compras");
  expect(data.title(former)).toBe("Nivel 3 (ID 4)");
  expect(data.title(alias)).toBe("Nivel 3 (ID 10)");
});

it("aclara los niveles que coinciden en pantalla y los encuentra con su nombre visible", () => {
  const a = { ...former, nombre: "Atención Local" };
  const b = { ...former, nombre: "Atencio\u0301n  Local", nodoId: "10" };
  const data = directory([root, branch, dept, a, b], []);
  expect(data.search("ATENCIÓN LOCAL")).toEqual([a, b]);
  expect(data.title(a)).toBe("Atención Local (ID 4)");
  expect(data.title(b)).toBe(b.nombre + " (ID 10)");
});
