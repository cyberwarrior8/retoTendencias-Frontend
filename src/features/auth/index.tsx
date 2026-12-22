import { useEffect, useRef, useState } from "react";
import type { components } from "../../shared/api/contract/openapi";
import { Brand, SymbolIcon } from "../../shared/ui/Symbol";
import { explicitEntry } from "../../shared/auth/entry";
import "./access.css";

const messages = {
  loading: ["Comprobando acceso", "Estamos consultando tu sesión."],
  anonymous: ["Acceso institucional", "Identifica tu institución e ingresa con tu cuenta."],
  expired: ["Sesión vencida", "Vuelve a identificarte. Revisa el estado de cualquier cambio pendiente antes de repetirlo."],
  forbidden: ["Acceso denegado", "Tu cuenta no tiene acceso. Consulta con el administrador de tu institución o usa otra cuenta."],
  failed: ["No se pudo verificar el acceso", "Revisa tu conexión y vuelve a intentarlo. Comprueba los cambios pendientes antes de repetirlos."],
  configuration: ["Acceso sin configurar", "Solicita al administrador que revise el proveedor de identidad y la dirección de la API."],
};

type Result = { term: string; code?: string; failed?: boolean };

async function lookup(base: string, term: string, signal: AbortSignal): Promise<Result> {
  const response = await fetch(base + "/acceso/institucion", {
    method: "POST", credentials: "omit", cache: "no-store", redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ institucion: term } satisfies components["schemas"]["ConsultaAcceso"]),
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  });
  if (!response.ok) throw new Error("Directorio no disponible");
  const { codigo }: components["schemas"]["ResultadoAcceso"] = await response.json();
  if (codigo === null) return { term };
  if (typeof codigo !== "string" || !/^[A-Z0-9_-]+$/.test(codigo)) throw new Error("Código inválido");
  return { term, code: codigo };
}

export function Access({ status, base, login, retry }: {
  status: keyof typeof messages;
  base?: string;
  login?: (entry: string, username: string) => void;
  retry?: () => void;
}) {
  const platform = explicitEntry(location.pathname) === "plataforma";
  const title = useRef<HTMLHeadingElement>(null);
  const [term, change] = useState("");
  const [user, identify] = useState("");
  const [result, resolve] = useState<Result>();
  const [attempt, repeat] = useState(0);
  const [checking, setChecking] = useState(false);
  const active = useRef<AbortController | null>(null);
  const name = term.trim();
  const match = result?.term === name ? result : undefined;
  const valid = !!match?.code;
  const pending = !!name && (!match || checking);
  useEffect(() => {
    if (status !== "loading" && status !== "anonymous") title.current?.focus();
  }, [status]);
  useEffect(() => {
    if (platform || !name || !base) return;
    const request = new AbortController();
    active.current = request;
    const timer = window.setTimeout(async () => {
      try {
        const value = await lookup(base, name, request.signal);
        if (!request.signal.aborted) resolve(value);
      } catch {
        if (!request.signal.aborted) resolve({ term: name, failed: true });
      }
    }, 320);
    return () => {
      window.clearTimeout(timer);
      request.abort();
    };
  }, [platform, name, base, attempt]);

  async function submit() {
    if (!login || !user.trim() || checking) return;
    if (platform) return login("plataforma", user.trim());
    const signal = active.current?.signal;
    if (!base || !valid || !signal || signal.aborted) return;
    setChecking(true);
    try {
      const fresh = await lookup(base, name, signal);
      if (signal.aborted) return;
      if (!fresh.code || fresh.code !== match?.code) {
        resolve({ term: name, failed: !!fresh.code });
        return;
      }
      login("institucion." + fresh.code, user.trim());
    } catch {
      if (!signal.aborted) resolve({ term: name, failed: true });
    } finally {
      if (!signal.aborted) setChecking(false);
    }
  }

  const [heading, message] = platform && status === "anonymous"
    ? ["Acceso de plataforma", "Ingresa con tu cuenta de administración de plataforma."]
    : messages[status];
  const feedback = !name ? "" : pending ? "Buscando institución…" : valid ? "Institución verificada"
    : match?.failed ? "No se pudo consultar el directorio." : "Institución no encontrada. Revisa el nombre o la sigla.";
  return (
    <main className="access" data-entry={platform ? "platform" : "institution"}>
      <div className="access-scene">
        <Brand />
        <p>Plan Anual de Compras<br />y Contrataciones</p>
      </div>
      <section className="access-body">
        <div className="access-panel">
          <h1 ref={title} tabIndex={-1}>{heading}</h1>
          <p role="status">{message}</p>
          {status !== "loading" && login && (
            <form onSubmit={e => { e.preventDefault(); void submit(); }}>
              {!platform && <>
                <label htmlFor="institution">Institución</label>
                <div className="entry-field">
                  <SymbolIcon name="bank" />
                  <input id="institution" required autoComplete="organization" maxLength={200}
                    placeholder="Sigla o nombre" value={term} readOnly={checking}
                    aria-describedby="institution-status" aria-invalid={!!match && !valid}
                    onChange={e => {
                      if (e.target.value.trim() !== name) resolve(undefined);
                      change(e.target.value);
                    }} />
                  {name && !pending && <span className={valid ? "verified" : "error"}>
                    <SymbolIcon name={valid ? "check" : "cross"} />
                  </span>}
                </div>
                <div className={"lookup " + (pending ? "" : valid ? "verified" : "error")}
                  id="institution-status" role="status" aria-atomic="true">{feedback}
                  {match?.failed && <button className="link" type="button"
                    onClick={() => { resolve(undefined); repeat(n => n + 1); }}>Volver a consultar</button>}
                </div>
              </>}
              <label htmlFor="username">Usuario o correo electrónico</label>
              <div className="entry-field">
                <SymbolIcon name="user" />
                <input id="username" autoComplete="username" autoCapitalize="none" spellCheck={false}
                  required value={user} readOnly={checking} maxLength={254}
                  placeholder="Usuario o correo" onChange={e => identify(e.target.value)} />
              </div>
              <button className="primary" disabled={checking || !user.trim() || (!platform && !valid)}>
                {status === "forbidden" ? "Usar otra cuenta" : "Iniciar sesión"}<SymbolIcon name="arrow" />
              </button>
              {status === "failed" && <button type="button" onClick={retry}>Reintentar</button>}
            </form>
          )}
          {status !== "loading" && <a className="entry-switch" href={(platform ? "/institucion" : "/plataforma") + location.hash}>
            <SymbolIcon name={platform ? "bank" : "shield"} />
            {platform ? "Acceso institucional" : "Acceso de plataforma"}
          </a>}
        </div>
      </section>
    </main>
  );
}
