import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { User, UserManager } from "oidc-client-ts";
import { candidate } from "../../src/shared/auth/identity";
import { sameAccess } from "../../src/shared/api/contract/session";
import { continuity, type Reminder } from "../../src/shared/auth/continuity";
import { createClient } from "../../src/shared/api/client";
import { sessionPolicy } from "../../src/shared/auth/session-policy";

vi.mock("../../src/shared/auth/identity", () => ({ candidate: vi.fn() }));
const base = "https://pacc.example.invalid/api/v1";
const session = {
  sujeto: "admin-a", tenantId: "101", departamentoId: "11", rol: "administrador",
  institucion: "A", permisos: ["sesion.consultar", "instituciones.consultar"],
};
const second = 1000;
const now = Date.UTC(2026, 11, 28);
const hours = 3600 * second;
const user = (token: string) => ({
  profile: { sub: session.sujeto, sid: "ejemplo" }, access_token: token, expires_at: Date.now() / second + 240,
}) as User;

beforeEach(() => {
  vi.useFakeTimers({ now });
  vi.stubGlobal("window", Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.stubGlobal("document", new EventTarget());
  vi.stubGlobal("sessionStorage", { getItem: vi.fn(), setItem: vi.fn() });
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ...session, tenantId: 101, departamentoId: 11 })));
  vi.mocked(candidate).mockImplementation(async () => user("renovada"));
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

function start(fresh = true, seconds = 240) {
  const controller = new AbortController();
  const reject = vi.fn(() => controller.abort());
  const accept = vi.fn();
  const remind = vi.fn<(event?: Reminder) => void>();
  const storeUser = vi.fn();
  const token = continuity({
    base, session, user: { ...user("inicial"), expires_at: Date.now() / 1000 + seconds } as User, signal: controller.signal, entry: "institucion.A",
    manager: { storeUser } as unknown as UserManager, fresh, reject, accept, remind,
  });
  return { token, controller, reject, accept, remind, storeUser };
}

it("conserva el ámbito solo si coincide el conjunto de permisos y el perfil completo", () => {
  expect(sameAccess(session, { ...session, permisos: [...session.permisos].reverse() })).toBe(true);
  expect(sameAccess(session, { ...session, institucion: "Nuevo nombre" })).toBe(true);
  for (const change of [{ sujeto: "b" }, { tenantId: "202" }, { rol: "otro" }, { departamentoId: "22" },
    { permisos: ["sesion.consultar"] }, { permisos: ["sesion.consultar", "otro"] }])
    expect(sameAccess(session, { ...session, ...change })).toBe(false);
});

it("dos operaciones que coinciden con una renovación esperan a una única comprobación", async () => {
  const { token, accept, storeUser } = start();
  vi.setSystemTime(now + 241 * second);
  expect(await Promise.all([token(), token()])).toEqual(["renovada", "renovada"]);
  expect(candidate).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledTimes(1);
  const init = vi.mocked(fetch).mock.calls[0][1]!;
  expect(new Headers(init.headers).get("X-Pacc-Entrada")).toBe("institucion.A");
  expect(accept).toHaveBeenCalledOnce();
  expect(storeUser).toHaveBeenCalledOnce();
});

it("el usuario que pierde permisos no puede despachar una escritura en espera", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ ...session, tenantId: 101, departamentoId: 11,
    permisos: ["sesion.consultar"] }));
  const { token, reject, controller, storeUser } = start();
  const api = createClient(base, token, controller.signal, reject);
  vi.setSystemTime(now + 241 * second);
  await expect(api("organizacion", () => null, { method: "POST" })).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(reject).toHaveBeenCalledWith("forbidden");
  expect(storeUser).not.toHaveBeenCalled();
});

it("la duración máxima atraviesa una recarga y no se amplía al volver al formulario", async () => {
  vi.mocked(sessionStorage.getItem).mockReturnValue([now - 8 * hours + 70 * second, now].join(","));
  const { remind, reject } = start(false);
  await vi.advanceTimersByTimeAsync(10 * second);
  const message = remind.mock.lastCall![0]!;
  expect(message.reason).toBe("limit");
  message.dismiss();
  await vi.advanceTimersByTimeAsync(60 * second);
  expect(reject).toHaveBeenCalledWith("expired");
  expect(candidate).not.toHaveBeenCalled();
});

it("permite reintentar una renovación fallida mientras el acceso anterior sea válido", async () => {
  vi.mocked(candidate).mockRejectedValueOnce(new Error("sin conexión"));
  const { token, remind } = start();
  await vi.advanceTimersByTimeAsync(181 * second);
  const warning = remind.mock.lastCall![0]!;
  expect(warning.reason).toBe("failed");
  warning.resume();
  expect(await token()).toBe("renovada");
  expect(candidate).toHaveBeenCalledTimes(2);
});

it("al volver después del límite de inactividad se cierra antes de renovar", async () => {
  const { token, reject } = start();
  vi.setSystemTime(now + 10 * 60 * second);
  expect(await token()).toBe("renovada");
  expect(reject).not.toHaveBeenCalled();
  vi.setSystemTime(now + 15 * 60 * second);
  await expect(token()).rejects.toThrow();
  expect(reject).toHaveBeenCalledWith("expired");
  expect(candidate).toHaveBeenCalledOnce();
});

it("cerrar el aviso de jornada permite reintentar un fallo de renovación posterior", async () => {
  vi.mocked(sessionStorage.getItem).mockReturnValue([now - 8 * hours + 70 * second, now].join(","));
  vi.mocked(candidate).mockRejectedValueOnce(new Error("sin red"));
  const { remind, reject } = start(false, 45);
  await vi.advanceTimersByTimeAsync(10 * second);
  const limit = remind.mock.lastCall![0]!;
  expect(limit.reason).toBe("limit");
  limit.dismiss();
  await vi.advanceTimersByTimeAsync(20 * second);
  expect(remind.mock.lastCall![0]?.reason).toBe("failed");
  await vi.advanceTimersByTimeAsync(15 * second);
  expect(reject).toHaveBeenCalledWith("expired");
});

it("una renovación correcta no vuelve a presentar el aviso de jornada ya leído", async () => {
  vi.mocked(sessionStorage.getItem).mockReturnValue([now - 8 * hours + 70 * second, now].join(","));
  const { remind, accept } = start(false, 75);
  await vi.advanceTimersByTimeAsync(10 * second);
  remind.mock.lastCall![0]!.dismiss();
  await vi.advanceTimersByTimeAsync(40 * second);
  expect(accept).toHaveBeenCalledOnce();
  expect(remind.mock.calls.filter(([n]) => n?.reason === "limit")).toHaveLength(1);
});

it("limita la inactividad a quince minutos con renovación optativa en producción", () => {
  expect(sessionPolicy(true, "development")).toEqual({ renewAccess: true, idleTimeout: 15 * 60 * second });
  expect(sessionPolicy(false, "ensayo")).toEqual({ renewAccess: true, idleTimeout: 15 * 60 * second });
  expect(sessionPolicy(false, "ensayo", "false").renewAccess).toBe(false);
  expect(sessionPolicy(false, "production")).toEqual({ renewAccess: false, idleTimeout: 15 * 60 * second });
  expect(sessionPolicy(false, "production", "1").renewAccess).toBe(false);
  expect(sessionPolicy(false, "production", "true")).toEqual({ renewAccess: true, idleTimeout: 15 * 60 * second });
});
