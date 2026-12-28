import { parseExact } from "./contract/numbers";

export type AccessFailure = "expired" | "forbidden";

export class ApiError extends Error {
  constructor(readonly status: number, readonly problem: unknown) {
    super("La API no confirmó la operación");
  }
}

// Una instancia por sesión autorizada. Nunca reutilizarla al cambiar el contexto.
export function createClient(
  base: string,
  accessToken: string | (() => Promise<string>),
  signal: AbortSignal,
  rejectAccess: (reason: AccessFailure) => void,
  entry?: string,
) {
  return async function request<T>(
    route: string,
    decode: (value: unknown) => T,
    options: RequestInit & { expectedStatus?: number; parseJson?: (text: string) => unknown; readBinary?: (response: Response) => Promise<Blob> } = {},
  ): Promise<T> {
    const { expectedStatus, parseJson, readBinary, ...init } = options;
    const requestSignal = init.signal ? AbortSignal.any([signal, init.signal]) : signal;
    requestSignal.throwIfAborted();
    const root = new URL(base + "/");
    const url = new URL(route, root);
    if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname))
      throw new Error("Destino de API inválido");
    const headers = new Headers(init.headers);
    const token = typeof accessToken === "string" ? accessToken : await accessToken();
    requestSignal.throwIfAborted();
    headers.set("Authorization", "Bearer " + token);
    if (entry && url.pathname === root.pathname + "sesion") headers.set("X-Pacc-Entrada", entry);
    const response = await fetch(url, {
      ...init, headers, signal: requestSignal, cache: "no-store", redirect: "error", credentials: "omit",
    });
    requestSignal.throwIfAborted();
    if (response.status === 401 || response.status === 403) {
      rejectAccess(response.status === 401 ? "expired" : "forbidden");
      throw new ApiError(response.status, null);
    }
    if (expectedStatus !== undefined && response.status !== expectedStatus) throw new ApiError(response.status, null);
    // El inicio y las revalidaciones de sesión deben interpretar los mismos identificadores.
    // Si el navegador carece de JSON.rawJSON, readSession aún rechaza números no seguros.
    const parse = url.pathname === root.pathname + "sesion" && "rawJSON" in JSON && "isRawJSON" in JSON
      ? parseExact : parseJson;
    const body = response.status === 204 ? null
      : response.ok && readBinary ? await readBinary(response)
      : response.ok && parse ? parse(await response.text()) : await response.json();
    requestSignal.throwIfAborted();
    if (!response.ok) throw new ApiError(response.status, body);
    return decode(body);
  };
}

export type ApiClient = ReturnType<typeof createClient>;
