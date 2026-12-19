import { Dialog } from "../../../shared/ui";
import type { Entry } from "../api/audit";
import { changed, type Snapshot } from "../model/visibility";

function Values({ title, data, differences }: { title: string; data: Snapshot | null; differences: string[] }) {
  const fields = Object.entries(data?.valores ?? {}).sort(([a], [b]) => a.localeCompare(b, "es"));
  return <section>
    <h3>{title}</h3>
    {!data ? <p>Sin registro</p> : <>
      {data.hayCamposRestringidos && <p className="audit-locked">Hay campos restringidos</p>}
      {!fields.length ? <p>Sin campos visibles</p> : <dl>
        {fields.map(([key, value]) => <div key={key}>
          <dt>{key}</dt>
          <dd>{value === null ? <em>Sin valor (nulo)</em> : value}
            {differences.includes(key) && <small>Valor diferente</small>}
          </dd>
        </div>)}
      </dl>}
    </>}
  </section>;
}

export function EventDetail({ event, close }: { event: Entry; close: () => void }) {
  const differences = changed(event.anterior, event.posterior);
  return <Dialog title={"Evento " + event.eventoId} close={close}>
    <div className="audit-detail">
      <div className="toolbar">
        <p><strong>{event.accion}</strong><small><time dateTime={event.instante}>{event.utc}</time></small></p>
        <button onClick={close}>Cerrar detalle</button>
      </div>
      <dl>
        <div><dt>Actor</dt><dd>{event.actor}</dd></div>
        <div><dt>Entidad</dt><dd>{event.entidad}</dd></div>
        <div><dt>Clave</dt><dd>{event.clave}</dd></div>
        <div><dt>Revisión</dt><dd>{event.revision}</dd></div>
        <div><dt>Correlación</dt><dd>{event.correlacion}</dd></div>
      </dl>
      {!differences.length && <p>Sin cambios visibles</p>}
      <div className="audit-compare">
        <Values title="Antes" data={event.anterior} differences={differences} />
        <Values title="Después" data={event.posterior} differences={differences} />
      </div>
    </div>
  </Dialog>;
}
