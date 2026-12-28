import { useFiscalRefresh } from "../model/useFiscalRefresh";
import { useEffect, useState } from "react";
import { usePortal } from "../../../shared/auth/context";
import { calendar, type Period } from "../api/periods";
import { availability, difference, interval } from "../model/periods";

// Cada comprobación vuelve a consultar el servidor. La escritura debe validar
// el periodo de nuevo dentro de su propia transacción.
export function CaptureWindow({ period, update }: { period: Period; update: (period: Period) => void }) {
  const { api, session } = usePortal();
  const [request, check] = useState(period);
  const [result, setResult] = useState<{ changed: string; current: Period } | "failed">();
  useFiscalRefresh(() => check({ ...period }));
  useEffect(() => {
    const controller = new AbortController();
    const service = calendar(api, session, controller.signal);
    service.current(request).then(current => {
      if (controller.signal.aborted) return;
      setResult({ current, changed: difference(request, current) });
      update(current);
    }).catch(() => {
      if (!controller.signal.aborted) setResult("failed");
    });
    return () => controller.abort();
  }, [api, session, request, update]);

  return <section className="surface capture-window">
    <h2>Periodo de captura</h2>
    <p>{interval(period)} <small>Zona fiscal {period.zonaHoraria}</small></p>
    {!result ? <p role="status">Comprobando la vigencia…</p>
      : result === "failed" ? <p className="error" role="alert">No se pudo verificar el periodo. La captura queda pendiente de comprobación.</p>
      : <p role="status">{result.changed} {availability(result.current)}</p>}
    <div className="actions">
      <a href="#periodos">Ver periodos</a>
      <button disabled={!result} onClick={() => { setResult(undefined); check({ ...period }); }}>
        Comprobar vigencia
      </button>
    </div>
  </section>;
}
