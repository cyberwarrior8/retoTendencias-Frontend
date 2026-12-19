function endpoint(configured: string | undefined, local: string) {
  const url = new URL(configured || (import.meta.env.DEV ? local : ""));
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (
    url.username || url.password || url.search || url.hash ||
    (url.protocol !== "https:" && !(import.meta.env.DEV && loopback && url.protocol === "http:"))
  ) throw new Error("Configuración de acceso inválida");
  return url.href.replace(/\/$/, "");
}

export function accessConfig() {
  const clientId = import.meta.env.VITE_OIDC_CLIENT_ID || (import.meta.env.DEV && "pacc-spa");
  if (!clientId) throw new Error("Falta el identificador del cliente");
  return {
    api: endpoint(import.meta.env.VITE_API_BASE_URL, "http://127.0.0.1:15080/api/v1"),
    authority: endpoint(import.meta.env.VITE_OIDC_AUTHORITY, "http://127.0.0.1:18080/realms/pacc"),
    clientId,
  };
}
