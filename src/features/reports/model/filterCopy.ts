import type { Fields } from "../../../shared/auth/forms";
import type { Criteria } from "./orders";
import type { Filters, Options } from "./panel";

export function filterFields(filters: Filters | Criteria, options: Options): Fields {
  const fields: Fields = {
    periodoId: filters.periodoId, departamentoId: filters.departamentoId ?? "",
    trimestre: String(filters.trimestre ?? ""), corte: filters.corte,
    moneda: options.periodos.find(item => item.periodoId === filters.periodoId)?.moneda ?? "",
  };
  if ("proyectoId" in filters) {
    fields.proyectoId = filters.proyectoId ?? "";
    fields.proveedor = filters.proveedor ?? "";
    fields.partidaId = filters.partidaId ?? "";
  }
  return fields;
}

// Un corte incompleto se vuelve a presentar en el campo, nunca como parámetro de consulta automática.
export function savedFilters(fields: Fields | undefined, options: Options, scope: string | null): Filters | undefined {
  if (!fields || !options.periodos.some(p => p.periodoId === fields.periodoId && p.moneda === fields.moneda)) return;
  const departamentoId = fields.departamentoId || null;
  if ((scope && scope !== departamentoId) ||
      (departamentoId && !options.departamentos.some(d => d.departamentoId === departamentoId))) return;
  const trimestre = fields.trimestre ? Number(fields.trimestre) : null;
  if (trimestre !== null && ![1, 2, 3, 4].includes(trimestre)) return;
  return { periodoId: fields.periodoId, departamentoId, trimestre, corte: fields.corte ?? "" };
}
