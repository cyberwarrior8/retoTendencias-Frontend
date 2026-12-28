import type { User } from "oidc-client-ts";
import { currentTheme, theme } from "../theme/preference";
import { createClient } from "../api/client";

export type Entry = "plataforma" | "institucion";
export type CloseSignal = "closing" | "failed" | "closed";
export type Ticket = { token: string; sid?: string };

const key = "pacc.cierre";
const marker = /\|pacc:cierre-(plataforma|institucion)-(light|dark|system)$/;

export function ticket(user: User): Ticket {
  return { token: user.access_token, sid: user.profile.sid };
}

// La marca impide restaurar la vista después de un fallo de red o una recarga.
// No contiene credenciales ni permite elegir qué sesión terminar en el servidor.
export function rememberExit(entry: Entry) {
  const value = entry + "-" + currentTheme();
  try {
    sessionStorage.setItem(key, value);
  } catch {
    window.name = window.name.replace(marker, "") + "|pacc:cierre-" + value;
  }
}

export function pendingExit() {
  let found = marker.exec(window.name);
  try { found ??= marker.exec("|pacc:cierre-" + sessionStorage.getItem(key)); } catch { /* Usar la marca de la pestaña. */ }
  const entry = found?.[1];
  if (entry === "plataforma" || entry === "institucion") return { entry: entry as Entry, theme: theme(found?.[2]) };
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
  await request("sesion/cerrar", () => undefined, {
    method: "POST", expectedStatus: 204, signal: AbortSignal.timeout(15_000),
  });
}
