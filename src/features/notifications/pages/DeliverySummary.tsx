import { useEffect, useState } from "react";
import { usePortal } from "../../../shared/auth/context";
import { notices, type readDelivery } from "../api/notices";

export function DeliverySummary() {
  const { api } = usePortal();
  const [refresh, setRefresh] = useState(0);
  const [counts, setCounts] = useState<ReturnType<typeof readDelivery> | null>();
  useEffect(() => {
    const request = new AbortController();
    setCounts(undefined);
    void notices(api, request.signal).delivery().then(
      data => { if (!request.signal.aborted) setCounts(data); },
      () => { if (!request.signal.aborted) setCounts(null); },
    );
    return () => request.abort();
  }, [api, refresh]);

  return <section className="home-task" aria-labelledby="delivery-title">
    <div>
      <h3 id="delivery-title">Avisos de la institución</h3>
      {counts ? <>
        <dl>
          <div><dt>Pendiente de asignación</dt><dd>{counts.sinAsignar}</dd></div>
          <div><dt>Correos por enviar</dt><dd>{counts.pendientes}</dd></div>
          <div><dt>Envíos fallidos o sin confirmar</dt><dd>{counts.fallidos}</dd></div>
        </dl>
        {counts.sinAsignar > 0 && <p role="status">Hay solicitudes sin aprobador.
          Revisa los responsables en <a href="#organizacion">Organización</a> y los permisos de aprobación.</p>}
      </> : <p role="status">{counts === null ? "No se pudieron consultar los envíos." : "Consultando envíos…"}</p>}
    </div>
    <button disabled={counts === undefined} onClick={() => setRefresh(n => n + 1)}>Actualizar avisos</button>
  </section>;
}
