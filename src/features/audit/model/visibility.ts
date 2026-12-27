import { parameterObject } from "../../../shared/api/contract/numbers";

import type { components } from "../../../shared/api/contract/openapi";

export type Snapshot = components["schemas"]["Instantanea"];
const amounts = new Set(["revision", "anio", "ejercicioId", "periodoId", "departamentoId", "proyectoId",
  "fuenteId", "areaId", "numeroLineas", "filas", "montoAnual", "monto", "disponible", "reservado", "total"]);
const flags = new Set(["activa", "activo", "tieneLogo"]);
const states = new Set(["activo", "invitado", "bloqueado", "desactivado", "ACTIVO", "INACTIVO", "abierto",
  "cerrado", "suspendido", "programado", "creado", "borrador", "en_revision", "observado", "corregido", "aprobado_area",
  "aprobado_presupuesto", "rechazado", "consolidado", "aprobado_autoridad", "publicado", "iniciado"]);
const roles = new Set(["sin_rol", "planificador", "director", "presupuesto", "autoridad", "consultor",
  "auditor", "administrador", "compras"]);

// La API aplica 028_consulta_auditoria y 031_procesos. Se mantiene oculto el texto libre.
function allowed(name: string, value: string | null) {
  if (amounts.has(name)) return value === null || /^-?\d+(?:\.\d+)?$/.test(value);
  if (flags.has(name)) return value === null || value === "true" || value === "false";
  if (name === "moneda") return value === null || /^[A-Z]{3}$/.test(value);
  if (name === "estado") return value === null || states.has(value);
  if (name === "rol") return value === null || roles.has(value);
  return false;
}

export function snapshot(data: unknown): Snapshot | null {
  if (data === null) return null;
  if (!parameterObject(data) || !parameterObject(data.valores) || typeof data.hayCamposRestringidos !== "boolean")
    throw new Error("Instantánea incompatible");
  const valores: Snapshot["valores"] = {};
  let hidden = data.hayCamposRestringidos;
  for (const [name, value] of Object.entries(data.valores)) {
    if ((typeof value === "string" || value === null) && allowed(name, value)) valores[name] = value;
    else hidden = true;
  }
  return { valores, hayCamposRestringidos: hidden };
}

export function changed(before: Snapshot | null, after: Snapshot | null) {
  const left = before?.valores ?? {};
  const right = after?.valores ?? {};
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].filter(name => left[name] !== right[name]);
}
