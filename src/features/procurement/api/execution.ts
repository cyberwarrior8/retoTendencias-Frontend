import { ApiError, type ApiClient } from "../../../shared/api/client";
import { parseExact } from "../../../shared/api/contract/numbers";
import type { Session } from "../../../shared/api/contract/session";
import { canConsult, canStart, check, type PurchaseRecord } from "../model/purchases";
import { readExecution, receipt, type Command, type Execution } from "../model/execution";
import { purchases } from "./purchases";

export function execution(api: ApiClient, session: Session, file: PurchaseRecord, lifetime: AbortSignal) {
  check(file.solicitud && canConsult(session));
  const path = "compras/solicitudes/" + file.solicitud.solicitudId + "/ejecucion";
  const options = () => ({ parseJson: parseExact, signal: AbortSignal.any([lifetime, AbortSignal.timeout(30_000)]) });
  return {
    verify: purchases(api, session, lifetime).verify,
    read: () => api(path, v => readExecution(v, file), options()),
    submit(data: Execution, sent: Command) {
      check(canStart(session) && data.solicitudId === file.solicitud?.solicitudId &&
        sent.expedienteId === data.expedienteId && sent.moneda === data.moneda);
      return api(path, v => receipt(v, data, sent), { ...options(), method: "POST",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(sent) });
    },
  };
}

const reasons: Record<string, string> = {
  CONFLICTO_IDEMPOTENCIA: "La referencia corresponde a otra operación. Revisa el historial.",
  PROCESO_NO_ELEGIBLE: "El proceso ya no admite registros. Consulta el expediente actualizado.",
  ORIGEN_INCOMPATIBLE: "El documento de origen ya no admite esta operación. Revisa la vía de la orden.",
  NUMERO_DUPLICADO: "Número duplicado. Ya existe un documento del mismo tipo y número en tu institución.",
  IMPORTE_EXCEDIDO: "El importe acumulado supera el saldo del origen. Revisa los registros confirmados.",
  CANTIDAD_EXCEDIDA: "La cantidad acumulada supera el saldo del origen. Revisa las unidades confirmadas.",
  MONEDA_INCOMPATIBLE: "La moneda no corresponde a esta solicitud. Actualiza el expediente.",
  FECHA_INCOMPATIBLE: "Revisa el ejercicio y la fecha del documento de origen.",
};

export function rejection(error: unknown) {
  if (!(error instanceof ApiError) || ![400, 404, 409, 422].includes(error.status)) return;
  if (error.status === 404) return "La solicitud, la partida o la referencia de origen no está disponible.";
  const code = (error.problem as { code?: string } | null)?.code;
  return code && Object.hasOwn(reasons, code) ? reasons[code] :
    "Se rechazó la propuesta. Comprueba los datos y el origen antes de intentarlo otra vez.";
}
