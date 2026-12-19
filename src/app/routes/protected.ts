import { labels } from "./index";

export const sections = [
  { id: "inicio", label: "Mi acceso", permission: "sesion.consultar" },
  { id: "requerimientos", label: labels.requerimientos, permission: "requerimientos.consultar" },
  { id: "correcciones", label: labels.correcciones, permission: "requerimientos.editar" },
  { id: "bandeja", label: labels.bandeja, permission: "aprobaciones.consultar" },
  { id: "catalogo", label: labels.catalogo, permission: "catalogo.consultar" },
  { id: "techos", label: labels.techos, permission: "techos.consultar" },
  { id: "instituciones", label: "Instituciones", permission: "instituciones.consultar" },
  { id: "usuarios", label: "Usuarios y roles", permission: "usuarios.administrar" },
  { id: "organizacion", label: "Organización", permission: "organizacion.administrar" },
  { id: "periodos", label: "Periodos", permission: "periodos.administrar" },
] as const;

export function navigation(
  permissions: readonly string[], hash: string, platform = false, department: string | null = null,
) {
  const menu = sections.filter(({ id, permission }) =>
    (id !== "organizacion" || department === null) &&
    (!platform || id === "inicio" || id === "instituciones") &&
    (permissions.includes(permission) || (id === "usuarios" && permissions.includes("usuarios.consultar"))));
  const current = menu.find(({ id }) => "#" + id === (hash || "#inicio"));
  return { menu, current };
}

export function destination(hash: unknown) {
  return typeof hash === "string" && sections.some(({ id }) => "#" + id === hash)
    ? hash : "#inicio";
}
