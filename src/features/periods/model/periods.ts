import { ApiError } from "../../../shared/api/client";
import { validDate, type Action, type Dates, type Period, type State, type Year } from "../api/periods";

export const stateNames: Record<State, string> = {
  programado: "Programado", abierto: "Abierto", suspendido: "Suspendido", cerrado: "Cerrado",
};
export const labels: Record<Action, string> = {
  suspender: "Suspender", reanudar: "Reanudar",
};
export const effects: Record<Action, string> = {
  suspender: "Se pausarán la captura, los envíos y las decisiones pendientes. El historial seguirá disponible.",
  reanudar: "La captura y las decisiones volverán a estar disponibles hasta el final del periodo.",
};

export function interval({ desde, hasta }: Dates) {
  const civil = (date: string) => date.split("-").reverse().join("/");
  return civil(desde) + " – " + civil(hasta);
}

export function availability(period: Period) {
  if (period.admiteCaptura) return "Captura habilitada dentro del plazo fiscal.";
  if (period.estado === "programado") return "La captura se habilitará en la fecha de inicio.";
  return "Captura no disponible. El periodo está " + period.estado + ".";
}

export function difference(before: Period, after: Period) {
  if (before.revision !== after.revision)
    return "El periodo cambió desde la última consulta. Revisión " + before.revision + " → " +
      after.revision + ". " + stateNames[after.estado] + ".";
  if (before.enPlazo !== after.enPlazo || before.estado !== after.estado) return "Cambió la vigencia del plazo fiscal.";
  return "";
}

export type Failure = { message: string; field?: keyof Dates; reload?: boolean };
export function validate(year: Year, dates: Dates): Failure | undefined {
  for (const field of ["desde", "hasta"] as const) {
    if (!validDate(dates[field], year.anio))
      return { field, message: "Indica una fecha válida de " + year.anio + " o del año anterior." };
  }
  if (dates.hasta < dates.desde) return { field: "hasta", message: "La fecha final debe ser igual o posterior al inicio." };
}

export function problem(error: unknown): Failure {
  if (error instanceof ApiError) {
    const body = error.problem as { code?: string; errors?: { desde?: unknown } } | null;
    if (body?.code === "PERIODO_EXISTENTE" || body?.code === "PERIODO_LIMITE_COMPARTIDO" ||
        body?.code === "PERIODO_SOLAPADO") {
      const details = body.errors?.desde;
      const message = Array.isArray(details) && typeof details[0] === "string" && details[0].trim() ? details[0]
        : body.code === "PERIODO_EXISTENTE" ? "Ya existe un periodo con esas fechas."
        : "Hay días en común con otro periodo del ejercicio. Revisa el calendario.";
      return { message: message + " Se conservó tu propuesta.", field: "desde", reload: true };
    }
    if (body?.code === "FECHAS_FUERA_EJERCICIO")
      return { message: "Usa fechas del ejercicio seleccionado o del año anterior.", field: "desde" };
    if (body?.code === "AUDITORIA_NO_DISPONIBLE")
      return { message: "No se guardó el cambio porque falló la auditoría. Inténtalo de nuevo más tarde." };
    if (error.status === 404)
      return { message: "El periodo o ejercicio ya no está disponible. Revisa el calendario.", reload: true };
    if (error.status === 409)
      return { message: "No se aplicó la acción. Revisa el estado vigente antes de decidir de nuevo.", reload: true };
    if (error.status === 400 || error.status === 422)
      return { message: "La API rechazó la solicitud. Revisa el ejercicio y las fechas." };
  }
  return { message: "No se pudo confirmar la operación. Consulta el calendario antes de repetirla.", reload: true };
}
