import { useEffect, useRef } from "react";

const messages = {
  loading: ["Comprobando acceso", "Estamos consultando tu sesión."],
  anonymous: ["Acceso institucional", "Ingresa con la cuenta de tu institución para consultar el plan anual de compras y contrataciones."],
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
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus(); }, [status]);
  const [heading, message] = messages[status];
  return (
    <main className="access">
      <section className="surface">
        <div className="product"><span aria-hidden="true" className="mark">P</span> PACC</div>
        <h1 ref={title} tabIndex={-1}>{heading}</h1>
        <p role="status">{message}</p>
        {status !== "loading" && login && (
          <div className="actions">
            {status === "failed" && <button onClick={retry}>Reintentar</button>}
            <button className="primary" onClick={login}>
              {status === "forbidden" ? "Usar otra cuenta" : "Iniciar sesión"}
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
