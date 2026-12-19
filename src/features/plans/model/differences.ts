import type { components } from "../../../shared/api/contract/openapi";
import { cents, identity, key, optional, quarter, requireValue, text } from "../api/values";
import { scope, type Period, type Version } from "./versions";

type Schema = components["schemas"];
type Diff = Schema["DiferenciaGrupo"] | Schema["DiferenciaOrigen"];
export type Differences = ReturnType<typeof readDifferences>;

function sides(row: Diff) {
  const left = optional(row.grupoAnteriorId);
  const right = optional(row.grupoPosteriorId);
  const tipo = !left ? "alta" : !right ? "baja" : "cambio";
  requireValue((left || right) && row.tipo === tipo);
  return { left, right, tipo };
}
function line(data: Schema["OrigenPlan"] | null, group: string | null) {
  if (!group) { requireValue(data === null); return null; }
  requireValue(data && text(data.codigoInsumo) && cents(data.importe) >= 0n &&
    [data.cantidad, data.precioUnitario].every(v => typeof v === "string" && /^\d+(\.\d+)?$/.test(v)));
  return { ...data, grupoId: group, revision: key(data.revision), revisionInsumo: key(data.revisionInsumo),
    trimestre: quarter(data.trimestre), proyectoId: optional(data.proyectoId), fuenteId: optional(data.fuenteId) };
}

export function readDifferences(value: unknown, period: Period, from: Version, to: Version) {
  const data = value as Schema["ComparacionPlan"];
  scope(data, period);
  for (const [cut, ver] of [[data.antes, from], [data.despues, to]] as const)
    requireValue(key(cut.versionId) === ver.versionId && cut.corte === ver.corte && cut.moneda === ver.moneda &&
      cut.total === ver.total && cut.criterios === ver.criterios);
  requireValue(data.cambioCriterios === (from.criterios !== to.criterios) &&
    Array.isArray(data.grupos) && Array.isArray(data.origenes));
  const oldGroups = new Map<string, number>();
  const newGroups = new Map<string, number>();
  let delta = 0n;
  const groups = data.grupos.map(row => {
    const { left, right, tipo } = sides(row);
    const g = row.clave;
    const trimestre = quarter(g.trimestre);
    requireValue(typeof row.cambioProcedencia === "boolean" && g.moneda === period.moneda &&
      [g.codigoUnspsc, g.codigoUnidad, g.codigoAuxiliar, g.rubro].every(text) &&
      (left ? row.importeAnterior !== null && !oldGroups.has(left) : row.importeAnterior === null) &&
      (right ? row.importePosterior !== null && !newGroups.has(right) : row.importePosterior === null));
    if (left) { oldGroups.set(left, trimestre); delta -= cents(row.importeAnterior!); }
    if (right) { newGroups.set(right, trimestre); delta += cents(row.importePosterior!); }
    return { ...row, tipo, left, right, clave: { ...g, departamentoId: key(g.departamentoId), trimestre } };
  });
  requireValue(cents(from.total) + delta === cents(to.total));
  const seen = new Set<string>();
  let bySource = 0n;
  const sources = data.origenes.map(row => {
    const { left, right, tipo } = sides(row);
    const before = line(row.antes, left);
    const after = line(row.despues, right);
    const item = identity((before ?? after)!);
    requireValue(!seen.has(item) && (!after || identity(after) === item) && typeof row.cambioClave === "boolean" &&
      (!row.cambioClave || (before && after)) && (!before || oldGroups.get(before.grupoId) === before.trimestre) &&
      (!after || newGroups.get(after.grupoId) === after.trimestre));
    seen.add(item);
    if (before) bySource -= cents(before.importe);
    if (after) bySource += cents(after.importe);
    return { item, before, after, tipo, moved: row.cambioClave };
  });
  requireValue(delta === bySource);
  return { from, to, groups, sources, criteria: data.cambioCriterios };
}
