import { ApiError } from "../../../shared/api/client";
import { editable, type Issue } from "./lines";
import { labels } from "./headers";

const messages: Record<string, string> = {
  INSUMO_INACTIVO: "El insumo ya no está vigente. Selecciona otro insumo del catálogo antes de guardar.",
  INSUMO_ACTUALIZADO: "Cambió la vigencia del catálogo. Vuelve a seleccionar los insumos afectados y verifica los códigos.",
  DERIVADO_DISCREPANTE: "Los códigos no coinciden con el catálogo. Selecciona el insumo de nuevo.",
  PERIODO_NO_DISPONIBLE: "El periodo está cerrado, suspendido o fuera de plazo. Se conservan tus datos.",
  REVISION_OBSOLETA: "Otra sesión modificó el borrador. Se conserva tu propuesta.",
  ESTADO_NO_EDITABLE: "El requerimiento ya no es un borrador. Consulta los envíos en revisión.",
  TRANSICION_NO_DISPONIBLE: "El estado actual no admite este envío. Consulta los envíos en revisión.",
  CABECERA_INCOMPLETA: "Completa la cabecera del borrador antes de enviar.",
  REFERENCIA_NO_DISPONIBLE: "Actualiza las referencias de la cabecera del borrador.",
  DETALLE_INCOMPLETO: "Cada línea necesita rubro, precio y cantidad anual positivos. Revisa también el total.",
  AUDITORIA_NO_DISPONIBLE: "La auditoría no está disponible. La operación se revirtió. Inténtalo más tarde.",
  CONFLICTO_IDEMPOTENCIA: "La referencia corresponde a otra operación. Comprueba la versión actual del borrador.",
};

// Un fallo de red o un error inesperado requiere consultar el UUID antes de permitir otra escritura.
export function rejection(error: unknown): Issue | undefined {
  if (!(error instanceof ApiError)) return;
  const body = error.problem as { code?: string; errors?: Record<string, unknown> } | null;
  const code = body?.code;
  if (error.status >= 500 && code !== "AUDITORIA_NO_DISPONIBLE") return;
  const [name, details] = Object.entries(body?.errors ?? {})[0] ?? [];
  const detail = Array.isArray(details) && typeof details[0] === "string" ? details[0] : "";
  const match = /^lineas\[(\d+)\]\.(\w+)$/.exec(name);
  const field = editable.find(f => f === match?.[2]);
  const row = match ? Number(match[1]) : undefined;
  const header = Object.keys(labels).find(k => k === name) as keyof typeof labels | undefined;
  let message = code && Object.hasOwn(messages, code) ? messages[code] : detail || "No se aplicó el cambio. Revisa los datos.";
  if (header) message += " Campo pendiente de revisión en " + labels[header] + ".";
  if (code === "TECHO_NO_CONFIGURADO" || code === "PRESUPUESTO_INSUFICIENTE") {
    const fallback = code === "TECHO_NO_CONFIGURADO" ? "Falta configurar el techo." : "El saldo del techo es insuficiente.";
    message = (detail || fallback) + " El requerimiento sigue en borrador.";
  }
  if (error.status === 404) message = "El borrador no está disponible. Actualiza la lista.";
  return { code, message, row, field };
}
