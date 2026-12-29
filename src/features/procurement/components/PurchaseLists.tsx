import { categoryLabel } from "../../../shared/catalogLabels";
import { CategoryHelp } from "../../../shared/ui/PurchaseCategory";
import { SaveQuery, useFormDraft } from "../../../shared/ui/FormDraft";
import { labelKey, titleOf, periodDates } from "../../../shared/references";
import { References } from "../../../shared/ui/References";
import { useState } from "react";
import { Pager } from "../../../shared/ui";
import { lineId, type Line, type PurchaseRecord, type Workspace } from "../model/purchases";

type Props = {
  data: Workspace; enabled: boolean; disabled: boolean;
  select: (row: PurchaseRecord) => void; start: (line: Line) => void;
};

const size = 8;
export function PurchaseLists({ data, enabled, disabled, select, start }: Props) {
  const [files, showFiles] = useState(false);
  const linesCopy = useFormDraft(["consulta", "lineas-publicadas"]);
  const filesCopy = useFormDraft(["consulta", "expedientes"]);
  const [query, search] = useState(linesCopy.saved?.texto ?? "");
  const [page, go] = useState(1);
  const term = labelKey(query);
  const filter = (values: (string | number | undefined)[]) =>
    labelKey(values.join(" ")).includes(term);
  const groups = data.lines.filter(l => filter([l.rubro, l.codigoUnspsc, l.codigoUnidad, l.codigoAuxiliar,
    titleOf(l.contexto?.departamento, ""), periodDates(l.contexto), l.contexto?.desde, l.contexto?.hasta,
    l.anio, l.versionId, l.grupoId, l.periodoId, l.departamentoId, "T" + l.trimestre]));
  const records = data.records.filter(({ proceso: p, solicitud: s }) => filter([p.numero, p.expedienteId,
    p.periodoId, p.referenciaOperacion, s?.referenciaOperacion, p.anio, p.versionId, p.grupoId, p.modalidad, s?.numero ?? "pendiente"]));
  const index = new Map(data.records.map(r => [r.proceso.procesoId, r]));
  const rows = files ? records.length : groups.length;
  const total = Math.max(1, Math.ceil(rows / size));
  const current = Math.min(page, total);
  const offset = (current - 1) * size;
  function change(next: boolean) {
    showFiles(next);
    search((next ? filesCopy : linesCopy).saved?.texto ?? "");
    go(1);
  }

  return <section className="surface purchase-list">
    <div className="purchase-options" role="group" aria-label="Vista de compras">
      <button aria-pressed={!files} disabled={disabled} onClick={() => change(false)}>Líneas publicadas ({data.lines.length})</button>
      <button aria-pressed={files} disabled={disabled} onClick={() => change(true)}>Expedientes ({data.records.length})</button>
    </div>
    <div className="purchase-heading">
      <h2>{files ? "Expedientes de compra" : "Plan publicado"}</h2>
      <div className="query-field">
        <input type="search" aria-label={files ? "Buscar expediente, proceso o solicitud" : "Buscar grupo, rubro, departamento o código"}
          placeholder={files ? "Ej. SC-12" : "Ej. Oficina"}
          value={query} disabled={disabled} onChange={e => { search(e.target.value); go(1); }} />
        <SaveQuery name={files ? "búsqueda de expedientes" : "búsqueda de líneas publicadas"}
          draft={files ? filesCopy : linesCopy} fields={{ texto: query }} disabled={disabled} />
      </div>
    </div>
    {!files && !!groups.length && <CategoryHelp />}
    {!files && !!data.lines.length && !data.methods.length && <p>No hay modalidades vigentes para crear un expediente.</p>}
    {!rows && <p>{query.trim() ? "Sin coincidencias." : files ? "Aún no hay expedientes." : "Aún no hay líneas publicadas."}</p>}
    {files ? records.slice(offset, offset + size).map(r =>
      <article key={r.proceso.procesoId} className="purchase-row">
        <div>
          <strong>Proceso {r.proceso.numero}, expediente {r.proceso.expedienteId}</strong>
          <small>Ejercicio {r.proceso.anio}, versión {r.proceso.versionId} Grupo {r.proceso.grupoId}</small><small>Modalidad {r.proceso.modalidad}</small>
          <small>{r.solicitud ? "Solicitud " + r.solicitud.numero : "Pendiente de solicitud"}</small>
        </div>
        <strong>{r.proceso.importe} {r.proceso.moneda}</strong>
        <button disabled={disabled} onClick={() => select(r)}>Ver expediente {r.proceso.expedienteId}</button>
      </article>
    ) : groups.slice(offset, offset + size).map(l =>
      <article key={lineId(l)} className="purchase-row" aria-label={"Versión " + l.versionId + " Grupo " + l.grupoId}>
        <div>
          <strong>{l.rubro}, {titleOf(l.contexto?.departamento, "Departamento " + l.departamentoId)} en T{l.trimestre}</strong>
          <small>Ejercicio {l.anio}, {periodDates(l.contexto) || "Periodo " + l.periodoId}, versión {l.versionId}</small>
          <small>{categoryLabel} {l.codigoUnspsc}, unidad {l.codigoUnidad}, auxiliar {l.codigoAuxiliar}</small>
          <small>Corte {l.corte} con {l.origenes} {l.origenes === 1 ? "origen" : "orígenes"}</small>
          <References values={{ Periodo: l.periodoId, Departamento: l.departamentoId, Grupo: l.grupoId }} />
        </div>
        <div><strong>{l.importe} {l.moneda}</strong>
          <small>{l.elegible ? "Disponible" : l.procesosActivos.length ? "Proceso activo" : "Origen sin conciliar"}</small>
        </div>
        <div>
          {l.elegible && enabled && <button disabled={disabled || !data.methods.length} onClick={() => start(l)}>
            Crear expediente
          </button>}
          {l.procesosActivos.map(id => {
            const record = index.get(id)!;
            return <div key={id}>
              <button disabled={disabled} onClick={() => select(record)}>Ver expediente {record.proceso.expedienteId}</button>
              <small>{record.proceso.numero}</small><small>{record.solicitud?.numero ?? "Sin solicitud"}</small>
              {record.proceso.versionId !== l.versionId && <small>Origen compartido con la versión&nbsp;{record.proceso.versionId}</small>}
            </div>;
          })}
        </div>
      </article>
    )}
    {total > 1 && <Pager page={current} total={total} change={go} />}
  </section>;
}
