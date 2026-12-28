// GET /api/v1/sesion · SEC-01-01, e7b6c47
import { id } from "./id";
import { numberLiteral } from "./numbers";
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

export function readSession(value: unknown, subject: string): Session {
  const data = value as Record<string, unknown> | null;
  if (!data || !nonempty(data.sujeto) || data.sujeto !== subject ||
    !nonempty(data.institucion) || !nonempty(data.rol) ||
    !Array.isArray(data.permisos) || !data.permisos.every(nonempty) ||
    !data.permisos.includes("sesion.consultar")) {
    throw new Error("Sesión incompatible");
  }
  // BE-01-02 reserva el ámbito 0 para el registro de instituciones.
  const tenantId = numberLiteral(data.tenantId);
  const platform = (tenantId === 0 || tenantId === "0") &&
    data.rol === "plataforma" && data.permisos.includes("instituciones.plataforma") &&
    data.departamentoId === null;
  return {
    sujeto: data.sujeto,
    institucion: data.institucion,
    tenantId: platform ? "0" : id(tenantId),
    departamentoId: data.departamentoId === null ? null : id(numberLiteral(data.departamentoId)),
    ...(data.departamentoId !== null && nonempty(data.departamento) ? { departamento: data.departamento } : {}),
    rol: data.rol,
    permisos: data.permisos,
  };
}

// El nombre es descriptivo. El alcance depende de los identificadores y de la autorización completa.
export function sameAccess(before: Session, after: Session) {
  const sorted = [...after.permisos].sort();
  return before.sujeto === after.sujeto && before.tenantId === after.tenantId &&
    before.departamentoId === after.departamentoId && before.rol === after.rol &&
    before.permisos.length === after.permisos.length &&
    [...before.permisos].sort().every((permission, i) => permission === sorted[i]);
}
