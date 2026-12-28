import { ApiError } from "../../../shared/api/client";
import type { Session } from "../../../shared/api/contract/session";
import type { components } from "../../../shared/api/contract/openapi";

export const rules = {
  AprobarArea: { permission: "aprobar_area", title: "Aprobar", state: "aprobado_area",
    effect: "La solicitud pasará a Presupuesto. El saldo se comprobará sin reservar fondos." },
  AprobarPresupuesto: { permission: "aprobar_presupuesto", title: "Aprobar", state: "aprobado_presupuesto",
    effect: "Se reservará el total anual en cada techo aplicable. Esta aprobación no admite ajustes desde la bandeja." },
  Observar: { permission: "observar", title: "Solicitar cambios", state: "observado",
    effect: "La solicitud volverá al planificador para su corrección y una nueva revisión de área." },
  Rechazar: { permission: "rechazar", title: "Rechazar", state: "rechazado",
    effect: "El rechazo termina el trámite. La solicitud ya no admitirá correcciones." },
} as const;

export type Decision = keyof typeof rules;
export type Command = components["schemas"]["AccionRequerimiento"] & { accion: Decision; revisionEsperada: string };

export function stage(session: Session) {
  if (session.tenantId === "0" || !session.permisos.includes("requerimientos.consultar") ||
      !session.permisos.includes("aprobaciones.consultar")) return;
  if (session.rol === "presupuesto" && session.departamentoId === null)
    return { title: "Bandeja de presupuesto", route: "aprobados-area", state: "aprobado_area" } as const;
  if ((session.rol === "director" || session.rol === "consultor") && session.departamentoId)
    return { title: "Bandeja de área", route: "en-revision", state: "en_revision" } as const;
}

export function allowed(session: Session): Decision[] {
  if (!stage(session) || session.rol === "consultor") return [];
  const choices: Decision[] = [session.rol === "director" ? "AprobarArea" : "AprobarPresupuesto", "Observar", "Rechazar"];
  return choices.filter(action => session.permisos.includes("aprobaciones." + rules[action].permission));
}

export const required = (action: Decision) => action === "Observar" || action === "Rechazar";

export function validateReason(action: Decision, input: string) {
  const reason = input.trim();
  if (!reason && required(action)) return "Escribe el motivo de la decisión.";
  if (Array.from(reason).length > 1000 || reason.includes("\0")) return "Usa hasta 1 000 caracteres válidos.";
}

export type Location = NonNullable<Command["ubicacion"]>;

export function locationLabel(place: Location) {
  if (place.seccion === "cabecera") return "Cabecera";
  if (place.seccion === "cantidad") return "Línea " + place.linea + ", cantidad del T" + place.trimestre;
  return "Línea " + place.linea;
}

export function locationIssue(action: Decision, place?: Location | null, lines = 5000) {
  if (action !== "Observar") return place == null ? undefined : "Esta decisión no admite una ubicación.";
  if (!place || !["cabecera", "linea", "cantidad"].includes(place.seccion))
    return "Selecciona qué debe corregirse.";
  if (place.seccion === "cabecera") {
    if (place.linea != null || place.trimestre != null) return "La cabecera no incluye una línea ni un trimestre.";
    return;
  }
  if (typeof place.linea !== "number" || !Number.isInteger(place.linea) || place.linea < 1 || place.linea > lines)
    return "Selecciona una línea de la solicitud.";
  if (place.seccion === "cantidad") {
    if (typeof place.trimestre !== "number" || ![1, 2, 3, 4].includes(place.trimestre))
      return "Selecciona el trimestre de la cantidad.";
  } else if (place.trimestre != null) return "Selecciona la cantidad para indicar un trimestre.";
}

export function command(revision: string, action: Decision, input: string, place?: Location): Command {
  if (validateReason(action, input)) throw new Error("Motivo inválido");
  if (locationIssue(action, place)) throw new Error("Ubicación inválida");
  return { accion: action, revisionEsperada: revision, motivo: input.trim() || null,
    ...(place && { ubicacion: place }), referenciaOperacion: crypto.randomUUID() };
}

type Failure = { message: string; reload?: boolean; locked?: boolean };
const conflict = "Otra decisión o edición cambió la solicitud. Revisa el estado actual. Tu propuesta no se aplicó.";

export function failure(error: unknown): Failure | undefined {
  if (!(error instanceof ApiError)) return;
  const problem = error.problem as { code?: string; errors?: { montoAnual?: string[] } } | null;
  const level = problem?.errors?.montoAnual?.[0]?.match(/\b(INSTITUCIONAL|DEPARTAMENTAL|PROYECTO|PARTICIPACION)\b/)?.[1];
  const suffix = level ? " en el nivel " + level : "";
  switch (problem?.code) {
    case "PRESUPUESTO_INSUFICIENTE":
      return { reload: true, message: "Saldo insuficiente" + suffix + ". Revisa el disponible antes de volver a decidir." };
    case "TECHO_NO_CONFIGURADO":
      return { reload: true, message: "Falta configurar un techo" + suffix + ". Solicita su configuración antes de aprobar." };
    case "REVISION_OBSOLETA": case "TRANSICION_NO_DISPONIBLE":
      return { reload: true, locked: true, message: conflict };
    case "CONFLICTO_IDEMPOTENCIA":
      return { reload: true, locked: true, message: "La referencia pertenece a otra operación. Revisa el historial." };
    case "PERIODO_NO_DISPONIBLE":
      return { reload: true, message: "El periodo no admitía la decisión al confirmar. Revisa su estado actualizado." };
    case "UBICACION_INVALIDA": return { message: "La ubicación no corresponde a esta revisión. Revisa la línea y el trimestre." };
    case "MOTIVO_REQUERIDO": return { message: "Escribe el motivo de la decisión." };
    case "AUDITORIA_NO_DISPONIBLE": return { message: "La auditoría falló. Se revirtió la decisión. Vuelve a intentarlo." };
  }
  if (error.status === 404)
    return { locked: true, reload: true, message: "La solicitud ya no está disponible en tu ámbito." };
  if (error.status === 409)
    return { reload: true, locked: true, message: "No se pudo registrar el cambio. Revisa la versión y el historial." };
  if (error.status === 400 || error.status === 422)
    return { message: "La API rechazó la decisión. Verifica el motivo y los datos de la solicitud." };
}
