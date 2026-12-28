import { useEffect, useRef } from "react";
import { Brand, SymbolIcon } from "../../shared/ui/Symbol";
import { explicitEntry, readReturn } from "../../shared/auth/entry";
import "./access.css";

const messages = {
  closing: ["Cerrando sesión…", "Espera mientras terminamos esta sesión."],
  closeExpired: ["No pudimos confirmar el cierre de sesión.", "La autorización de esta pestaña ya no es válida. La sesión del proveedor podría seguir activa. Vuelve a identificarte."],
  closeFailed: ["No pudimos confirmar el cierre de sesión.", "Revisa tu conexión y vuelve a intentarlo."],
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
  const platform = location.pathname === "/callback" ? readReturn().platform : explicitEntry(location.pathname) === "plataforma";
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (status !== "loading") title.current?.focus();
  }, [status]);

  const [heading, message] = platform && status === "anonymous"
    ? ["Acceso de plataforma", "Ingresa con tu cuenta de administración de plataforma."]
    : platform && status === "forbidden"
      ? ["Acceso denegado", "Usa otra cuenta de administración de plataforma."]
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
          {status === "closing" && <button type="button" className="primary" disabled>Cerrando sesión…</button>}
          {status === "closeFailed" && <div className="access-actions">
            <button type="button" className="primary" onClick={retry}>Reintentar</button>
          </div>}
          {status !== "loading" && login && (
            <div className="access-actions">
              <button type="button" className="primary" onClick={login}>
                {status === "forbidden" ? "Usar otra cuenta" : status === "closeExpired" ? "Volver al acceso" : "Iniciar sesión"}<SymbolIcon name="arrow" />
              </button>
              {status === "failed" && <button type="button" onClick={retry}>Reintentar</button>}
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
