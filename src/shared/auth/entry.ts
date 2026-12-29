// La raíz permite retomar la sesión de la pestaña. Las entradas explícitas fijan su ámbito.
export function explicitEntry(pathname: string) {
  const path = pathname.replace(/\/+$/, "");
  if (path === "/plataforma") return "plataforma";
  if (path === "/institucion") return "institucion";
  return null;
}

// Solo orienta el aspecto y el reintento antes de que el proveedor confirme la entrada.
const returnKey = "pacc.retorno";
export function loginHome(platform: boolean) {
  return platform ? "/plataforma#inicio" : "/#inicio";
}

export function rememberReturn(platform: boolean) {
  sessionStorage.setItem(returnKey, loginHome(platform));
}

export function readReturn() {
  try {
    const origin = sessionStorage.getItem(returnKey) ?? "";
    return { platform: origin.startsWith("/plataforma#") };
  } catch {
    return { platform: false };
  }
}

export function forgetReturn() {
  try { sessionStorage.removeItem(returnKey); } catch { /* La referencia no otorga acceso. */ }
}
