import type { ApiClient } from "../../../shared/api/client";
import { id } from "../../../shared/api/contract/id";
import { numberLiteral, parseExact } from "../../../shared/api/contract/numbers";
import type { components } from "../../../shared/api/contract/openapi";
import { readHistory } from "../../requisitions/api/reviews";

export const emailStatus = {
  pendiente: "Correo pendiente", enviando: "Correo en proceso", enviado: "Correo enviado",
  fallido: "Falló el envío del correo. Se volverá a intentar.", agotado: "Falló el último intento de enviar el correo.",
  incierto: "Entrega del correo sin confirmar", cancelado: "Envío de correo cancelado",
};
export type Notice = components["schemas"]["Aviso"] & {
  id: string; revision: string; estadoCorreo: keyof typeof emailStatus; intentos: number;
};
export type Inbox = { noLeidos: number; avisos: Notice[]; siguiente: string | null };

const actions = ["EnviarRevision", "AprobarArea", "Observar", "Rechazar", "AprobarPresupuesto"];
const timestamp = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value));
const resource = (key: string) => "requerimientos/" + encodeURIComponent(key) + "/cronologia";

export function readNotice(value: unknown, previous?: Notice, marked = false): Notice {
  const data = value as Notice;
  const key = data?.requerimientoId;
  if (typeof key !== "string" || !/^[a-zA-Z0-9_-]+$/.test(key) ||
      data.enlace !== "/api/v1/" + resource(key) || !actions.includes(data.accion) ||
      !timestamp(data.creado) || (data.leido !== null && !timestamp(data.leido)) ||
      typeof data.estadoCorreo !== "string" || !Object.hasOwn(emailStatus, data.estadoCorreo) ||
      !Number.isInteger(data.intentos) || data.intentos < 0 || data.intentos > 3)
    throw new Error("Aviso inválido");
  const notice = { ...data, id: id(numberLiteral(data.id)), revision: id(numberLiteral(data.revision)) };
  if ((marked && !notice.leido) || (previous && (notice.id !== previous.id ||
      key !== previous.requerimientoId || notice.revision !== previous.revision ||
      notice.accion !== previous.accion || notice.creado !== previous.creado ||
      (previous.leido && previous.leido !== notice.leido))))
    throw new Error("No se pudo verificar la respuesta del aviso");
  return notice;
}

function count(value: unknown) {
  if (typeof value === "string" && /^(0|[1-9]\d{0,9})$/.test(value)) value = Number(value);
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > 2147483647)
    throw new Error("Cantidad de avisos inválida");
  return value;
}

export function readDelivery(value: unknown) {
  const data = value as components["schemas"]["GestionAvisos"];
  return { sinAsignar: count(data?.sinAsignar), pendientes: count(data?.pendientes), fallidos: count(data?.fallidos) };
}

const limit = 10;
export function readInbox(value: unknown, before?: string): Inbox {
  const data = value as components["schemas"]["PaginaAvisos"];
  if (!Array.isArray(data?.avisos) || data.avisos.length > limit) throw new Error("Bandeja inválida");
  const avisos = data.avisos.map(item => readNotice(item));
  let last = before;
  for (const item of avisos) {
    if (last && BigInt(item.id) >= BigInt(last)) throw new Error("Orden de avisos inválido");
    last = item.id;
  }
  const siguiente = data.siguiente === null ? null : id(numberLiteral(data.siguiente));
  if (siguiente && (avisos.length !== limit || siguiente !== last)) throw new Error("Cursor inválido");
  return { avisos, siguiente, noLeidos: count(data.noLeidos) };
}

export function notices(api: ApiClient, signal: AbortSignal) {
  const options = () => ({
    parseJson: parseExact, signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  });
  return {
    delivery: () => api("avisos/gestion", readDelivery, options()),
    list: (before?: string) => api("avisos?limite=" + limit + (before ? "&antesDe=" + id(before) : ""),
      data => readInbox(data, before), options()),
    mark: (item: Notice) => api("avisos/" + item.id + "/lectura",
      data => readNotice(data, item, true), { ...options(), method: "PUT" }),
    async open(item: Notice) {
      const fresh = await api("avisos/" + item.id, data => readNotice(data, item), options());
      const events = await api(resource(fresh.requerimientoId), readHistory, options());
      if (!events.some(event => event.revision === fresh.revision && event.accion === fresh.accion))
        throw new Error("Historial sin el evento solicitado");
      return { fresh, events };
    },
  };
}
