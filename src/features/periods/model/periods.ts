import { ApiError } from "../../../shared/api/client";
import { validDate, type Action, type Dates, type Period, type State, type Year } from "../api/periods";

export const stateNames: Record<State, string> = {
  creado: "Creado", abierto: "Abierto", suspendido: "Suspendido", cerrado: "Cerrado",
};
export const labels: Record<Action, string> = {
  abrir: "Abrir", suspender: "Suspender", cerrar: "Cerrar", reabrir: "Reabrir",
};
export const effects: Record<Action, string> = {
  abrir: "La captura quedará habilitada solo dentro del intervalo fiscal.",
  suspender: "La captura se detendrá hasta reabrir el periodo.",
  cerrar: "Se impedirá guardar nuevas capturas y modificar borradores en este periodo.",
  reabrir: "La captura volverá a estar disponible solo dentro del intervalo fiscal.",
};

export function interval({ desde, hasta }: Dates) {
  const civil = (date: string) => date.split("-").reverse().join("/");
  return civil(desde) + " – " + civil(hasta);
}

export function availability(period: Period) {
  if (period.admiteCaptura) return "Captura habilitada dentro del plazo fiscal.";
  if (period.estado === "abierto") return "Captura no disponible fuera del plazo fiscal.";
  if (period.estado === "creado") return "La captura requiere abrir el periodo.";
  return "Captura no disponible. El periodo está " + period.estado + ".";
}

export function difference(before: Period, after: Period) {
  if (before.revision !== after.revision)
    return "El periodo cambió desde la última consulta. Revisión " + before.revision + " → " +
      after.revision + " · " + stateNames[after.estado] + ".";
  if (before.enPlazo !== after.enPlazo) return "Cambió la vigencia del plazo fiscal.";
  return "";
}

export type Failure = { message: string; field?: keyof Dates; reload?: boolean };
export function validate(year: Year, dates: Dates): Failure | undefined {
  for (const field of ["desde", "hasta"] as const) {
    if (!validDate(dates[field], year.anio))
      return { field, message: "Indica una fecha válida del ejercicio " + year.anio + "." };
  }
  if (dates.hasta < dates.desde) return { field: "hasta", message: "La fecha final debe ser igual o posterior al inicio." };
}

export function problem(error: unknown): Failure {
  if (error instanceof ApiError) {
    const body = error.problem as { code?: string } | null;
    if (body?.code === "PERIODO_EXISTENTE")
      return { message: "Ya existe un periodo con esas fechas. Se conservó tu propuesta.", field: "desde", reload: true };
    if (body?.code === "FECHAS_FUERA_EJERCICIO")
      return { message: "Ambas fechas deben pertenecer al ejercicio seleccionado.", field: "desde" };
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
