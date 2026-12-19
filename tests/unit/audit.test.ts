import { expect, it } from "vitest";
import { navigation } from "../../src/app/routes/protected";
import { auditor, readPage } from "../../src/features/audit/api/audit";
import { initial, instant, query, validate } from "../../src/features/audit/model/filters";
import { changed, snapshot } from "../../src/features/audit/model/visibility";
import { parseExact } from "../../src/shared/api/contract/numbers";

const desde = "2026-03-31T23:59:59.123456-04:00";
const hasta = "2026-04-01T05:59:59.123457+02:00";
const filters = { ...initial, desde, hasta, actor: "sujeto-A", accion: "AprobarArea", limite: "1" };
const row = { eventoId: 2, revision: 4, instante: "2026-04-01T03:59:59.123456Z", accion: filters.accion,
  actor: filters.actor, entidad: "requerimiento", clave: "id-7", correlacion: "traza", anterior: null, posterior: null };
const grant = { sujeto: "lector", tenantId: "101", institucion: "A", departamentoId: null,
  rol: "auditor", permisos: ["sesion.consultar", "auditoria.consultar"] };

it("muestra el rol y el estado de compras sin abrir la lista a valores arbitrarios", () => {
  const valores = { rol: "compras", estado: "iniciado" };
  expect(snapshot({ valores, hayCamposRestringidos: false })).toEqual({ valores, hayCamposRestringidos: false });
  expect(snapshot({ valores: { rol: "compras-extra", estado: "otro" }, hayCamposRestringidos: false }))
    .toEqual({ valores: {}, hayCamposRestringidos: true });
});

it("exige rol, permiso e institución tanto en el menú como al entrar por enlace directo", () => {
  for (const session of [grant, { ...grant, departamentoId: "5" }, { ...grant, tenantId: "0" },
    { ...grant, rol: "administrador" }, { ...grant, permisos: ["sesion.consultar"] }]) {
    expect(auditor(session)).toBe(session === grant);
    const nav = navigation(session.permisos, "#auditoria", session.tenantId === "0", session.departamentoId, session.rol);
    expect(nav.current?.id).toEqual(session === grant ? "auditoria" : undefined);
    expect(nav.menu.some(item => item.id === "auditoria")).toBe(session === grant);
  }
});

it("compara microsegundos en UTC incluso antes de 1970 y en los extremos del calendario", () => {
  expect(instant(desde)?.utc).toBe("2026-04-01 03:59:59.123456 UTC");
  expect(instant(hasta)!.micros - instant(desde)!.micros).toBe(1n);
  expect(instant("1969-12-31T23:59:59.999999Z")?.micros).toBe(-1n);
  expect(instant("2024-02-29T00:00:00.1+14:00")?.utc).toBe("2024-02-28 10:00:00.100000 UTC");
  expect(instant("0001-01-01T00:00:00.000001Z")).toBeDefined();
  expect(instant("9999-12-31T23:59:59.999999Z")).toBeDefined();
  for (const text of ["2026-02-29T00:00:00Z", "2026-04-31T00:00:00Z", "2026-03-01T24:00:00Z",
    "0001-01-01T00:00:00Z", "0001-01-01T00:00:00+00:30", "9999-12-31T23:59:59-00:01",
    "2026-08-01T10:00:00.1234567Z", "2026-08-01T10:00:00", "2026-08-01T10:00:00-14:01",
    "2026-08-01T10:00:00+01:60"]) expect(instant(text)).toBeUndefined();
  expect(validate({ ...filters, hasta: row.instante })?.field).toBe("hasta");
  expect(validate({ ...filters, desde: hasta, hasta: desde })?.field).toBe("hasta");
});

it("conserva signo de zona, actor, acción y cursor sin incluir la institución", () => {
  expect(query(initial)).toBe("auditoria?limite=25");
  const url = new URL(query({ ...filters, actor: " sujeto-A " }, "X+Y="), "https://example.invalid/");
  expect(Object.fromEntries(url.searchParams)).toEqual({ ...filters, cursor: "X+Y=" });
  expect(url.search).toContain("%2B02%3A00");
  expect(validate({ ...initial, actor: "X".repeat(255), limite: "100" })).toBeUndefined();
  for (const actor of ["X".repeat(256), "a\tb", "   "]) expect(validate({ ...initial, actor })?.field).toBe("actor");
  expect(validate({ ...initial, accion: "a\u007fb" })?.field).toBe("accion");
  for (const limite of ["", "0", "101", "1e1", "2.5", "+1"]) expect(() => query({ ...initial, limite })).toThrow();
});

it("conserva enteros de 64 bits y comprueba empates entre páginas", () => {
  const raw = JSON.stringify({ eventos: [row], siguiente: "c1" })
    .replace('"eventoId":2', '"eventoId":9223372036854775807').replace('"revision":4', '"revision":9007199254740993');
  const first = readPage(parseExact(raw), filters);
  expect(first.rows[0]).toMatchObject({ eventoId: "9223372036854775807", revision: "9007199254740993" });
  const second = readPage(parseExact(raw.replace("5807", "5806").replace("c1", "c2")), filters, first);
  expect(second.rows[0].eventoId).toBe("9223372036854775806");
  expect(() => readPage(parseExact(raw), filters, second)).toThrow();
  expect(() => readPage({ eventos: [row], siguiente: "c1" }, filters, first)).toThrow();
  expect(() => readPage({ eventos: [], siguiente: "c3" }, filters)).toThrow();
  expect(() => readPage({ eventos: [row, row], siguiente: null }, initial)).toThrow();
});

it("no admite eventos ajenos al intervalo, a la búsqueda o a los identificadores técnicos", () => {
  for (const patch of [{ instante: hasta }, { instante: "2026-04-01T03:59:59.123455Z" }, { actor: "otro" },
    { accion: "Otra" }, { clave: "correo@example.invalid" }, { correlacion: "texto libre" }, { revision: 0 }])
    expect(() => readPage({ eventos: [{ ...row, ...patch }], siguiente: null }, filters)).toThrow();
  const data = readPage({ eventos: [{ ...row, actor: "[restringido]" }], siguiente: null }, initial);
  expect(data.rows[0].actor).toBe("[restringido]");
});

it("distingue la ausencia, el nulo, los campos restringidos y los cambios de valores exactos", () => {
  const before = snapshot({ valores: { estado: "en_revision", montoAnual: "99999999999999.99", revision: "3" },
    hayCamposRestringidos: false });
  const after = snapshot({ valores: { estado: "aprobado_area", montoAnual: "99999999999999.99", revision: "4",
    fuenteId: null, motivo: "reservado", parametros: {}, activo: "1", moneda: "abc", rol: ["auditor"] },
    hayCamposRestringidos: false });
  expect(snapshot(null)).toBeNull();
  expect(after).toEqual({ valores: { estado: "aprobado_area", montoAnual: "99999999999999.99", revision: "4",
    fuenteId: null }, hayCamposRestringidos: true });
  expect(changed(before, after)).toEqual(["estado", "revision", "fuenteId"]);
  const hidden = snapshot({ valores: {}, hayCamposRestringidos: true });
  expect(hidden?.hayCamposRestringidos).toBe(true);
  expect(changed(null, hidden)).toEqual([]);
  expect(() => snapshot({ valores: [] })).toThrow();
});
