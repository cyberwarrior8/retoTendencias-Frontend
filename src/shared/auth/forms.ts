import type { Session } from "../api/contract/session";

// Una copia explícita por operación y registro. Nunca se serializa el formulario completo.
export type Fields = Record<string, string>;
type Snapshot = { revision: string; values: Fields };
const key = "pacc.formularios.v1";
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function forgetForms() {
  try { sessionStorage.removeItem(key); }
  catch {
    try { sessionStorage.setItem(key, ""); } catch { /* El cierre no depende del almacenamiento. */ }
  }
}

function load(owner: string) {
  const items = new Map<string, Snapshot>();
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return items;
    const data: unknown = JSON.parse(raw);
    if (!record(data) || data.owner !== owner || !record(data.items)) {
      forgetForms();
      return items;
    }
    for (const [id, item] of Object.entries(data.items)) {
      if (record(item) && typeof item.revision === "string" && record(item.values) &&
          Object.values(item.values).every(v => typeof v === "string")) {
        items.set(id, { revision: item.revision, values: item.values as Fields });
      }
    }
  } catch { forgetForms(); }
  return items;
}

export async function openForms(session: Session, identity: { iss?: string; sid?: string }, signal: AbortSignal) {
  // La huella distingue permisos, institución e inicio de sesión sin almacenar el token ni el sid.
  const scope = JSON.stringify([identity.iss, identity.sid, session.tenantId, session.sujeto,
    session.departamentoId, session.rol, [...session.permisos].sort()]);
  let owner = "";
  try {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(scope));
    owner = btoa(String.fromCharCode(...new Uint8Array(bytes)));
  } catch { /* No leer ni escribir una copia sin poder distinguir a su titular. */ }
  let items = owner && !signal.aborted ? load(owner) : new Map<string, Snapshot>();
  const listeners = new Set<() => void>();
  signal.addEventListener("abort", () => { items.clear(); listeners.clear(); }, { once: true });

  function update(next: Map<string, Snapshot>) {
    if (!owner || signal.aborted) return false;
    try {
      if (next.size) sessionStorage.setItem(key, JSON.stringify({ owner, items: Object.fromEntries(next) }));
      else sessionStorage.removeItem(key);
    } catch { return false; }
    items = next;
    listeners.forEach(fn => fn());
    return true;
  }

  return {
    hasCopies: () => items.size > 0,
    recent(prefix: string) {
      let last: Fields | undefined;
      for (const [id, slot] of items) if (id.startsWith(prefix)) last = slot.values;
      return last;
    },
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    read(id: string, revision: string) {
      const slot = items.get(id);
      return slot?.revision === revision ? slot.values : undefined;
    },
    save(id: string, revision: string, values: Fields) {
      if (Object.values(values).some(v => typeof v !== "string")) return false;
      const next = new Map(items);
      next.delete(id);
      next.set(id, { revision, values: { ...values } });
      return update(next);
    },
    forget(id: string, revision: string) {
      if (items.get(id)?.revision !== revision) return true;
      const next = new Map(items);
      next.delete(id);
      return update(next);
    },
  };
}

export type FormStore = Awaited<ReturnType<typeof openForms>>;
