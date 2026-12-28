import type { User, UserManager } from "oidc-client-ts";
import { createClient, type AccessFailure } from "../api/client";
import { readSession, sameAccess, type Session } from "../api/contract/session";
import { candidate } from "./identity";
import { currentSessionPolicy } from "./session-policy";

const minute = 60_000;
const maximum = 8 * 60 * minute;
const timesKey = "pacc.vigencia";
type Notice = "idle" | "limit" | "failed" | "renewing";
export type Reminder = { reason: Notice; resume: () => void; dismiss: () => void };

export function forgetActivity() {
  try { sessionStorage.removeItem(timesKey); } catch { /* La siguiente entrada reinicia los tiempos. */ }
}

function timing(fresh: boolean) {
  const now = Date.now();
  if (!fresh) {
    const pair = sessionStorage.getItem(timesKey)?.split(",").map(Number);
    if (pair?.length === 2 && pair.every(Number.isSafeInteger) && pair[0] <= pair[1] && pair[1] <= now)
      return { start: pair[0], last: pair[1] };
  }
  return { start: now, last: now };
}

type Options = {
  manager: UserManager; base: string; entry: string; signal: AbortSignal; fresh: boolean;
  session: Session; user: User; reject: (reason: AccessFailure) => void;
  accept: (user: User, name: string) => void; remind: (message?: Reminder) => void;
};

// Cada instancia vive lo mismo que el contexto autorizado. Solo renueva credenciales,
// nunca repite una operación de negocio ni vuelve a montar el formulario.
export function continuity(options: Options) {
  const { signal, manager, reject, remind, session, base, entry, accept } = options;
  const times = timing(options.fresh);
  let user = options.user;
  // Incluso sin renovación se aplica la inactividad. La sesión nunca supera el token en ese modo.
  const renewAccess = currentSessionPolicy.renewAccess;
  const limit = Math.min(times.start + maximum, renewAccess ? Infinity : expiry());
  let timer: number | undefined;
  let pending: Promise<void> | undefined;
  let notice: Notice | undefined;
  let failed = false;
  let dismissedLimit = false;
  let dismissedFailure = false;
  let recorded = 0;
  function persist() {
    try {
      sessionStorage.setItem(timesKey, [times.start, times.last].join(","));
      recorded = times.last;
    } catch { /* Mantener los límites de esta vista aunque se bloquee el almacenamiento. */ }
  }
  function deadline() { return Math.min(times.last + currentSessionPolicy.idleTimeout, limit); }
  function expiry() { return (user.expires_at ?? 0) * 1000; }

  function show(reason?: Notice) {
    if (notice === reason || signal.aborted) return;
    notice = reason;
    remind(reason && { reason, resume, dismiss });
  }
  function resume() {
    if (signal.aborted || notice === "renewing") return;
    const now = Date.now();
    if (now >= deadline()) return reject("expired");
    times.last = now;
    persist();
    failed = false;
    dismissedFailure = false;
    show();
    schedule();
  }
  function dismiss() {
    if (notice === "idle") return resume();
    if (notice === "renewing") return;
    if (notice === "limit") dismissedLimit = true;
    if (notice === "failed") dismissedFailure = true;
    show();
    schedule();
  }
  function activity(event: Event) {
    if (!event.isTrusted || signal.aborted || document.hidden || notice) return;
    const now = Date.now();
    if (now >= deadline()) return reject("expired");
    times.last = now;
    if (event.type === "click" || now - recorded >= 5_000) persist();
    schedule();
  }

  async function renew() {
    try {
      const next = await candidate(manager, user);
      if (signal.aborted) return;
      if (!next || next.expired || !next.expires_at || !next.access_token) throw new Error("Renovación incompleta");
      if (!next.profile.sid || next.profile.sid !== user.profile.sid || next.profile.sub !== session.sujeto) {
        return reject("expired");
      }
      const verify = createClient(base, next.access_token, signal, reject, entry);
      const latest = await verify("sesion", value => readSession(value, next.profile.sub), {
        signal: AbortSignal.timeout(12_000),
      });
      if (signal.aborted) return;
      if (!sameAccess(session, latest)) return reject("forbidden");
      if (Date.now() >= deadline() || next.expired) return reject("expired");
      await manager.storeUser(next);
      if (signal.aborted) return;
      user = next;
      renewAt = renewalTime();
      accept(next, latest.institucion);
      failed = false;
      dismissedFailure = false;
    } catch {
      if (!signal.aborted) failed = true;
    } finally {
      pending = undefined;
      schedule();
    }
  }
  let renewAt = renewalTime();
  function renewalTime() {
    const remaining = expiry() - Date.now();
    return expiry() - Math.min(minute, Math.floor(remaining / 3));
  }

  function schedule() {
    if (signal.aborted) return;
    window.clearTimeout(timer);
    const now = Date.now();
    const end = deadline();
    if (now >= end || (failed && now >= expiry())) return reject("expired");

    if (renewAccess && !pending && !failed && now >= renewAt) pending = renew();
    const warning = now >= end - minute;
    if (pending && now >= expiry()) show("renewing");
    else if (failed && !dismissedFailure) show("failed");
    else if (warning && !(dismissedLimit && end === limit)) show(end === limit ? "limit" : "idle");
    else show();

    const targets = [end];
    if (!warning) targets.push(end - minute);
    if (renewAccess && !failed && !pending) targets.push(renewAt);
    else if (now < expiry()) targets.push(expiry());
    timer = window.setTimeout(schedule, Math.max(1, Math.min(...targets) - now));
  }

  persist();
  for (const name of ["pointerdown", "click", "keydown", "input", "wheel"]) {
    window.addEventListener(name, activity, { signal, passive: true, capture: true });
  }
  // Una recarga oculta el documento anterior. La nueva vista valida el acceso almacenado.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) schedule();
    else persist();
  }, { signal });
  window.addEventListener("focus", schedule, { signal });
  signal.addEventListener("abort", () => window.clearTimeout(timer), { once: true });
  schedule();
  return async () => {
    signal.throwIfAborted();
    schedule();
    if (pending) await pending;
    signal.throwIfAborted();
    if (Date.now() >= deadline() || Date.now() >= expiry()) {
      reject("expired");
      throw new Error("Sesión vencida");
    }
    return user.access_token;
  };
}
