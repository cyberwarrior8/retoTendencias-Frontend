import { id } from "../../../shared/api/contract/id";
import { numberLiteral } from "../../../shared/api/contract/numbers";
import type { components } from "../../../shared/api/contract/openapi";

export type ReviewEvent = components["schemas"]["RegistroRevision"] & { revision: string };

export const reviewStates: Record<string, string> = {
  borrador: "Borrador", observado: "Observado", corregido: "Corregido", rechazado: "Rechazado",
  en_revision: "En revisión", aprobado_area: "Aprobado por el área", aprobado_presupuesto: "Aprobado por Presupuesto",
};

export const reviewActions: Record<string, string> = {
  Crear: "Creación", GuardarLineas: "Detalle guardado", EditarCabecera: "Cabecera guardada",
  EnviarRevision: "Envío a revisión", Observar: "Observación", Corregir: "Corrección",
  Rechazar: "Rechazo", AprobarArea: "Aprobación de área", AprobarPresupuesto: "Aprobación de Presupuesto",
};

const text = (value: unknown) => typeof value === "string" && !!value.trim();

// La cronología contiene todas las revisiones, incluidas las ediciones sin transición.
export function readHistory(value: unknown): ReviewEvent[] {
  if (!Array.isArray(value) || !value.length) throw new Error("Historial vacío");
  return value.map((item: ReviewEvent, i) => {
    const revision = id(numberLiteral(item?.revision));
    if (revision !== String(i + 1) || item.estadoAnterior !== (i ? value[i - 1].estado : null) ||
        !text(item.autor) || !text(item.instante) || !Number.isFinite(Date.parse(item.instante)) ||
        !text(item.accion) || !Object.hasOwn(reviewActions, item.accion) ||
        !text(item.estado) || !Object.hasOwn(reviewStates, item.estado) ||
        (item.ubicacion != null && (item.accion !== "Observar" || !text(item.ubicacion))) ||
        (item.motivo !== null && !text(item.motivo)) ||
        (["Observar", "Rechazar"].includes(item.accion) && !item.motivo)) {
      throw new Error("Historial de revisiones incompleto");
    }
    return { ...item, revision };
  });
}
