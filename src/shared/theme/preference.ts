import type { Session } from "../api/contract/session";

export type Theme = "light" | "dark" | "system";
export const entryKey = "pacc.tema";

export function theme(value: unknown): Theme {
  return value === "dark" || value === "system" ? value : "light";
}

// Las preferencias de dos cuentas no se pisan. No persistir el sujeto ni la institución.
export async function accountKey(session: Pick<Session, "sujeto" | "tenantId">) {
  const owner = JSON.stringify([import.meta.env.VITE_OIDC_AUTHORITY, session.tenantId, session.sujeto]);
  try {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(owner));
    return entryKey + "." + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}

export function readTheme(key: string | null): Theme {
  try {
    return key ? theme(localStorage.getItem(key)) : "light";
  } catch {
    return "light";
  }
}

export function saveTheme(key: string | null, value: Theme) {
  if (!key) return false;
  try {
    localStorage.setItem(key, value);
    if (key !== entryKey) localStorage.setItem(entryKey, value);
    return true;
  } catch {
    return false;
  }
}

let selected: Theme = "light";
export function currentTheme() {
  return selected;
}

export function applyTheme(value: Theme) {
  selected = value;
  const dark = value === "dark" || (value === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

export function startTheme() {
  applyTheme(readTheme(entryKey));
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (selected === "system") applyTheme(selected);
  });
}
