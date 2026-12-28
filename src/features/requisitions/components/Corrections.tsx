import { SaveQuery, useFormDraft } from "../../../shared/ui/FormDraft";
import { requestContext, shortKey, titleOf } from "../../../shared/references";
import { RequestRefs } from "../../../shared/ui/References";
import { useFiscalRefresh } from "../../periods";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePortal } from "../../../shared/auth/context";
import { corrections, type Ticket } from "../api/corrections";
import { headers } from "../api/headers";
import { detailService } from "../api/lines";
import { reviewStates } from "../api/reviews";
import { lineCount } from "./HeaderFields";
import { ReviewCase } from "./ReviewCase";

type Props = {
  returnToQueue?: Ticket; lifetime: AbortSignal; close: () => void;
  verify: () => Promise<boolean>; warn: (warning: string | null) => void;
};

export function Corrections({ returnToQueue, lifetime, verify, warn, close }: Props) {
  const { api, session } = usePortal();
  const service = useMemo(() => corrections(api, session, lifetime), [api, session, lifetime]);
  const forms = useMemo(() => headers(api, session, lifetime, true), [api, session, lifetime]);
  const details = useMemo(() => detailService(api, session, lifetime, forms), [api, session, lifetime, forms]);
  const [selected, open] = useState(returnToQueue);
  const [rows, show] = useState<Ticket[]>();
  const [failure, fail] = useState(false);
  const [attempt, request] = useState(0);
  const copy = useFormDraft(["consulta", "correcciones"]);
  const [filter, choose] = useState(() =>
    ["observado", "corregido", "rechazado"].find(state => state === copy.saved?.estado) ?? "");
  const heading = useRef<HTMLHeadingElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const [tick, check] = useState(0);
  useFiscalRefresh(() => check(n => n + 1));
  useEffect(() => {
    if (selected) return;
    let active = true;
    if (!tick) heading.current?.focus();
    async function load() {
      if (!await verify() || !active) return;
      const data = await service.list();
      if (active) { show(data); fail(false); }
    }
    load().catch(() => { if (active) fail(true); });
    return () => { active = false; };
  }, [selected, attempt, verify, service, tick]);
  useEffect(() => { if (failure) alert.current?.focus(); }, [failure]);
  function reload() {
    open(undefined);
    show(undefined);
    fail(false);
    request(n => n + 1);
  }
  if (selected) return <ReviewCase tick={tick} ticket={selected} service={service} forms={forms} details={details}
    verify={verify} warn={warn} close={returnToQueue ? close : reload}
    back={returnToQueue ? "Volver a envíos en revisión" : "Volver a correcciones"} />;
  const filtered = rows?.filter(row => !filter || row.estado === filter);
  return <section className="surface draft-list">
    <div className="toolbar">
      <h2 tabIndex={-1} ref={heading}>Correcciones</h2>
      <button onClick={close}>Volver a borradores</button>
    </div>
    <p>{titleOf(session.departamento, "Mi departamento")}. Consulta las observaciones, las respuestas y los rechazos.</p>
    <div className="toolbar">
      <label>Estado de la solicitud
        <WrappedSelect value={filter} onChange={e => choose(e.target.value)}>
          <option value="">Todos los estados</option>
          <option value="observado">Observado</option>
          <option value="corregido">Corregido</option>
          <option value="rechazado">Rechazado</option>
        </WrappedSelect>
      </label>
      <SaveQuery name="filtro de correcciones" draft={copy} fields={{ estado: filter }} />
      <button disabled={!failure && !rows} onClick={reload}>Actualizar correcciones</button>
    </div>
    {failure ? <p role="alert" ref={alert} tabIndex={-1} className="error">No se pudieron consultar las correcciones. Vuelve a intentarlo.</p>
      : <p role="status">{!filtered ? "Consultando correcciones…" : filtered.length ?
        (filtered.length === 1 ? "1 resultado" : filtered.length + " resultados") : "No hay solicitudes en este ámbito y estado."}</p>}
    {filtered?.map(row => <article key={row.requerimientoId}>
      <div>
        <strong>{reviewStates[row.estado]}. Revisión {row.revisionActual}</strong>
        {row.estadoPeriodo !== "abierto" && <small>Periodo {row.estadoPeriodo}. Solo consulta.</small>}
        <small>{requestContext(row)}</small><small>{lineCount(Number(row.numeroLineas))} por {row.montoAnual} {row.moneda}</small>
        <small>Solicitud {shortKey(row.requerimientoId)}</small>
        <RequestRefs row={row} />
      </div>
      <button onClick={() => open(row)}>Ver expediente</button>
    </article>)}
  </section>;
}
