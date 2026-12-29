import { distinctLabels, labelKey, periodDates, titleOf } from "../../../shared/references";
import { ApiError } from "../../../shared/api/client";
import type { Attempt, Choice, Header, Options } from "../api/headers";

export const labels = {
  ejercicioId: "Ejercicio fiscal", periodoId: "Periodo", departamentoId: "Departamento",
  proyectoId: "Proyecto", fuenteId: "Fuente", areaId: "Área", responsableId: "Responsable",
};
export type Field = keyof typeof labels;
export const fields = Object.keys(labels) as Field[];
export const editable = ["proyectoId", "fuenteId", "areaId", "responsableId"] as const;
export const fixed = (field: Field) => !(editable as readonly Field[]).includes(field);
export type Values = Record<Field, string>;
export type Failure = { message: string; errors?: Partial<Values> };

const captions = { proyectoId: "proyecto", fuenteId: "fuente", areaId: "area", responsableId: "responsable" } as const;

export function caption(row: Header, field: Field) {
  if (field === "ejercicioId") return row.anio + " " + row.moneda;
  if (field === "periodoId") return periodDates(row.contexto) || "Periodo " + row.periodoId;
  if (field === "departamentoId") return titleOf(row.contexto?.departamento, "Departamento " + row.departamentoId);
  return row[field] ? titleOf(row[captions[field]], "ID " + row[field]) : "Sin asignar";
}

// Una referencia inactiva puede faltar en las opciones, aunque su nombre se conserve en la cabecera.
export function comparedLabels(a: string | null, left: string, b: string | null, right: string) {
  const collision = a !== b && labelKey(left) === labelKey(right);
  return [collision && a ? left + " (ID " + a + ")" : left, collision && b ? right + " (ID " + b + ")" : right];
}

export function initial(options: Options, period?: string): Values {
  const selected = period ? options.periodos.find(p => p.id === period) :
    options.periodos.length === 1 ? options.periodos[0] : undefined;
  return {
    ejercicioId: selected?.parent ?? "", periodoId: selected?.id ?? "",
    departamentoId: options.departamentos[0]?.id ?? "",
    proyectoId: "", fuenteId: "", areaId: "", responsableId: "",
  };
}

export function values(row: Header): Values {
  return {
    ejercicioId: row.ejercicioId, periodoId: row.periodoId, departamentoId: row.departamentoId,
    proyectoId: row.proyectoId ?? "", fuenteId: row.fuenteId ?? "",
    areaId: row.areaId ?? "", responsableId: row.responsableId ?? "",
  };
}

export function choices(options: Options, data: Values): Record<Field, Choice[]> {
  const years = new Map<string, Choice>();
  for (const p of options.periodos) years.set(p.parent, { id: p.parent, label: p.anio + " " + p.moneda });
  const fiscal = (row: Choice) => row.parent === data.ejercicioId;
  const unit = (row: Choice) => row.parent === data.departamentoId;
  const managers = options.responsables.filter(unit);
  const managerLabel = distinctLabels(new Map(managers.map(row => [row.id, row.label])));
  return {
    ejercicioId: [...years.values()], periodoId: options.periodos.filter(fiscal),
    departamentoId: options.departamentos, proyectoId: options.proyectos.filter(fiscal),
    fuenteId: options.fuentes.filter(fiscal), areaId: options.areas.filter(unit),
    responsableId: managers.map(row => ({ ...row, label: managerLabel(row.id) })),
  };
}

export function select(data: Values, field: Field, value: string, options: Options) {
  const next = { ...data, [field]: value };
  if (field === "ejercicioId" || field === "departamentoId") {
    const children: Field[] = field === "ejercicioId" ? ["periodoId", "proyectoId", "fuenteId"] : ["areaId", "responsableId"];
    const valid = choices(options, next);
    for (const child of children)
      if (!valid[child].some(option => option.id === next[child])) next[child] = "";
    if (field === "ejercicioId" && valid.periodoId.length === 1)
      next.periodoId = valid.periodoId[0].id;
  }
  return next;
}

export function validate(options: Options, data: Values): Failure | undefined {
  const valid = choices(options, data);
  const errors: Partial<Values> = {};
  for (const field of fields) {
    if (!data[field]) {
      if (fixed(field)) errors[field] = "Selecciona un valor.";
    } else if (!valid[field].some(item => item.id === data[field]))
      errors[field] = "Esta opción ya no está disponible.";
  }
  if (Object.keys(errors).length) return { message: "Revisa los campos señalados.", errors };
}

export function attempt(options: Options, data: Values, source?: Header): Attempt {
  const period = options.periodos.find(p => p.id === data.periodoId && p.parent === data.ejercicioId);
  if (!period || validate(options, data) || source && fields.some(field => fixed(field) && source[field] !== data[field]))
    throw new Error("Selección incompatible");
  return { id: source?.requerimientoId, data: {
    anio: period.anio, ejercicioId: data.ejercicioId, periodoId: data.periodoId, departamentoId: data.departamentoId,
    proyectoId: data.proyectoId || null, fuenteId: data.fuenteId || null,
    areaId: data.areaId || null, responsableId: data.responsableId || null,
    referenciaOperacion: crypto.randomUUID(), revisionEsperada: source?.revision,
  } };
}

export function merge(before: Header, input: Values, latest: Header) {
  const original = values(before);
  const next = values(latest);
  for (const field of editable) {
    if (input[field] !== original[field]) next[field] = input[field];
  }
  return next;
}

export function problem(error: unknown): Failure | undefined {
  if (!(error instanceof ApiError)) return;
  const body = error.problem as { code?: string; errors?: Record<string, unknown> } | null;
  if (body?.code === "AUDITORIA_NO_DISPONIBLE")
    return { message: "No se guardó el cambio. La auditoría no está disponible. Inténtalo más tarde." };
  if (body?.code === "PERIODO_NO_DISPONIBLE")
    return { message: "El periodo ya no admite captura. Actualiza las opciones.", errors: { periodoId: "El periodo está cerrado, suspendido o fuera de plazo." } };
  if (error.status === 422 || error.status === 400) {
    const errors: Partial<Values> = {};
    for (const field of fields) {
      const list = body?.errors?.[field] ?? (field === "ejercicioId" ? body?.errors?.anio : undefined);
      if (Array.isArray(list) && typeof list[0] === "string") errors[field] = list[0];
    }
    return { message: "No se guardó. Revisa los datos y actualiza las opciones si es necesario.", errors };
  }
  if (error.status === 404 || body?.code === "ESTADO_NO_EDITABLE")
    return { message: "El borrador o el periodo ya no está disponible para edición. Revisa la lista." };
  if (error.status === 401 || error.status === 403) return { message: "Acceso no disponible." };
}
