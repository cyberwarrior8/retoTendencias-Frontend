import type { Differences } from "../model/differences";

function Origin({ label, line }: { label: string; line: Differences["sources"][number]["before"] }) {
  if (!line) return <p>{label} · Ausente</p>;
  return <div>
    <strong>{label} · Grupo {line.grupoId}</strong>
    <p>{line.cantidad} × {line.precioUnitario} · Importe {line.importe}</p>
    <small>Revisión {line.revision} · Insumo {line.codigoInsumo} · Revisión de insumo {line.revisionInsumo}</small>
    <small>Proyecto {line.proyectoId ?? "Sin proyecto"} · Fuente {line.fuenteId ?? "Sin fuente"}</small>
  </div>;
}

export function PlanComparison({ comparison }: { comparison: Differences }) {
  const { from, to, groups, sources, criteria } = comparison;
  return <section className="version-diff" aria-label="Diferencias del plan">
    <h3>Versión {from.versionId} → Versión {to.versionId}</h3>
    <div className="version-pair">
      {[from, to].map(v => <div key={v.versionId}>
        <strong>Versión {v.versionId} · {v.total} {v.moneda}</strong>
        <small>Corte {v.corte}</small>
        <small>{v.criterios}</small>
      </div>)}
    </div>
    {criteria && <p>Se modificaron los criterios de agrupación.</p>}
    <p>{groups.length} grupos con diferencias · {sources.length} aportes con diferencias</p>
    {!groups.length && !sources.length && <p>Sin diferencias en grupos ni orígenes.</p>}
    {groups.map(row => <article key={row.left + "/" + row.right}>
      <b>Grupo · {row.tipo} · {row.importeAnterior ?? "Ausente"} → {row.importePosterior ?? "Ausente"} {from.moneda}</b>
      <p>{row.clave.rubro} · Departamento {row.clave.departamentoId} · T{row.clave.trimestre}
        {" · "}{row.clave.codigoUnidad} · Auxiliar {row.clave.codigoAuxiliar} · UNSPSC {row.clave.codigoUnspsc}</p>
      <small>Grupo anterior {row.left ?? "ausente"} · Grupo nuevo {row.right ?? "ausente"}
        {row.cambioProcedencia && " · Cambió la procedencia"}</small>
    </article>)}
    {sources.map(row => {
      const line = (row.before ?? row.after)!;
      return <details key={row.item}>
        <summary>Origen · {row.tipo} · {line.requerimientoId} · T{line.trimestre}
          <small>Línea {line.lineaId}{row.moved && " · Cambió de grupo"}</small>
        </summary>
        <div className="version-pair">
          <Origin label="Antes" line={row.before} />
          <Origin label="Después" line={row.after} />
        </div>
      </details>;
    })}
  </section>;
}
