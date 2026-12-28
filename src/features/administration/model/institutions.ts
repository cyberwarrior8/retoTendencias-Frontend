import { ApiError } from "../../../shared/api/client";
import { parameterObject, parseExact, PrecisionError } from "../api/parameters";
import type { Input, Institution } from "../api/institutions";

export function draft(row: Institution | null) {
  return {
    codigo: row?.codigo ?? "",
    nombre: row?.nombre ?? "",
    dominio: row?.dominio ?? "",
    anio: row ? String(row.anio) : "",
    moneda: row?.moneda ?? "DOP",
    parametros: JSON.stringify(row?.parametros ?? {}, null, 2),
    logoPng: row?.logoPng ?? null,
  };
}

export type Draft = ReturnType<typeof draft>;
type Fields = Partial<Record<keyof Draft, string>>;
export type Failure = { message: string; fields?: Fields; reload?: boolean };

export function accessConflicts(values: Pick<Draft, "codigo" | "nombre">, rows: Institution[], own?: string): Fields {
  const key = (value: string) => value.trim().toLowerCase();
  const taken = new Set(rows.filter(row => row.activa && row.tenantId !== own)
    .flatMap(row => [key(row.codigo), key(row.nombre)]));
  const fields: Fields = {};
  if (taken.has(key(values.codigo))) fields.codigo = "El código coincide con otro acceso institucional.";
  if (taken.has(key(values.nombre))) fields.nombre = "El nombre coincide con otro acceso institucional.";
  return fields;
}

export function validate(form: Draft): { fields: Fields } | { input: Input } {
  const fields: Fields = {};
  const codigo = form.codigo.trim().toUpperCase();
  const nombre = form.nombre.trim();
  const dominio = form.dominio.trim().toLowerCase();
  const moneda = form.moneda.trim().toUpperCase();
  if (!/^[A-Z0-9_-]{1,32}$/.test(codigo))
    fields.codigo = "Usa de 1 a 32 letras, números, guiones o guiones bajos.";
  if (!nombre || nombre.length > 200) fields.nombre = "Escribe un nombre de hasta 200 caracteres.";
  if (!dominio.includes(".") || dominio.length > 253 ||
      dominio.split(".").some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))
    fields.dominio = "Escribe el dominio sin protocolo, puerto ni ruta.";
  if (!/^[1-9]\d{0,3}$/.test(form.anio)) fields.anio = "Indica un año del 1 al 9999.";
  if (!/^[A-Z]{3}$/.test(moneda)) fields.moneda = "Usa tres letras para la moneda.";
  let parametros: Record<string, unknown> = {};
  try {
    const parsed = parseExact(form.parametros);
    if (!parameterObject(parsed) || Object.keys(parsed).length > 50 ||
        Object.keys(parsed).some(key => !key.trim()))
      fields.parametros = "Usa un objeto JSON con un máximo de 50 claves con nombre.";
    else parametros = parsed;
  } catch (error) {
    fields.parametros = error instanceof PrecisionError ? error.message
      : "Revisa las comillas, llaves y comas del objeto JSON.";
  }
  if (Object.keys(fields).length) return { fields };
  return { input: { codigo, nombre, dominio, anio: Number(form.anio), moneda, parametros, logoPng: form.logoPng } };
}

export function failure(error: unknown): Failure {
  const unknown = { message: "No se pudo confirmar el cambio. Actualiza la lista antes de repetirlo.", reload: true };
  if (!(error instanceof ApiError)) return unknown;
  const problem = error.problem as { code?: string; errors?: Record<string, unknown> } | null;
  if (error.status === 404 || problem?.code === "REVISION_OBSOLETA" ||
      problem?.code === "ESTADO_SIN_CAMBIO" || problem?.code === "CONFLICTO_CONCURRENTE")
    return { message: "Otra persona cambió el registro. Revisa la última versión antes de editar.", reload: true };
  const fields: Fields = {};
  for (const key of Object.keys(draft(null)) as (keyof Draft)[]) {
    const details = problem?.errors?.[key];
    if (Array.isArray(details) && typeof details[0] === "string") fields[key] = details[0];
  }
  if (error.status === 409 && problem?.code === "ACCESO_AMBIGUO")
    return { message: "El código o el nombre coincide con otro acceso institucional. Revisa los datos antes de continuar.", fields };
  if (error.status === 409)
    return { message: "La configuración entra en conflicto con un registro existente.", fields };
  if (error.status === 422 || error.status === 400)
    return { message: "No se guardó la configuración. Revisa los datos indicados.", fields };
  return unknown;
}
