import { References } from "../../../shared/ui/References";
import type { View } from "../api/versions";
import { states, title } from "../model/versions";

type Props = { view: View; disabled: boolean; open: (id: string) => void };

export function VersionSummary({ view, disabled, open }: Props) {
  const { selected, current, history, decisions } = view;
  const latest = history.versiones[0];
  return <>
    <div className="version-pair">
      <div>
        <small>Última versión creada</small>
        <strong>Versión {latest.versionId} por {latest.total} {latest.moneda}</strong>
        <p>{states[latest.estado]}. Revisión {latest.revision}</p>
        {latest.recuperadaDe && <small>Recuperada de la versión {latest.recuperadaDe}</small>}
      </div>
      <div aria-label="Publicación vigente" role="region" className="published-plan">
        <small>Publicación vigente para Compras</small>
        {current ? <>
          <strong>Versión {current.versionId} por {current.total} {current.moneda}</strong>
          <p>Publicada. Revisión {current.revision}</p>
          <small>Corte {current.corte}</small>
          <small>Publicación {current.instante}</small>
          <References values={{ Publicación: current.referenciaOperacion }} />
        </> : <strong>Sin publicación</strong>}
      </div>
    </div>
    <h3>Historial</h3>
    <div className="versions-list">
      {history.versiones.map(v => <div key={v.versionId} className={v === selected ? "selected" : ""}>
        <div>
          <strong>Versión {v.versionId}. {states[v.estado]}. Revisión {v.revision}</strong>
          {v.actual && <small>Última versión</small>}
          {v.publicadaVigente && <small>Publicación vigente</small>}
          {v.recuperadaDe && <small>Recuperada de la versión {v.recuperadaDe}</small>}
          <small>Corte {v.corte}</small>
        </div>
        <strong>{v.total} {v.moneda}</strong>
        <button disabled={disabled || v === selected} onClick={() => open(v.versionId)}
          aria-current={v === selected ? "true" : undefined}>
          {v === selected ? "Seleccionada" : "Ver versión " + v.versionId}
        </button>
      </div>)}
    </div>
    <h3>Versión {selected.versionId}. {states[selected.estado]}</h3>
    <small>Creada {selected.creada} por {selected.sujeto}</small>
    <References values={{ Creación: selected.referenciaOperacion }} />
    {selected.motivo && <p className="plan-motive">{selected.motivo}</p>}
    {!decisions.length && <p>Sin decisiones de autoridad.</p>}
    {decisions.map(d => <div className="version-event" key={d.revision}>
      <strong>{title(d.action)}. Revisión {d.revision}</strong>
      <small>{d.instante} por {d.sujeto}</small>
      <References values={{ Decisión: d.referenciaOperacion }} />
      {d.motivo && <p className="plan-motive">{d.motivo}</p>}
    </div>)}
  </>;
}
