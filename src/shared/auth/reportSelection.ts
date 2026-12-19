import type { Session } from "../api/contract/session";

const key = "pacc.reportes.seleccion";
const owner = (s: Session) => JSON.stringify([s.sujeto, s.tenantId, s.rol, s.departamentoId]);

// Solo la selección confirmada de esta pestaña. Sin filas, archivos, totales ni credenciales.
export function forgetSelection() {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // El navegador puede bloquear incluso el acceso a sessionStorage. La sesión debe cerrarse igualmente.
  }
}

export function saveSelection(session: Session, selection: unknown) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ owner: owner(session), selection }));
    return true;
  } catch {
    forgetSelection();
    return false;
  }
}

export function savedSelection(session: Session): unknown {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return;
    const record = JSON.parse(raw);
    if (record?.owner === owner(session) && session.permisos.includes("reportes.consultar"))
      return record.selection;
  } catch { /* El estado de la pestaña no es una fuente de autorización. */ }
  forgetSelection();
}
