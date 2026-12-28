import { ApiError } from "../../../shared/api/client";
import type { Session } from "../../../shared/api/contract/session";
import type { Account, Action, Role } from "../api/users";

export type Decision = Action | "revocar" | "retirarInicial";
export const actionLabels: Record<Decision, string> = {
  temporal: "Restablecer contraseña temporal", invitar: "Reenviar invitación", recuperar: "Restablecer contraseña", bloquear: "Bloquear",
  desbloquear: "Desbloquear", desactivar: "Desactivar", reintentar: "Reintentar acción",
  revocar: "Retirar permisos", retirarInicial: "Retirar acceso inicial",
};
export const consequences: Record<Decision, string> = {
  temporal: "Al confirmar una nueva contraseña temporal, la anterior dejará de funcionar.",
  invitar: "Se enviará otro enlace de invitación al correo registrado.",
  recuperar: "El proveedor enviará un enlace para cambiar la contraseña. La cuenta seguirá activa.",
  bloquear: "El acceso se bloqueará de inmediato, incluso si el proveedor tarda en confirmar.",
  desbloquear: "La cuenta podrá volver a iniciar sesión cuando el proveedor confirme el desbloqueo.",
  desactivar: "Se cerrará el acceso de forma definitiva. No se podrá reactivar esta cuenta.",
  reintentar: "Se volverá a solicitar la acción pendiente al proveedor. Si implica un envío, podría llegar otro correo.",
  retirarInicial: "Se quitarán el rol y los permisos previstos. La cuenta quedará pendiente de activación sin rol.",
  revocar: "Se retirarán el rol y todos sus permisos. Se mantendrán el estado y cualquier acción pendiente.",
};

const outcomes = new Map(Object.entries({
  ACCESO_PREVISTO: "Acceso inicial asignado", ACCESO_ACTUALIZADO: "Acceso inicial actualizado",
  ACCESO_RETIRADO: "Acceso inicial retirado",
  CAMBIO_REQUERIDO: "Pendiente de cambio de contraseña",
  CLAVE_SOLICITADA: "Emisión sin confirmar. Restablece la contraseña antes de entregarla.",
  INVITACION_ENVIADA: "Invitación enviada", RECUPERACION_ENVIADA: "Enlace de recuperación enviado",
  CUENTA_BLOQUEADA: "Cuenta bloqueada", CUENTA_DESBLOQUEADA: "Cuenta desbloqueada",
  CUENTA_DESACTIVADA: "Cuenta desactivada", ACCESO_ACTIVADO: "Acceso activado",
  ACCESO_SIN_ASIGNACION: "Cuenta activada sin permisos. La selección dejó de estar disponible. Revisa el rol.",
  PERFIL_ACTUALIZADO: "Perfil actualizado", PERMISOS_ASIGNADOS: "Permisos asignados",
  ROL_REVOCADO: "Permisos retirados", ALTA_DEMO: "Cuenta de prueba", PERFIL_DEMO: "Perfil de prueba",
  IDP_NO_CONFIGURADO: "El proveedor de identidad aún no está configurado.",
  IDP_NO_DISPONIBLE: "El proveedor de identidad no está disponible.",
  IDP_CUENTA_INCOMPATIBLE: "Solicita la verificación de la identidad al operador antes de reintentar.",
  IDP_PENDIENTE: "El proveedor no ha confirmado la operación.",
}));

export function outcome(user: Account) {
  return outcomes.get(user.resultado) ?? user.resultado;
}

export function accountState(user: Account) {
  return user.altaTemporal && user.estado === "invitado" ? "Pendiente de activación" : display(user.estado);
}

export function display(value: string) {
  const [area, action] = value.split(".");
  const resource = area === "catalogo" ? "catálogo" : area === "auditoria" ? "auditoría" :
    area === "organizacion" ? "organización" : area === "sesion" ? "sesión" : area;
  if (value === "aprobaciones.aprobar_area") return "Aprobar por el área";
  if (value === "aprobaciones.aprobar_presupuesto") return "Aprobar por Presupuesto";
  if (value === "aprobaciones.observar") return "Solicitar cambios en requerimientos";
  if (value === "aprobaciones.rechazar") return "Rechazar requerimientos";
  if (value === "planes.exportar_dgcp") return "Exportar planes para la DGCP";
  if (value === "instituciones.plataforma") return "Gestionar instituciones de la plataforma";
  if (value === "compras.adjuntar") return "Adjuntar documentos de compras";
  const title = (action ? action + " " + resource : value).replaceAll("_", " ");
  return title.charAt(0).toUpperCase() + title.slice(1);
}

