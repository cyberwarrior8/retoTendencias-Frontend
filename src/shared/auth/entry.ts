// La raíz permite retomar la sesión de la pestaña. Las entradas explícitas fijan su ámbito.
export function explicitEntry(pathname: string) {
  const path = pathname.replace(/\/+$/, "");
  if (path === "/plataforma") return "plataforma";
  if (path === "/institucion") return "institucion";
  return null;
}
