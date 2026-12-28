import { periodDates, shortKey, titleOf } from "../../../shared/references";
import { RequestRefs } from "../../../shared/ui/References";
import { useEffect, useRef, useState } from "react";
import { ApiError } from "../../../shared/api/client";
import { usePortal } from "../../../shared/auth/context";
import { ReviewHistory } from "../../requisitions/components/ReviewHistory";
import { reviewActions, reviewStates, type ReviewEvent } from "../../requisitions/api/reviews";
import { emailStatus, notices, type Inbox, type Notice } from "../api/notices";
import "./notices.css";

const clock = new Intl.DateTimeFormat("es-DO", {
  timeZone: "America/Santo_Domingo", dateStyle: "medium", timeStyle: "short",
});
const when = (date: string) => <time dateTime={date}>{clock.format(new Date(date))}</time>;
type Detail = { item: Notice; events: ReviewEvent[] };

export function Notifications() {
  const { api, session } = usePortal();
  const [inbox, setInbox] = useState<Inbox>();
  const [trail, setTrail] = useState<string[]>([]);
  const [detail, setDetail] = useState<Detail>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const request = useRef<AbortController | null>(null);
  const title = useRef<HTMLHeadingElement>(null);

  function begin() {
    request.current?.abort();
    request.current = new AbortController();
    setBusy(true);
    setError("");
    setStatus("");
    return request.current.signal;
  }

  async function load(page: string[], focus = true) {
    const signal = begin();
    setDetail(undefined);
    try {
      const data = await notices(api, signal).list(page.at(-1));
      if (signal.aborted) return;
      setInbox(data);
      setTrail(page);
      setStatus(data.avisos.length ? "Página " + (page.length + 1) + " actualizada." : "");
    } catch {
      if (!signal.aborted) {
        setInbox(undefined);
        setTrail(page);
        setError("No se pudieron consultar los avisos. Revisa la conexión y vuelve a intentar.");
      }
    } finally {
      if (!signal.aborted) {
        setBusy(false);
        if (focus) title.current?.focus();
      }
    }
  }

  useEffect(() => {
    void load([], false);
    return () => request.current?.abort();
  }, [api]);

  async function act(item: Notice, open: boolean) {
    const signal = begin();
    const service = notices(api, signal);
    try {
      const view = open ? await service.open(item) : undefined;
      let confirmed = view?.fresh ?? item;
      if (!confirmed.leido) confirmed = await service.mark(confirmed);
      if (signal.aborted) return;
      setInbox(data => data && {
        ...data, avisos: data.avisos.map(n => n.id === item.id ? confirmed : n),
        noLeidos: item.leido ? data.noLeidos : Math.max(0, data.noLeidos - 1),
      });
      if (view) setDetail({ item: confirmed, events: view.events });
      setStatus("Lectura confirmada para la revisión " + confirmed.revision + ".");
    } catch (e) {
      if (signal.aborted) return;
      if (e instanceof ApiError && e.status === 404) {
        setInbox(undefined);
        setError("El aviso o el requerimiento ya no está disponible para tu cuenta. Actualiza la bandeja.");
      } else {
        setError("No se pudo confirmar la operación. Actualiza la bandeja para comprobar la lectura.");
      }
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  useEffect(() => {
    if (detail || error) title.current?.focus();
  }, [detail, error]);

  const latest = detail?.events.at(-1);
  return <section className="surface inbox" aria-labelledby="inbox-title">
    <div className="inbox-heading">
      <h2 id="inbox-title" tabIndex={-1} ref={title}>{detail ? "Requerimiento" : "Bandeja de avisos"}</h2>
      <button disabled={busy} onClick={() => void load(trail)}>
        {detail ? "Volver a los avisos" : "Actualizar bandeja"}
      </button>
    </div>
    <p className="inbox-scope">{session.institucion}<small>Hora de Santo Domingo</small></p>
    {inbox && !detail && !busy && <p aria-live="polite">Avisos sin leer en total <strong>{inbox.noLeidos}</strong></p>}
    <div role="status">{busy ? "Consultando…" : status}</div>
    {error && <p role="alert">{error}</p>}
    {detail && latest ? <>
      <NoticeReference item={detail.item} />
      <p>Aviso de la revisión {detail.item.revision}. {reviewActions[detail.item.accion]}</p>
      {detail.events.filter(event => event.revision === detail.item.revision && event.accion === "Observar")
        .map(event => <div key={event.revision} className="review-note">
          {event.ubicacion && <strong>{event.ubicacion}</strong>}
          <p>{event.motivo}</p>
        </div>)}
      {detail.item.revision !== latest.revision && <p>El requerimiento cambió después del aviso.</p>}
      <p><strong>Estado actual {reviewStates[latest.estado]}. Revisión {latest.revision}</strong></p>
      <ReviewHistory events={detail.events} />
    </> : <>
      {inbox?.avisos.length === 0 && <p>{trail.length ? "No hay más avisos disponibles." : "No tienes avisos."}</p>}
      {inbox && inbox.avisos.length > 0 && <ul className="inbox-items" aria-label="Avisos recibidos">
        {inbox.avisos.map(item => <li key={item.id}>
          <div>
            <strong className={item.leido ? "" : "unread"}>{item.leido ? "Leído" : "Sin leer"}</strong>
            <small>{when(item.creado)}</small>
            <h3>{reviewActions[item.accion]}. Revisión {item.revision}</h3>
            <NoticeReference item={item} />
            <small>{emailStatus[item.estadoCorreo]}</small>
            <small>{item.intentos} {item.intentos === 1 ? "intento" : "intentos"}</small>
            {item.leido && <small>Lectura confirmada el {when(item.leido)}</small>}
          </div>
          <div className="inbox-buttons">
            <button disabled={busy} onClick={() => void act(item, true)}
              aria-label={"Abrir requerimiento " + item.requerimientoId + ", revisión " + item.revision}>
              Abrir requerimiento
            </button>
            {!item.leido && <button disabled={busy} onClick={() => void act(item, false)}
              aria-label={"Marcar como leído " + item.requerimientoId + ", revisión " + item.revision}>
              Marcar como leído
            </button>}
          </div>
        </li>)}
      </ul>}
      {(trail.length > 0 || inbox?.siguiente) && <div className="pager">
        <button disabled={busy || !trail.length} onClick={() => void load(trail.slice(0, -1))}>Anterior</button>
        <strong>Página {trail.length + 1}</strong>
        <button disabled={busy || !inbox?.siguiente}
          onClick={() => inbox?.siguiente && void load([...trail, inbox.siguiente])}>Siguiente</button>
      </div>}
    </>}
  </section>;
}

function NoticeReference({ item }: { item: Notice }) {
  const context = [titleOf(item.contexto?.departamento, ""), periodDates(item.contexto)].filter(Boolean).join(", ");
  return <>
    {context && <span>{context}</span>}
    <small>Solicitud {shortKey(item.requerimientoId)}</small>
    <RequestRefs row={item} extra={{ Aviso: item.id }} />
  </>;
}
