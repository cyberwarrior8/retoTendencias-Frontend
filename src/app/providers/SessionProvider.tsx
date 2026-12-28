import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { User, UserManager } from "oidc-client-ts";
import { ApiError, createClient, type AccessFailure } from "../../shared/api/client";
import { readSession } from "../../shared/api/contract/session";
import type { PortalAccess } from "../../shared/auth/context";
import { applyTheme, currentTheme, entryKey as themeKey, readTheme } from "../../shared/theme/preference";
import { explicitEntry, forgetReturn, readReturn, rememberReturn } from "../../shared/auth/entry";
import { clearExit, confirmExit, followExit, pendingExit, rememberExit, ticket, type Entry, type Ticket } from "../../shared/auth/logout";
import { continuity, forgetActivity, type Reminder } from "../../shared/auth/continuity";
import { forgetForms, openForms, type FormStore } from "../../shared/auth/forms";
import { FormProvider } from "../../shared/ui/FormDraft";
import { Dialog } from "../../shared/ui";
import { Access } from "../../features/auth";
import { destination } from "../routes/protected";
import { forgetSelection, savedSelection } from "../../shared/auth/reportSelection";

const Portal = lazy(() => import("../layouts/Portal")
  .then(module => ({ default: module.Portal }))
  .catch(() => ({ default: () => <main className="notice">
    <p role="alert">No se pudo descargar el área de trabajo. Revisa la conexión.</p>
    <button type="button" onClick={() => location.reload()}>Volver a cargar</button>
  </main> })));

const entryKey = "pacc.entrada";
// Marca de rechazo sin datos de cuenta. Acompaña a la pestaña entre rutas del mismo origen.
const pendingClose = "|pacc:pendiente-de-cierre";

function finishClose() {
  if (window.name.endsWith(pendingClose)) window.name = window.name.slice(0, -pendingClose.length);
}

function clearTab() {
  forgetForms();
  forgetActivity();
  forgetSelection();
  try {
    sessionStorage.removeItem(entryKey);
  } catch {
    try {
      sessionStorage.setItem(entryKey, "");
    } catch {
      if (!window.name.endsWith(pendingClose)) window.name += pendingClose;
    }
  }
}

type Status = "closeExpired" | "closing" | "closeFailed" | "loading" | "anonymous" | "failed" | AccessFailure;
type Props = { manager: UserManager; base: string };

