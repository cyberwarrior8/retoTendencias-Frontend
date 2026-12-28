import { useEffect, useLayoutEffect, useRef } from "react";
import type { ApiClient } from "../../../shared/api/client";
import { usePortal } from "../../../shared/auth/context";

// El navegador solo programa una nueva lectura. No decide si el periodo está abierto.
export function fiscalClock(api: ApiClient, notify: () => void) {
  const lifetime = new AbortController();
  let timer: number | undefined;
  let sequence = 0;

  async function schedule() {
    const current = ++sequence;
    window.clearTimeout(timer);
    let delay: number;
    try {
      delay = await api("periodos/reloj", data => {
        if (typeof data !== "number" || !Number.isSafeInteger(data) || data <= 0 || data > 86_400_000)
          throw new Error("Reloj fiscal no disponible");
        return data;
      }, { signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(10_000)]) });
    } catch {
      delay = 60_000;
    }
    if (!lifetime.signal.aborted && current === sequence)
      timer = window.setTimeout(refresh, delay + 50);
  }

  function refresh() {
    if (document.visibilityState === "hidden" || lifetime.signal.aborted) return;
    notify();
    void schedule();
  }

  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("focus", refresh);
  window.addEventListener("online", refresh);
  void schedule();
  return () => {
    lifetime.abort();
    window.clearTimeout(timer);
    window.removeEventListener("online", refresh);
    window.removeEventListener("focus", refresh);
    document.removeEventListener("visibilitychange", refresh);
  };
}

// Si hay una escritura en curso, reconciliar al terminar sin desmontar el formulario.
export function useFiscalRefresh(callback: () => void, busy = false) {
  const { api } = usePortal();
  const deferred = useRef(false);
  const latest = useRef(callback);
  useLayoutEffect(() => {
    latest.current = () => {
      deferred.current = busy;
      if (!busy) callback();
    };
    if (deferred.current && !busy) latest.current();
  });
  useEffect(() => fiscalClock(api, () => latest.current()), [api]);
}
