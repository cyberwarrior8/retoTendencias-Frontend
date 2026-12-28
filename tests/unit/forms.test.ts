import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { forgetForms, openForms } from "../../src/shared/auth/forms";

const session = { tenantId: "11", sujeto: "prueba", rol: "planificador", departamentoId: "7",
  institucion: "Ejemplo", permisos: ["a", "b"] };
const identity = { iss: "proveedor", sid: "sesion-prueba" };
const values = { cantidad: "7.", texto: "Sin terminar" };
let stored: string | undefined;
const storage = {
  getItem: () => stored ?? null,
  setItem: (_: string, data: string) => { stored = data; },
  removeItem: () => { stored = undefined; },
};
const open = (signal = new AbortController().signal) => openForms(session, identity, signal);

beforeEach(() => {
  stored = undefined;
  vi.stubGlobal("sessionStorage", storage);
});
afterEach(() => vi.unstubAllGlobals());

it("solo recupera la operación, el registro y la revisión que se pausaron", async () => {
  const scope = new AbortController();
  const draft = await open(scope.signal);
  expect(draft.save("crear", "1", values)).toBe(true);
  expect(draft.save("editar/11", "2", { nombre: "Otra copia" })).toBe(true);
  expect(stored).not.toContain(identity.sid);
  expect(stored).not.toContain(session.sujeto);
  scope.abort();
  expect(draft.save("crear", "1", { texto: "tarde" })).toBe(false);
  expect(draft.read("crear", "1")).toBeUndefined();
  const restored = await openForms({ ...session, permisos: ["b", "a"], institucion: "Cambio de nombre" },
    identity, new AbortController().signal);
  expect(restored.read("crear", "1")).toEqual(values);
  expect(restored.read("crear", "2")).toBeUndefined();
  expect(restored.read("editar/12", "2")).toBeUndefined();
  restored.forget("crear", "1");
  const next = await open();
  expect(next.read("crear", "1")).toBeUndefined();
  expect(next.read("editar/11", "2")).toEqual({ nombre: "Otra copia" });
  forgetForms();
  expect(stored).toBeUndefined();
});

it("descarta las copias al cambiar de titular, sesión o ámbito", async () => {
  for (const [who, provider] of [
    [{ sujeto: "otra" }, {}], [{ tenantId: "22" }, {}], [{ departamentoId: "9" }, {}],
    [{ rol: "auditor" }, {}], [{ permisos: ["a"] }, {}], [{}, { sid: "otra" }], [{}, { iss: "otro" }],
  ] as const) {
    (await open()).save("crear", "", values);
    const other = await openForms({ ...session, ...who }, { ...identity, ...provider }, new AbortController().signal);
    expect(other.read("crear", "")).toBeUndefined();
    expect(stored).toBeUndefined();
  }
});

it("ignora copias dañadas y conserva la anterior cuando se agota el espacio", async () => {
  stored = "{";
  const draft = await open();
  expect(draft.read("crear", "")).toBeUndefined();
  draft.save("crear", "", values);
  const record = JSON.parse(stored!);
  record.items.crear.values.texto = { clave: 1 };
  stored = JSON.stringify(record);
  expect((await open()).read("crear", "")).toBeUndefined();
  draft.save("crear", "", values);
  vi.stubGlobal("sessionStorage", { ...storage, setItem() { throw new Error("Cuota"); } });
  expect(draft.save("crear", "", { texto: "nuevo" })).toBe(false);
  expect((await open()).read("crear", "")).toEqual(values);
});

it("recuerda el último ejercicio sin mezclar propuestas entre años", async () => {
  const draft = await open();
  const first = JSON.stringify(["periodo", "1"]), second = JSON.stringify(["periodo", "2"]);
  draft.save(first, "", { ejercicioId: "1", desde: "2026-01-01" });
  draft.save(second, "", { ejercicioId: "2", desde: "2027-01-01" });
  draft.save(first, "", { ejercicioId: "1", desde: "2026-01-02" });
  const next = await open();
  expect(next.recent('["periodo",')?.ejercicioId).toBe("1");
  expect(next.read(second, "")?.desde).toBe("2027-01-01");
});