export function canManage(session: Session) {
  return session.tenantId !== "0" && session.permisos.includes("usuarios.administrar");
}

export function canDelegate(session: Session) {
  return session.tenantId !== "0" && session.rol === "administrador" && !session.departamentoId &&
    session.permisos.includes("roles.administrar");
}

export function controls(session: Session, user: Account) {
  const inside = user.tenantId === session.tenantId && session.tenantId !== "0" &&
    (!session.departamentoId || session.departamentoId === user.departamentoId);
  const manage = inside && canManage(session);
  const delegate = inside && canDelegate(session);
  const { estado, pendiente } = user;
  const initial = delegate && manage && estado === "invitado" && !pendiente;
  const actions: Decision[] = [];
  if (initial && user.accesoInicial) actions.push("retirarInicial");
  if (manage) {
    if (pendiente && pendiente !== "temporal") actions.push("reintentar");
    if (estado === "invitado" && user.altaTemporal && (!pendiente || pendiente === "temporal") &&
        (!user.accesoInicial || delegate)) actions.push("temporal");
    if (estado === "invitado" && !user.altaTemporal && !pendiente) actions.push("invitar");
    if (estado === "activo" && !pendiente) actions.push("recuperar");
    if (estado === "activo" && (!pendiente || pendiente === "recuperar")) actions.push("bloquear");
    if (estado === "bloqueado" && !pendiente) actions.push("desbloquear");
    if (estado !== "desactivado") actions.push("desactivar");
  }
  if (delegate && user.rol !== "sin_rol" &&
      (estado === "bloqueado" || (estado === "activo" && (!pendiente || pendiente === "recuperar"))))
    actions.push("revocar");
  return {
    actions, edit: manage && !pendiente && estado !== "desactivado",
    assign: initial || (delegate && estado === "activo" && !pendiente),
  };
}

export function grantLabel(user: Account) {
  return user.accesoInicial ? "Editar rol y permisos" : "Asignar rol y permisos";
}

export function toggle(role: Role, selected: string[], permission: string) {
  const module = permission.split(".")[0] + ".";
  const read = module + "consultar";
  const next = new Set(selected);
  if (next.has(permission)) {
    next.delete(permission);
    if (permission === read)
      for (const key of next) if (key.startsWith(module)) next.delete(key);
  } else {
    next.add(permission);
    next.add(read);
  }
  return role.permisos.filter(key => next.has(key));
}

export type Problem = { message: string; field?: string; reload?: boolean };

export function problem(error: unknown): Problem {
  if (error instanceof ApiError) {
    const body = error.problem as { code?: string; errors?: Record<string, unknown> } | null;
    if (body?.code === "VISTA_CADUCADA")
      return { message: "La vista previa caducó. Genera otra contraseña." };
    if (error.status === 404 || body?.code === "REVISION_OBSOLETA" || body?.code === "CONFLICTO_CONCURRENTE")
      return { message: "Otra persona cambió la cuenta o su ámbito. Actualiza la lista antes de continuar.", reload: true };
    if (body?.code === "RESPONSABLE_ASIGNADO")
      return { message: "Retira primero la asignación de responsable en Organización." };
    if (body?.code === "AUDITORIA_NO_DISPONIBLE")
      return { message: "No se pudo registrar la auditoría. Consulta la cuenta antes de repetir el cambio.", reload: true };
    if (body?.code === "CUENTA_NO_DISPONIBLE" || body?.code === "TRANSICION_NO_DISPONIBLE")
      return { message: "La acción no está disponible en el estado actual. Actualiza la cuenta.", reload: true };
    for (const field of ["nombre", "correo", "departamentoId", "rol", "permisos"]) {
      const details = body?.errors?.[field];
      if (Array.isArray(details) && typeof details[0] === "string") return { message: details[0], field };
    }
    if (error.status === 422 || error.status === 400)
      return { message: "No se aceptaron los datos. Revisa los campos seleccionados." };
  }
  return { message: "No se pudo confirmar el resultado. Actualiza la lista antes de repetir la operación.", reload: true };
}