export function SessionProvider({ manager, base }: Props) {
  const [state, render] = useState<Status | (PortalAccess & { forms: FormStore })>("loading");
  const [renamed, rename] = useState<string>();
  const [reminder, remind] = useState<Reminder>();
  const active = useRef<AbortController | null>(null);

  const current = useRef<Ticket | undefined>(undefined);
  const channel = useRef<BroadcastChannel | undefined>(undefined);
  const exiting = useRef<Entry | undefined>(undefined);

  function reset(next: Status) {
    active.current?.abort();
    active.current = null;
    remind(undefined);
    rename(undefined);
    render(next);
  }

  function invalidate(reason: AccessFailure) {
    if (exiting.current) return;
    disconnect();
    reset(reason);
    clearTab();
    void manager.removeUser().catch(() => { /* El portal ya se desmontó. */ });
  }

  // Las vistas de edición usan esta referencia para invalidar lecturas al cambiar de sesión.
  // Mostrar un recordatorio no debe reiniciar esos efectos ni perder las propuestas.
  const restore = useCallback(async () => {
    reset("loading");
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    const callback = location.pathname === "/callback";
    const pending = pendingExit();
    if (pending) {
      applyTheme(pending.theme);
      lock(pending.entry);
      try {
        const stored = await manager.getUser();
        if (stored) watch(stored, pending.entry);
      } catch { /* Reintentar desde la vista protegida. */ }
      return reset("closeFailed");
    }
    if (!callback && window.name.endsWith(pendingClose)) {
      try {
        await manager.removeUser();
        sessionStorage.removeItem(entryKey);
        forgetSelection();
        finishClose();
      } catch {
        // Mantener la marca hasta poder completar el cierre o confirmar una sesión nueva.
      }
      if (signal.aborted) return;
      if (window.name.endsWith(pendingClose)) return reset("anonymous");
      return redirect(true);
    }
    const href = location.href;
    if (callback) {
      forgetForms();
      const hint = readReturn();
      history.replaceState(null, "", (hint.platform ? "/plataforma" : "/") + destination(hint.target));
      forgetReturn();
    }
    let user: User | null;
    try {
      user = callback
        ? await manager.signinRedirectCallback(href)
        : await manager.getUser();
    } catch {
      if (signal.aborted) return;
      if (callback) {
        clearTab();
        await manager.removeUser().catch(() => {});
        if (signal.aborted) return;
      }
      return reset("failed");
    }
    if (signal.aborted) return;
    try {
      if (!user) {
        return redirect(true);
      }
      const resumed = user.state as { entry?: unknown; target?: unknown } | undefined;
      const requestedEntry = callback ? resumed?.entry : sessionStorage.getItem(entryKey);
      if (typeof requestedEntry !== "string") return invalidate("forbidden");
      let entry = requestedEntry;
      if (!/^(plataforma|institucion\.[A-Z0-9_-]+|seleccion\.[a-f0-9-]{36})$/.test(entry))
        return invalidate("forbidden");
      const platform = entry === "plataforma";
      const requested = explicitEntry(location.pathname);
      if (!callback && requested && (requested === "plataforma") !== platform) {
        return redirect();
      }
      if (callback) {
        sessionStorage.setItem(entryKey, entry);
        history.replaceState(null, "", (platform ? "/plataforma" : "/") + destination(resumed?.target));
      }
      if (!callback && platform && !requested)
        history.replaceState(null, "", "/plataforma" + destination(location.hash));
      if (!user.access_token || !user.expires_at || user.expired)
        return invalidate("expired");
      watch(user, platform ? "plataforma" : "institucion");
      if (entry.startsWith("seleccion.")) {
        // La sigla se confirma en Identidad tras volver de Keycloak. Nunca se toma de la URL.
        const request = createClient(base, user.access_token, signal, invalidate);
        const code = await request("acceso/seleccion", value => {
          const result = (value as { codigo?: unknown })?.codigo;
          if (typeof result !== "string" || !/^[A-Z0-9_-]+$/.test(result))
            throw new Error("Selección inválida");
          return result;
        }, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ referencia: entry.slice("seleccion.".length) }),
          signal: AbortSignal.timeout(15_000),
        });
        if (signal.aborted) return;
        entry = "institucion." + code;
        sessionStorage.setItem(entryKey, entry);
      }
      const verify = createClient(base, user.access_token, signal, invalidate, entry);
      const session = await verify("sesion", (data) => readSession(data, user.profile.sub), {
        signal: AbortSignal.timeout(15_000),
      });
      if (!signal.aborted) {
        if ((session.tenantId === "0") !== platform) return invalidate("forbidden");
        if (callback) finishClose();
        savedSelection(session);
        // TabSession mantiene el sid al recargar. El emisor procede siempre de la configuración validada.
        const forms = await openForms(session, { iss: manager.settings.authority, sid: user.profile.sid }, signal);
        if (signal.aborted) return;
        const token = continuity({
          user, session, signal, manager, base, entry, fresh: callback, reject: invalidate, remind,
          accept: (next, name) => {
            current.current = ticket(next);
            rename(name === session.institucion ? undefined : name);
          },
        });
        if (!signal.aborted) render({ session, forms, api: createClient(base, token, signal, invalidate, entry) });
      }
    } catch {
      if (!signal.aborted) reset("failed");
    }
  }, [manager, base]);

  function disconnect() {
    channel.current?.close();
    channel.current = undefined;
    current.current = undefined;
  }

  function lock(entry: Entry) {
    exiting.current = entry;
    rememberExit(entry);
    forgetForms();
    forgetSelection();
    history.replaceState(null, "", entry === "plataforma" ? "/plataforma" : "/");
    reset("closing");
  }

  function watch(user: User, entry: Entry) {
    disconnect();
    current.current = ticket(user);
    channel.current = followExit(current.current.sid, signal => {
      if (signal === "closed") {
        lock(entry);
        void finishExit();
      } else if (signal === "failed" || !active.current || !exiting.current) {
        lock(entry);
        if (signal === "failed") reset("closeFailed");
        else {
          // Si la otra pestaña desaparece, ofrecer un reintento sin reabrir la vista.
          const pending = new AbortController();
          active.current = pending;
          const timeout = window.setTimeout(() => reset("closeFailed"), 16_000);
          pending.signal.addEventListener("abort", () => window.clearTimeout(timeout));
        }
      }
    });
  }

  async function finishExit() {
    disconnect();
    clearTab();
    try {
      await manager.removeUser();
      finishClose();
    } catch {
      // Si el almacenamiento se bloquea, mantener oculta la vista hasta la limpieza.
      try {
        if (await manager.getUser()) return reset("closeFailed");
      } catch { return reset("closeFailed"); }
    }
    clearExit();
    const closed = exiting.current;
    exiting.current = undefined;
    await redirect(true, currentTheme(), closed);
  }

  async function logout() {
    if (exiting.current && active.current) return;
    const entry = exiting.current ?? (explicitEntry(location.pathname) === "plataforma" ? "plataforma" : "institucion");
    lock(entry);
    const controller = new AbortController();
    active.current = controller;
    try {
      if (!current.current) {
        const stored = await manager.getUser();
        if (controller.signal.aborted) return;
        if (stored) watch(stored, entry);
      }
      if (!current.current) return reset("closeExpired");
      channel.current?.postMessage("closing");
      await confirmExit(base, current.current, controller.signal);
      if (controller.signal.aborted) return;
      channel.current?.postMessage("closed");
      await finishExit();
    } catch (error) {
      if (controller.signal.aborted) return;
      channel.current?.postMessage("failed");
      reset(error instanceof ApiError && error.status === 401 ? "closeExpired" : "closeFailed");
    }
  }

  async function redirect(empty = false, theme = readTheme(themeKey), closed?: Entry) {
    reset("loading");
    disconnect();
    clearTab();
    // Atrás puede haber cambiado la ruta mientras esperábamos la confirmación del cierre.
    if (closed) history.replaceState(null, "", closed === "plataforma" ? "/plataforma" : "/");
    const target = closed ? "#inicio" : destination(location.hash);
    try {
      if (!empty) await manager.removeUser();
      const platform = (closed ?? explicitEntry(location.pathname)) === "plataforma";
      const reference = platform ? "plataforma" : crypto.randomUUID();
      rememberReturn(platform, target);
      await manager.signinRedirect({
        state: { entry: platform ? reference : "seleccion." + reference, target },
        prompt: "login", redirectMethod: "replace",
        extraQueryParams: { pacc_entrada: reference, pacc_tema: theme },
      });
    } catch {
      forgetReturn();
      reset("failed");
    }
  }

  useEffect(() => {
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted) void restore();
    };
    window.addEventListener("pageshow", resume);
    void restore();
    return () => {
      disconnect();
      window.removeEventListener("pageshow", resume);
      active.current?.abort();
    };
  }, [manager, base, restore]);

  if (typeof state === "string") {
    if (state === "closeExpired") return <Access status={state} login={() => { reset("loading"); void finishExit(); }} />;
    if (state === "closing" || state === "closeFailed") return <Access status={state} retry={logout} />;
    return <Access status={state} login={() => redirect()} retry={restore} />;
  }
  return (
    <Suspense fallback={<Access status="loading" />}>
      <FormProvider store={state.forms}>
        <Portal {...state} renamed={renamed} refresh={restore} logout={logout}
          changeAccount={() => redirect()} />
      </FormProvider>
      {reminder && <Dialog title={reminder.reason === "renewing" ? "Comprobando tu sesión" :
        reminder.reason === "failed" ? "No se pudo renovar la sesión" :
        reminder.reason === "limit" ? "Fin de la jornada de acceso" : "Tu sesión está por vencer"}
        close={reminder.dismiss}>
        {reminder.reason === "renewing" ? <p role="status">Espera mientras verificamos tu acceso.</p> : <>
          <p role="alert">{reminder.reason === "idle"
            ? "La sesión se cerrará por inactividad en un minuto o menos. Continúa para conservar tu trabajo."
            : "Queda un minuto o menos. Vuelve al formulario para guardar o conservar una copia antes de salir."}</p>
          {reminder.reason !== "idle" && <p>Si ya enviaste un cambio, revisa su estado y el historial antes de repetirlo.</p>}
          <div className="actions">
            {reminder.reason !== "limit" && <button type="button" className="primary" onClick={reminder.resume}>
              {reminder.reason === "failed" ? "Reintentar renovación" : "Continuar sesión"}
            </button>}
            {reminder.reason !== "idle" && <button type="button" onClick={reminder.dismiss}>Volver al formulario</button>}
          </div>
        </>}
      </Dialog>}
    </Suspense>
  );
}
