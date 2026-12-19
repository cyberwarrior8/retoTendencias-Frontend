import { ApiError, type ApiClient } from "../../../shared/api/client";
import { parseExact } from "../../../shared/api/contract/numbers";
import { readSession, type Session } from "../../../shared/api/contract/session";
import { reportScope } from "../../../shared/auth/reports";
import { check, query, readOptions, readPanel, selection, type Filters, type Options } from "../model/panel";

export function reporting(api: ApiClient, session: Session) {
  const scope = session.departamentoId;
  check(session.tenantId !== "0" && reportScope(session.rol, scope) && session.permisos.includes("reportes.consultar"));
  const settings = (signal: AbortSignal) => ({
    signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]), parseJson: parseExact,
  });
  return {
    async verify(signal: AbortSignal) {
      const now = await api("sesion", raw => readSession(raw, session.sujeto), settings(signal));
      return now.tenantId === session.tenantId && now.institucion === session.institucion &&
        now.rol === session.rol && now.departamentoId === scope && now.permisos.includes("reportes.consultar");
    },
    options: (signal: AbortSignal) =>
      api("reportes/opciones", raw => readOptions(raw, scope), settings(signal)),
    panel(options: Options, filters: Filters, signal: AbortSignal) {
      const selected = selection(options, scope, filters);
      const path = "reportes/panel?" + query(filters, selected.period.moneda);
      return api(path, raw => readPanel(raw, selected, filters), settings(signal));
    },
  };
}

export function reportError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 404) return "El periodo o el departamento ya no está disponible. Actualiza las opciones.";
    if (error.status === 422) return "Revisa los filtros y asegúrate de que el corte no esté en el futuro.";
  }
  return "No se pudo verificar el panel. Revisa la conexión y vuelve a consultar.";
}
