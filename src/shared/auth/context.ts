import { createContext, useContext } from "react";
import type { ApiClient } from "../api/client";
import type { Session } from "../api/contract/session";

export type PortalAccess = { session: Session; api: ApiClient };

export const PortalContext = createContext<PortalAccess | null>(null);

export function usePortal() {
  const value = useContext(PortalContext);
  if (!value) throw new Error("Falta el contexto institucional");
  return value;
}
