import type { User } from "oidc-client-ts";
import { ApiError, createClient } from "../api/client";

export type Entry = "plataforma" | "institucion";
export type CloseSignal = "closing" | "failed" | "closed";
export type Ticket = { token: string; expires: number; sid?: string };

const key = "pacc.cierre";
const marker = /\|pacc:cierre-(plataforma|institucion)$/;

export function ticket(user: User): Ticket {
  return { token: user.access_token, expires: user.expires_at ?? 0, sid: user.profile.sid };
}

// La marca impide restaurar la vista después de un fallo de red o una recarga.
// No contiene credenciales ni permite elegir qué sesión terminar en el servidor.
export function rememberExit(entry: Entry) {
  try {
    sessionStorage.setItem(key, entry);
  } catch {
    window.name = window.name.replace(marker, "") + "|pacc:cierre-" + entry;
  }
}

export function pendingExit(): Entry | undefined {
  let entry = marker.exec(window.name)?.[1];
  try { entry ??= sessionStorage.getItem(key) ?? undefined; } catch { /* Usar la marca de la pestaña. */ }
  if (entry === "plataforma" || entry === "institucion") return entry;
}

export function clearExit() {
  window.name = window.name.replace(marker, "");
  try { sessionStorage.removeItem(key); } catch {
    try { sessionStorage.setItem(key, ""); } catch { /* La sesión ya no es válida en la API. */ }
  }
}

export function followExit(sid: string | undefined, notify: (signal: CloseSignal) => void) {
  if (!sid) return;
  try {
    const channel = new BroadcastChannel("pacc.cierre." + sid);
    channel.onmessage = ({ data }) => {
      if (data === "closing" || data === "failed" || data === "closed") notify(data);
    };
    return channel;
  } catch {
    // Sin canal, el servidor vuelve a comprobar el acceso en cada solicitud.
    return;
  }
}

export async function confirmExit(base: string, current: Ticket, signal: AbortSignal) {
  const request = createClient(base, current.token, signal, () => {});
  try {
    await request("sesion/cerrar", () => undefined, { method: "POST", expectedStatus: 204, signal: AbortSignal.timeout(15_000) });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401 && current.expires * 1000 <= Date.now()) return;
    throw error;
  }
}
