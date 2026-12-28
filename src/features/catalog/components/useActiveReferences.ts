import { useEffect, useState } from "react";
import type { References } from "../api/catalog";

export type LoadReferences = (signal: AbortSignal) => Promise<References>;

// Una ventana de administración puede haber desactivado códigos mientras se editaba el insumo.
export function useActiveReferences(load: LoadReferences, active: boolean) {
  const [refs, show] = useState<References>();
  const [state, set] = useState<"loading" | "ready" | "failed">("loading");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!active) return;
    let request: AbortController | undefined;
    function refresh() {
      request?.abort();
      request = new AbortController();
      const { signal } = request;
      set("loading");
      load(signal).then(result => {
        if (signal.aborted) return;
        show(result);
        set("ready");
      }).catch(() => { if (!signal.aborted) set("failed"); });
    }
    function foreground() {
      if (document.visibilityState === "visible") refresh();
    }
    refresh();
    window.addEventListener("focus", foreground);
    window.addEventListener("online", foreground);
    document.addEventListener("visibilitychange", foreground);
    return () => {
      request?.abort();
      window.removeEventListener("focus", foreground);
      window.removeEventListener("online", foreground);
      document.removeEventListener("visibilitychange", foreground);
    };
  }, [active, load, attempt]);
  return { refs, state, retry: () => retry(n => n + 1) };
}
