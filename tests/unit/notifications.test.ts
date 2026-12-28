import { expect, test } from "vitest";
import { navigation } from "../../src/app/routes/protected";
import { readDelivery, readInbox, readNotice } from "../../src/features/notifications/api/notices";
import { parseExact } from "../../src/shared/api/contract/numbers";

const sample = {
  id: "9223372036854775807", accion: "AprobarArea", requerimientoId: "req-101", revision: 4,
  creado: "2026-12-01T13:52:02Z", leido: null, estadoCorreo: "agotado", intentos: 3,
  enlace: "/api/v1/requerimientos/req-101/cronologia",
};

test("el ámbito de los avisos coincide con el rol y los permisos del API", () => {
  const read = ["requerimientos.consultar"];
  const both = [...read, "aprobaciones.consultar"];
  const can = (role: string, dept: string | null, perms = both) =>
    navigation(perms, "#avisos", false, dept, role).current?.id === "avisos";
  expect(can("planificador", "11", read)).toBe(true);
  expect(can("director", "11")).toBe(true);
  expect(can("presupuesto", null)).toBe(true);
  expect(can("director", "11", read)).toBe(false);
  expect(can("presupuesto", "11")).toBe(false);
  expect(can("auditor", null)).toBe(false);
  expect(can("planificador", null)).toBe(false);
  expect(navigation(both, "#avisos", true, "11", "director").current).toBeUndefined();
});

test("el enlace se limita a la cronología del requerimiento recibido", () => {
  for (const enlace of ["https://example.invalid", "/api/v1/requerimientos/otra/cronologia",
    sample.enlace + "?tenantId=202", sample.enlace + "/.."])
    expect(() => readNotice({ ...sample, enlace })).toThrow();
  expect(() => readNotice({ ...sample, requerimientoId: "..", enlace: "/api/v1/requerimientos/../cronologia" })).toThrow();
  expect(() => readNotice({ ...sample, intentos: 4 })).toThrow();
  expect(() => readNotice({ ...sample, estadoCorreo: "entregado" })).toThrow();
});

test("solo se confirma una lectura del mismo evento y con fecha", () => {
  const original = readNotice(sample);
  const marked = { ...sample, leido: "2026-12-01T13:53:00Z" };
  expect(readNotice(marked, original, true).leido).toBe(marked.leido);
  for (const invalid of [sample, { ...marked, id: 2 }, { ...marked, revision: 3 },
    { ...marked, accion: "Rechazar" }, { ...marked, leido: "inválido" }])
    expect(() => readNotice(invalid, original, true)).toThrow();
});

test("se conserva int64 y se rechazan páginas repetidas, fuera de orden o con cursor incorrecto", () => {
  const avisos = Array.from({ length: 10 }, (_, i) => ({ ...sample, id: String(BigInt(sample.id) - BigInt(i)) }));
  const siguiente = avisos[9].id;
  const raw = JSON.stringify({ noLeidos: 18, avisos, siguiente }).replace(/"(\d+)"/g, "$1");
  const page = readInbox(parseExact(raw));
  expect(page.noLeidos).toBe(18);
  expect(page.siguiente).toBe(siguiente);
  expect(page.avisos[0].id).toBe(sample.id);
  expect(() => readInbox({ noLeidos: 18, avisos, siguiente }, sample.id)).toThrow();
  expect(() => readInbox({ noLeidos: 18, avisos, siguiente: "19" })).toThrow();
  expect(() => readInbox({ noLeidos: 0, avisos: [sample, sample], siguiente: null })).toThrow();
  expect(() => readInbox({ noLeidos: 0, avisos: avisos.reverse(), siguiente: null })).toThrow();
  expect(readInbox({ noLeidos: 0, avisos: [], siguiente: null }).avisos).toHaveLength(0);
});

test("la gestión separa las solicitudes sin asignar de los correos y rechaza totales inválidos", () => {
  const counts = { sinAsignar: 1, pendientes: 2, fallidos: 0 };
  expect(readDelivery(counts)).toEqual(counts);
  expect(readDelivery({ sinAsignar: "1", pendientes: "2", fallidos: "0" })).toEqual(counts);
  expect(readInbox({ avisos: [], siguiente: null, noLeidos: "1" }).noLeidos).toBe(1);
  for (const n of [-1, 1.5, null, undefined, "01", "-1", "2147483648", 2147483648]) {
    expect(() => readDelivery({ ...counts, pendientes: n })).toThrow();
    expect(() => readInbox({ avisos: [], siguiente: null, noLeidos: n })).toThrow();
  }
});
