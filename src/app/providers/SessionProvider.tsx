import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { User, UserManager } from "oidc-client-ts";
import { createClient, type AccessFailure } from "../../shared/api/client";
import { readSession } from "../../shared/api/contract/session";
import type { PortalAccess } from "../../shared/auth/context";
import { explicitEntry } from "../../shared/auth/entry";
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

type Status = "loading" | "anonymous" | "failed" | AccessFailure;
type Props = { manager: UserManager; base: string };

export function SessionProvider({ manager, base }: Props) {
  const [state, render] = useState<Status | PortalAccess>("loading");
  const active = useRef<AbortController | null>(null);

  function reset(next: Status) {
    active.current?.abort();
    active.current = null;
    render(next);
  }

  function invalidate(reason: AccessFailure) {
    reset(reason);
    clearTab();
    void manager.removeUser().catch(() => { /* El portal ya se desmontó. */ });
  }

  async function restore() {
    reset("loading");
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    const callback = location.pathname === "/callback";
    if (!callback && window.name.endsWith(pendingClose)) {
      try {
        await manager.removeUser();
        sessionStorage.removeItem(entryKey);
        forgetSelection();
        finishClose();
      } catch {
        // Mantener la marca hasta poder completar el cierre o confirmar una sesión nueva.
      }
      if (!signal.aborted) reset("anonymous");
      return;
    }
    const href = location.href;
    if (callback) history.replaceState(null, "", "/");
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
        clearTab();
        return reset("anonymous");
      }
      const resumed = user.state as { entry?: unknown; target?: unknown } | undefined;
      const entry = callback ? resumed?.entry : sessionStorage.getItem(entryKey);
      if (typeof entry !== "string" || !/^(plataforma|institucion\.[A-Z0-9_-]+)$/.test(entry))
        return invalidate("forbidden");
      const platform = entry === "plataforma";
      const requested = explicitEntry(location.pathname);
      if (!callback && requested && (requested === "plataforma") !== platform) {
        clearTab();
        await manager.removeUser();
        if (!signal.aborted) reset("anonymous");
        return;
      }
      if (callback) {
        sessionStorage.setItem(entryKey, entry);
        history.replaceState(null, "", (platform ? "/plataforma" : "/") + destination(resumed?.target));
      }
      if (!user.access_token || !user.expires_at || user.expired)
        return invalidate("expired");
      const api = createClient(base, user.access_token, signal, invalidate, entry);
      const session = await api("sesion", (data) => readSession(data, user.profile.sub), {
        signal: AbortSignal.timeout(15_000),
      });
      if (!signal.aborted) {
        if ((session.tenantId === "0") !== platform) return invalidate("forbidden");
        if (callback) finishClose();
        savedSelection(session);
        render({ session, api });
      }
    } catch {
      if (!signal.aborted) reset("failed");
    }
  }

  async function redirect(exit: boolean, entry?: string, username?: string) {
    reset("loading");
    clearTab();
    const target = destination(location.hash);
    try {
      await manager.removeUser();
      if (exit) await manager.signoutRedirect();
      else if (entry) await manager.signinRedirect({ state: { entry, target }, login_hint: username, prompt: "login" });
      else reset("anonymous");
    } catch {
      reset("failed");
    }
  }

  useEffect(() => {
    const unsubscribe = manager.events.addAccessTokenExpired(() => invalidate("expired"));
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted) void restore();
    };
    window.addEventListener("pageshow", resume);
    void restore();
    return () => {
      unsubscribe();
      window.removeEventListener("pageshow", resume);
      active.current?.abort();
    };
  }, [manager, base]);

  if (typeof state === "string") {
    return <Access status={state} base={base} login={(entry, username) => redirect(false, entry, username)} retry={restore} />;
  }
  return (
    <Suspense fallback={<Access status="loading" />}>
      <Portal {...state} refresh={restore} logout={() => redirect(true)}
        changeAccount={() => redirect(false)} />
    </Suspense>
  );
}
