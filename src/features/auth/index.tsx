import { useEffect, useRef } from "react";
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

export function Access({ status, login, retry }: {
  status: keyof typeof messages;
  login?: () => void;
  retry?: () => void;
}) {
  const platform = explicitEntry(location.pathname) === "plataforma";
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (status !== "loading") title.current?.focus();
  }, [status]);

  const [heading, message] = platform && status === "anonymous"
    ? ["Acceso de plataforma", "Ingresa con tu cuenta de administración de plataforma."]
    : messages[status];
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
            <div className="access-actions">
              <button type="button" className="primary" onClick={login}>
                {status === "forbidden" ? "Usar otra cuenta" : "Iniciar sesión"}<SymbolIcon name="arrow" />
              </button>
              {status === "failed" && <button type="button" onClick={retry}>Reintentar</button>}
            </div>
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
