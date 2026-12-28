import { ApiError } from "../../../shared/api/client";
import { parameterObject, parseExact, PrecisionError } from "../api/parameters";
import type { Input, Institution } from "../api/institutions";

// Región es descriptiva. El estado de la institución solo cambia con su operación propia.
export function regionField(source: string) {
  try {
    const data = parseExact(source);
    if (!parameterObject(data)) return;
    const region = data.region;
    if (region !== undefined && (typeof region !== "string" || /[\r\n]/.test(region))) return;
    return {
      value: region ?? "",
      full: region === undefined && Object.keys(data).length >= 50,
      change(value: string) {
        const next = { ...data };
        if (!value) delete next.region;
        else next.region = value;
        return JSON.stringify(next, null, 2);
      },
    };
  } catch {
    return;
  }
}

export const currencies = {
  DOP: "Peso dominicano",
  USD: "Dólar estadounidense",
} satisfies Record<NonNullable<Input["moneda"]>, string>;

function currency(raw: string): Input["moneda"] | undefined {
  const code = raw.trim().toUpperCase();
  return Object.hasOwn(currencies, code) ? code as Input["moneda"] : undefined;
}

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

const codeKey = (value: string) => value.trim().toUpperCase();
// El directorio de PostgreSQL convierte carácter a carácter, sin expansiones como ß → SS.
const nameKey = (value: string) => Array.from(value.trim(), c => c === "İ" ? "i" : c.toLowerCase()).join("");

function matchesCode(name: string, code: string) {
  const upper = codeKey(name);
  return nameKey(name) === nameKey(code) || (upper.length === name.trim().length && upper === code);
}

export function accessConflicts(values: Pick<Draft, "codigo" | "nombre">, rows: Institution[], own?: string): Fields {
  const codigo = codeKey(values.codigo);
  const activating = !!own && rows.some(row => row.tenantId === own && !row.activa);
  const fields: Fields = {};
  for (const row of rows) {
    if (row.tenantId === own) continue;
    // Un código permanente tampoco debe apropiarse de un nombre que no se puede editar hasta la reactivación.
    if ((!own || activating) && !row.activa && (codigo === row.codigo || matchesCode(row.nombre, codigo)))
      fields.codigo = activating ? "Activa primero la institución inactiva que usa este código como nombre y corrige su nombre."
        : "Identificador reservado por una institución inactiva. Elige otro código.";
    if (!row.activa) continue;
    if (codigo === row.codigo || matchesCode(row.nombre, codigo))
      fields.codigo = "El código coincide con otro acceso institucional.";
    if (matchesCode(values.nombre, row.codigo))
      fields.nombre = "El nombre coincide con el código permanente de otra institución.";
    else if (!fields.nombre && nameKey(values.nombre) === nameKey(row.nombre))
      fields.nombre = "El nombre coincide con otro acceso institucional.";
  }
  return fields;
}

export function registeredCurrency(row: Institution | null, year: string) {
  return row?.ejercicios.find(e => String(e.anio) === year)?.moneda;
}

export function validate(form: Draft, row: Institution | null = null): { fields: Fields } | { input: Input } {
  const fields: Fields = {};
  const codigo = codeKey(form.codigo);
  const nombre = form.nombre.trim();
  const dominio = form.dominio.trim().toLowerCase();
  const registered = registeredCurrency(row, form.anio);
  const moneda = registered && form.moneda !== registered ? undefined :
    currency(form.moneda) ?? (registered ? null : undefined);
  if (!/^[A-Z0-9_-]{1,32}$/.test(codigo))
    fields.codigo = "Usa de 1 a 32 letras, números, guiones o guiones bajos.";
  if (!nombre || nombre.length > 200) fields.nombre = "Escribe un nombre de hasta 200 caracteres.";
  if (!dominio.includes(".") || dominio.length > 253 ||
      dominio.split(".").some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))
    fields.dominio = "Escribe el dominio sin protocolo, puerto ni ruta.";
  if (!/^[1-9]\d{0,3}$/.test(form.anio)) fields.anio = "Indica un año del 1 al 9999.";
  if (moneda === undefined) fields.moneda = "Selecciona una moneda disponible.";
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
  if (moneda === undefined || Object.keys(fields).length) return { fields };
  return { input: { codigo, nombre, dominio, anio: Number(form.anio), moneda, parametros, logoPng: form.logoPng } };
}

export function failure(error: unknown): Failure {
  const unknown = { message: "No se pudo confirmar el cambio. Actualiza la lista antes de repetirlo.", reload: true };
  if (!(error instanceof ApiError)) return unknown;
  const problem = error.problem as { code?: string; errors?: Record<string, unknown> } | null;
  if (problem?.code === "EJERCICIO_PREPARADO" || problem?.code === "EJERCICIO_NO_DISPONIBLE")
    return { message: "El ejercicio cambió. Actualiza la lista antes de continuar.", reload: true };
  if (error.status === 404 || problem?.code === "REVISION_OBSOLETA" ||
      problem?.code === "ESTADO_SIN_CAMBIO" || problem?.code === "CONFLICTO_CONCURRENTE")
    return { message: "Otra persona cambió el registro. Revisa la última versión antes de editar.", reload: true };
  const fields: Fields = {};
  for (const key of Object.keys(draft(null)) as (keyof Draft)[]) {
    const details = problem?.errors?.[key];
    if (Array.isArray(details) && typeof details[0] === "string") fields[key] = details[0];
  }
  if (error.status === 409 && problem?.code === "MONEDA_CATALOGO_INCOMPATIBLE")
    return { message: "Los precios del catálogo conservan la moneda actual. No se aplicó ningún cambio.", fields };
  if (error.status === 409 && problem?.code === "ACCESO_AMBIGUO")
    return { message: "El código o el nombre coincide con otro acceso institucional. Revisa los datos antes de continuar.", fields };
  if (error.status === 409)
    return { message: "La configuración entra en conflicto con un registro existente.", fields };
  if (error.status === 422 || error.status === 400)
    return { message: "No se guardó la configuración. Revisa los datos indicados.", fields };
  return unknown;
}
