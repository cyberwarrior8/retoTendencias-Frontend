import { CategoryHelp } from "../../../shared/ui/PurchaseCategory";
import { catalogLabel, categoryLabel } from "../../../shared/catalogLabels";
import { displayQuantity } from "../../../shared/decimal";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { useState } from "react";
import { reviewActions, reviewStates, type ReviewEvent } from "../api/reviews";
import { quarters, type Line } from "../model/lines";
import "./lines.css";
import "./reviews.css";

const clock = new Intl.DateTimeFormat("es-DO", {
  timeZone: "America/Santo_Domingo", dateStyle: "medium", timeStyle: "short",
});

export function ReviewAuthor({ event }: { event: ReviewEvent }) {
  return <><small>Autor {event.autor}</small><small><time dateTime={event.instante}>{clock.format(new Date(event.instante))}</time>
    {" "}en Santo Domingo</small></>;
}

export function ReviewHistory({ events }: { events: ReviewEvent[] }) {
  return <section className="review-history">
    <h3>Historial de revisiones</h3>
    <ol reversed>{events.slice().reverse().map(event => <li key={event.revision}>
      <strong>Revisión {event.revision}. {reviewActions[event.accion]}</strong>
      <small>{event.estadoAnterior && event.estadoAnterior !== event.estado &&
        reviewStates[event.estadoAnterior] + " → "}{reviewStates[event.estado]}</small>
      {event.ubicacion && <span>{event.ubicacion}</span>}
      {event.motivo && <p>{event.motivo}</p>}
      <ReviewAuthor event={event} />
    </li>)}</ol>
  </section>;
}

export function ReviewLines({ lines, currency }: { lines: Line[]; currency: string }) {
  const [selected, select] = useState(0);
  if (!lines.length) return <p>Este requerimiento no tiene líneas.</p>;
  const index = lines[selected] ? selected : 0;
  const row = lines[index];
  return <section className="review-lines">
    <h3>Detalle trimestral</h3>
    <label>Línea consultada
      <WrappedSelect value={index} onChange={e => select(Number(e.target.value))}>
        {lines.map((line, i) => <option key={line.lineaId} value={i}>
          Línea {i + 1}. {catalogLabel(line.nombreInsumo, line.codigoInsumo)}
        </option>)}
      </WrappedSelect>
    </label>
    <strong>{catalogLabel(row.nombreInsumo, row.codigoInsumo)}</strong>
    <small>Rubro {row.rubro ?? "pendiente"}, revisión del insumo {row.revisionInsumo}</small>
    <small>{categoryLabel} {catalogLabel(row.nombreUnspsc, row.codigoUnspsc)}</small>
    <small>Unidad {catalogLabel(row.nombreUnidad, row.codigoUnidad)}, auxiliar {catalogLabel(row.nombreAuxiliar, row.codigoAuxiliar)}</small>
    <CategoryHelp />
    {row.descripcionTecnica && <p>{row.descripcionTecnica}</p>}
    <dl className="line-codes">
      {quarters.map(q => <div key={q}>
        <dt>Cantidad T{q} {displayQuantity(row[`cantidadT${q}`])}</dt>
        <dd>{row[`importeT${q}`]} {currency}</dd>
      </div>)}
    </dl>
    <small>Precio unitario {row.precioUnitario} {currency}</small>
    <strong>Anual de la línea {row.importeAnual} {currency}</strong>
  </section>;
}
