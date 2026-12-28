import { labels } from "./index";
import { reportScope } from "../../shared/auth/reports";

export const sections = [
  { id: "inicio", label: "Mi acceso", permission: "sesion.consultar" },
  { id: "avisos", label: "Avisos", permission: "requerimientos.consultar" },
  { id: "requerimientos", label: labels.requerimientos, permission: "requerimientos.consultar" },
  { id: "correcciones", label: labels.correcciones, permission: "requerimientos.consultar" },
  { id: "bandeja", label: "Aprobaciones", permission: "aprobaciones.consultar" },
  { id: "catalogo", label: labels.catalogo, permission: "catalogo.consultar" },
  { id: "techos", label: labels.techos, permission: "techos.consultar" },
  { id: "panel", label: "Panel de ejecución", permission: "reportes.consultar" },
  { id: "reportes", label: "Reporte de compras", permission: "reportes.consultar" },
  { id: "auditoria", label: "Auditoría", permission: "auditoria.consultar" },
  { id: "instituciones", label: "Instituciones", permission: "instituciones.consultar" },
  { id: "usuarios", label: "Usuarios y roles", permission: "usuarios.administrar" },
  { id: "organizacion", label: "Organización", permission: "organizacion.administrar" },
  { id: "consolidacion", label: "Consolidación", permission: "planes.consolidar" },
  { id: "versiones", label: "Versiones del plan", permission: "planes.consultar" },
  { id: "compras", label: "Solicitudes de compra", permission: "compras.consultar" },
  { id: "periodos", label: "Periodos", permission: "periodos.administrar" },
] as const;

export function navigation(
  permissions: readonly string[], hash: string, platform = false, department: string | null = null, role?: string,
) {
  const menu = sections.filter(({ id, permission }) => {
    if (platform && id !== "inicio" && id !== "instituciones") return false;
    if (id === "avisos") return permissions.includes(permission) && (
      (role === "planificador" && department !== null) ||
      (permissions.includes("aprobaciones.consultar") &&
        ((role === "director" && department !== null) || (role === "presupuesto" && department === null)))
    );
    if (id === "correcciones") return role === "planificador" && !!department && permissions.includes(permission);
    if (id === "bandeja" && !permissions.includes("requerimientos.consultar")) return false;
    if (id === "auditoria") return role === "auditor" && department === null && permissions.includes(permission);
    if (id === "panel" || id === "reportes") return reportScope(role, department) && permissions.includes(permission);
    if (id === "organizacion" && department !== null) return false;
    if (id === "versiones") return department === null && permissions.includes(permission);
    if (id === "compras") return role === "compras" && department === null && permissions.includes(permission);
    if (id === "consolidacion") return role === "administrador" && department === null &&
      permissions.includes(permission) && permissions.includes("planes.consultar") &&
      (permissions.includes("periodos.consultar") || permissions.includes("periodos.administrar"));
    if (id === "periodos") return permissions.includes("periodos.consultar") ||
      (department === null && permissions.includes(permission));
    return permissions.includes(permission) || (id === "usuarios" && permissions.includes("usuarios.consultar"));
  });
  const current = hash === "#configuracion" && permissions.includes("sesion.consultar")
    ? { id: "configuracion", label: "Configuración", permission: "sesion.consultar" } as const
    : menu.find(({ id }) => "#" + id === (hash || "#inicio"));
  return { menu, current };
}

export function destination(hash: unknown) {
  if (hash === "#configuracion") return hash;
  return typeof hash === "string" && sections.some(({ id }) => "#" + id === hash)
    ? hash : "#inicio";
}
