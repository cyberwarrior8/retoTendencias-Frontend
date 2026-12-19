import { afterEach, expect, it, vi } from "vitest";
import { destination, navigation } from "../../src/app/routes/protected";
import { createClient } from "../../src/shared/api/client";
import { readSession } from "../../src/shared/api/contract/session";

const principal = {
  sujeto: "a", tenantId: 101, institucion: "A", departamentoId: 11,
  rol: "planificador", permisos: ["sesion.consultar", "requerimientos.consultar"],
};
const base = "https://pacc.example.invalid/api/v1";
afterEach(() => vi.unstubAllGlobals());

it("valida la sesión y rechaza identificadores que perdieron precisión", () => {
  expect(readSession(principal, "a")).toMatchObject({ tenantId: "101", departamentoId: "11" });
  expect(readSession({ ...principal, departamentoId: null }, "a").departamentoId).toBeNull();
  expect(() => readSession(principal, "b")).toThrow();
  for (const bad of [0, -1, "", false, undefined, Number.MAX_SAFE_INTEGER + 1])
    expect(() => readSession({ ...principal, tenantId: bad }, "a")).toThrow();
  expect(() => readSession({ ...principal, permisos: [] }, "a")).toThrow();
});

it("solo la cuenta de plataforma usa el registro sin ámbito institucional", () => {
  const platform = {
    ...principal, tenantId: 0, departamentoId: null, rol: "plataforma",
    permisos: [...principal.permisos, "instituciones.plataforma", "instituciones.consultar"],
  };
  const session = readSession(platform, "a");
  expect(session.tenantId).toBe("0");
  expect(navigation(session.permisos, "#instituciones", true).current).toBeDefined();
  expect(navigation(session.permisos, "#requerimientos", true).current).toBeUndefined();
  expect(() => readSession({ ...platform, rol: "administrador" }, "a")).toThrow();
  expect(() => readSession({ ...platform, permisos: principal.permisos }, "a")).toThrow();
  expect(() => readSession({ ...platform, departamentoId: 11 }, "a")).toThrow();
});

it("solo restaura destinos internos y exige permisos específicos", () => {
  expect(destination("https://otro.invalid")).toBe("#inicio");
  expect(destination("#requerimientos")).toBe("#requerimientos");
  expect(navigation(principal.permisos, "#requerimientos").current).toBeDefined();
  expect(navigation(principal.permisos, "#instituciones").current).toBeUndefined();
  expect(navigation([], "#inicio").menu).toEqual([]);
});

it.each([401, 403])("un cambio denegado con %i no confirma guardado", async status => {
  const deny = vi.fn();
  const saved = vi.fn();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status })));
  const request = createClient(base, "demo", new AbortController().signal, deny);
  await expect(request("requerimientos", saved, { method: "POST" })).rejects.toMatchObject({ status });
  expect(saved).not.toHaveBeenCalled();
  expect(deny).toHaveBeenCalledWith(status === 401 ? "expired" : "forbidden");
});

it.each([200, 401])("descarta una respuesta tardía %i de A sin afectar a B", async status => {
  const a = new AbortController();
  const deny = vi.fn();
  let complete!: (response: Response) => void;
  const delayed = new Promise<Response>((resolve) => { complete = resolve; });
  vi.stubGlobal("fetch", vi.fn().mockReturnValueOnce(delayed)
    .mockResolvedValueOnce(Response.json("B")));
  const show = vi.fn((value: unknown) => value);
  const pending = createClient(base, "A", a.signal, deny)("sesion", show);
  a.abort();
  const requestB = createClient(base, "B", new AbortController().signal, deny);
  expect(await requestB("sesion", show)).toEqual("B");
  complete(Response.json("A", { status }));
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(show).toHaveBeenCalledExactlyOnceWith("B");
  expect(deny).not.toHaveBeenCalled();
});

it("el vencimiento durante una escritura descarta incluso un 200 posterior", async () => {
  const session = new AbortController();
  let finish!: () => void;
  const response = new Promise<Response>((resolve) => {
    finish = () => resolve(Response.json({ ok: true }));
  });
  vi.stubGlobal("fetch", vi.fn().mockReturnValue(response));
  const saved = vi.fn();
  const request = createClient(base, "demo", session.signal, vi.fn());
  const result = request("requerimientos", saved, { method: "POST", signal: new AbortController().signal });
  session.abort();
  finish();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  expect(saved).not.toHaveBeenCalled();
});

it("rechaza peticiones fuera de la API configurada", async () => {
  const send = vi.fn();
  vi.stubGlobal("fetch", send);
  const request = createClient(base, "demo", new AbortController().signal, vi.fn());
  for (const destination of ["/otra", "../otra", "https://otra.invalid"])
    await expect(request(destination, vi.fn())).rejects.toThrow("Destino");
  expect(send).not.toHaveBeenCalled();
});
