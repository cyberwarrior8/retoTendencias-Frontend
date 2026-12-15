import type { Scope } from "../../shared/auth/scope";
export const labels = {
  requerimientos: "Mis requerimientos",
  correcciones: "Correcciones",
  bandeja: "Bandeja de área",
  catalogo: "Catálogo",
  techos: "Techos y disponibilidad",
};
export type Route = keyof typeof labels;
export function routes(role: Scope["role"]): Route[] {
  return role === "Planificador"
    ? ["requerimientos", "correcciones", "catalogo", "techos"]
    : ["bandeja", "techos"];
}
export function resolve(role: Scope["role"], hash: string) {
  const menu = routes(role);
  return hash ? menu.find((id) => id === hash.slice(1)) : menu[0];
}
