import { createContext, useContext, useLayoutEffect } from "react";
import type { ApiClient } from "../api/client";
import type { Session } from "../api/contract/session";

export type PortalAccess = { session: Session; api: ApiClient };

export const PortalContext = createContext<(PortalAccess & {
  warnBeforeExit?: (message: string | null) => void;
}) | null>(null);

export function usePortal() {
  const value = useContext(PortalContext);
  if (!value) throw new Error("Falta el contexto institucional");
  return value;
}

export function useUnsavedChanges(dirty: boolean) {
  const warn = useContext(PortalContext)?.warnBeforeExit;
  const message = dirty ? "Se perderán los cambios sin guardar. ¿Quieres salir?" : null;
  useLayoutEffect(() => {
    warn?.(message);
    return () => warn?.(null);
  }, [message, warn]);
  return () => !message || window.confirm(message);
}
