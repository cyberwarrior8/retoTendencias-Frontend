// GET /api/v1/sesion · SEC-01-01, e7b6c47
import type { components } from "./openapi";

type Membership = components["schemas"]["SesionAutorizada"];
export type Session = Omit<Membership, "tenantId" | "departamentoId" | "permisos"> & {
  tenantId: string;
  departamentoId: string | null;
  permisos: readonly string[];
};

function nonempty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function id(value: unknown) {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0)
    return String(value);
  if (typeof value === "string" && /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n)
    return value;
  throw new Error("Identificador de sesión inválido");
}

export function readSession(value: unknown, subject: string): Session {
  const data = value as Record<string, unknown> | null;
  if (!data || !nonempty(data.sujeto) || data.sujeto !== subject ||
    !nonempty(data.institucion) || !nonempty(data.rol) ||
    !Array.isArray(data.permisos) || !data.permisos.every(nonempty) ||
    !data.permisos.includes("sesion.consultar")) {
    throw new Error("Sesión incompatible");
  }
  // BE-01-02 reserva el ámbito 0 para el registro de instituciones.
  const platform = (data.tenantId === 0 || data.tenantId === "0") &&
    data.rol === "plataforma" && data.permisos.includes("instituciones.plataforma") &&
    data.departamentoId === null;
  return {
    sujeto: data.sujeto,
    institucion: data.institucion,
    tenantId: platform ? "0" : id(data.tenantId),
    departamentoId: data.departamentoId === null ? null : id(data.departamentoId),
    rol: data.rol,
    permisos: data.permisos,
  };
}
