import { useEffect, useRef, useState } from "react";
import type { User, UserManager } from "oidc-client-ts";
import { createClient, type AccessFailure } from "../../shared/api/client";
import { readSession } from "../../shared/api/contract/session";
import type { PortalAccess } from "../../shared/auth/context";
import { Access } from "../../features/auth";
import { Portal } from "../layouts/Portal";
import { destination } from "../routes/protected";
import { forgetSelection, savedSelection } from "../../shared/auth/reportSelection";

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
    forgetSelection();
    reset(reason);
    void manager.removeUser();
  }

  async function restore() {
    reset("loading");
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    const callback = location.pathname === "/callback";
    const href = location.href;
    if (callback) history.replaceState(null, "", "/");
    let user: User | null;
    try {
      user = callback
        ? await manager.signinRedirectCallback(href)
        : await manager.getUser();
    } catch {
      if (signal.aborted) return;
      if (callback) void manager.removeUser();
      return reset("failed");
    }
    if (signal.aborted) return;
    try {
      if (!user) {
        forgetSelection();
        return reset("anonymous");
      }
      if (callback) history.replaceState(null, "", "/" + destination(user.state));
      if (!user.access_token || !user.expires_at || user.expired)
        return invalidate("expired");
      const api = createClient(base, user.access_token, signal, invalidate);
      const session = await api("sesion", (data) => readSession(data, user.profile.sub), {
        signal: AbortSignal.timeout(15_000),
      });
      if (!signal.aborted) {
        savedSelection(session);
        render({ session, api });
      }
    } catch {
      if (!signal.aborted) reset("failed");
    }
  }

  async function redirect(exit: boolean) {
    forgetSelection();
    const state = destination(location.hash);
    reset("loading");
    try {
      await manager.removeUser();
      if (exit) await manager.signoutRedirect();
      else await manager.signinRedirect({ state, prompt: "login" });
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
    return <Access status={state} login={() => redirect(false)} retry={restore} />;
  }
  return (
    <Portal {...state} refresh={restore} logout={() => redirect(true)}
      changeAccount={() => redirect(false)} />
  );
}
