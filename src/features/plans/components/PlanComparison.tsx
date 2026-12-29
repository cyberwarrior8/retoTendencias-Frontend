import { catalogLabel, categoryLabel, categoryLabels } from "../../../shared/catalogLabels";
import { CategoryHelp } from "../../../shared/ui/PurchaseCategory";
import { displayQuantity } from "../../../shared/decimal";
import { departmentLabels, shortKey, titleOf } from "../../../shared/references";
import { References, RequestRefs } from "../../../shared/ui/References";
import type { Differences } from "../model/differences";

function Origin({ label, line }: { label: string; line: Differences["sources"][number]["before"] }) {
  if (!line) return <p>{label} (ausente)</p>;
  return <div>
    <strong>{label} {catalogLabel(line.nombreInsumo, line.codigoInsumo)}</strong>
    <small>Grupo {line.grupoId}</small>
    <RequestRefs row={line} extra={{ Línea: line.lineaId, Proyecto: line.proyectoId, Fuente: line.fuenteId }} />
    <p>{displayQuantity(line.cantidad)} × {line.precioUnitario} <strong>Importe {line.importe}</strong></p>
    <small>Revisión {line.revision}. Insumo {line.codigoInsumo}, revisión de insumo {line.revisionInsumo}</small>
    <small>{line.proyectoId ? titleOf(line.proyecto, "Proyecto " + line.proyectoId) : "Sin proyecto"}</small>
    <small>{line.fuenteId ? titleOf(line.fuente, "Fuente " + line.fuenteId) : "Sin fuente"}</small>
  </div>;
}

export function PlanComparison({ comparison }: { comparison: Differences }) {
  const { from, to, groups, sources, criteria } = comparison;
  const department = departmentLabels(groups.map(row => ({
    departamentoId: row.clave.departamentoId, departamento: row.departamento,
  })));
  const category = categoryLabels(groups.map(row => ({
    codigoUnspsc: row.clave.codigoUnspsc, nombreUnspsc: row.nombreUnspsc,
  })));
  return <section className="version-diff" aria-label="Diferencias del plan">
    <h3>Versión {from.versionId} → Versión {to.versionId}</h3>
    <div className="version-pair">
      {[from, to].map(v => <div key={v.versionId}>
        <strong>Versión {v.versionId} por {v.total} {v.moneda}</strong>
        <small>Corte {v.corte}</small>
        <small>{v.criterios}</small>
      </div>)}
    </div>
    {criteria && <p>Se modificaron los criterios de agrupación.</p>}
    <p className="inline-facts">
      <span>{groups.length} {groups.length === 1 ? "grupo con diferencias" : "grupos con diferencias"}</span>{" "}
      <span>{sources.length} {sources.length === 1 ? "aporte con diferencias" : "aportes con diferencias"}</span>
    </p>
    {!groups.length && !sources.length && <p>Sin diferencias en grupos ni orígenes.</p>}
    {groups.length > 0 && <div><CategoryHelp /></div>}
    {groups.map(row => <article key={row.left + "/" + row.right}>
      <b>{department(row.clave.departamentoId)} en T{row.clave.trimestre}</b>{" "}
      <b>{row.importeAnterior ?? "Ausente"} → {row.importePosterior ?? "Ausente"} {from.moneda}</b>
      <p>Grupo {row.tipo}, {row.clave.rubro}
        <small>{categoryLabel} {category(row.clave.codigoUnspsc)}</small>
        <small>Unidad {catalogLabel(row.nombreUnidad, row.clave.codigoUnidad)},
          auxiliar {catalogLabel(row.nombreAuxiliar, row.clave.codigoAuxiliar)}</small></p>
      <small>Grupo anterior {row.left ?? "ausente"}, grupo nuevo {row.right ?? "ausente"}
        {row.cambioProcedencia && ". Cambió la procedencia"}</small>
      <References values={{ Departamento: row.clave.departamentoId }} />
    </article>)}
    {sources.map(row => {
      const line = (row.before ?? row.after)!;
      return <details key={row.item}>
        <summary>Origen {row.tipo} de {catalogLabel(line.nombreInsumo, line.codigoInsumo)} en T{line.trimestre}
          <small>Solicitud {shortKey(line.requerimientoId)}{row.moved && ". Cambió de grupo"}</small>
        </summary>
        <div className="version-pair">
          <Origin label="Antes" line={row.before} />
          <Origin label="Después" line={row.after} />
        </div>
      </details>;
    })}
  </section>;
}
