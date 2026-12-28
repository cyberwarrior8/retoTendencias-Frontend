import type { ApiClient } from "../../../shared/api/client";
import { id } from "../../../shared/api/contract/id";
import type { components } from "../../../shared/api/contract/openapi";
import type { Session } from "../../../shared/api/contract/session";
import { readPreview, type Confirmation } from "./temporary";
import { numberLiteral, parameterObject, parseExact } from "./parameters";

type Schema = components["schemas"];
export type Input = Schema["DatosInstitucion"];
export type Institution = Omit<Schema["Institucion"], "ejercicios"> & {
  ejercicios: { ejercicioId: string; anio: number; moneda: string }[];
  tenantId: string;
  ejercicioId: string;
  revision: string;
  anio: number;
};

function administrator(value: unknown) {
  const item = value as Partial<Schema["AdministradorInstitucional"]> | null;
  if (!item?.estado || !["sin_administrador", "pendiente", "activo"].includes(item.estado))
    throw new Error("Estado del administrador incompatible");
  const raw = numberLiteral(item.revision);
  const revision = String(raw) === "0" ? "0" : id(raw);
  if ((item.estado === "pendiente" && revision === "0") ||
      (item.estado === "sin_administrador" && revision !== "0"))
    throw new Error("Revisión del administrador incompatible");
  return { estado: item.estado, revision };
}

export function readInstitution(value: unknown, scope: string): Institution {
  const row = value as Partial<Institution> | null;
  const tenantId = id(numberLiteral(row?.tenantId));
  if (!row || (scope !== "0" && tenantId !== scope) ||
      typeof row.activa !== "boolean" ||
      typeof row.nombre !== "string" || !row.nombre.trim() ||
      typeof row.codigo !== "string" || !row.codigo.trim() ||
      typeof row.dominio !== "string" || !row.dominio.trim() ||
      typeof row.moneda !== "string" || !/^[A-Z]{3}$/.test(row.moneda) ||
      !parameterObject(row.parametros) ||
      !(row.logoPng === null || (typeof row.logoPng === "string" && /^[\w+/]+=*$/.test(row.logoPng))))
    throw new Error("Registro institucional incompatible");
  const anio = Number(id(row.anio));
  if (anio > 9999) throw new Error("Ejercicio incompatible");
  const ejercicioId = id(numberLiteral(row.ejercicioId));
  const years = row.ejercicios;
  if (!Array.isArray(years)) throw new Error("Falta el registro de ejercicios");
  const ejercicios = years.map(year => {
    const anio = Number(id(year.anio));
    if (anio > 9999 || typeof year.moneda !== "string" || !/^[A-Z]{3}$/.test(year.moneda))
      throw new Error("Ejercicio incompatible");
    return { ejercicioId: id(numberLiteral(year.ejercicioId)), anio, moneda: year.moneda };
  });
  if (new Set(ejercicios.map(e => e.anio)).size !== ejercicios.length ||
      new Set(ejercicios.map(e => e.ejercicioId)).size !== ejercicios.length ||
      !ejercicios.some(e => e.ejercicioId === ejercicioId && e.anio === anio && e.moneda === row.moneda))
    throw new Error("Ejercicio vigente incompatible");
  return {
    tenantId, ejercicioId, ejercicios, revision: id(numberLiteral(row.revision)), anio,
    codigo: row.codigo, nombre: row.nombre, dominio: row.dominio, moneda: row.moneda,
    ...(row.administrador != null && { administrador: administrator(row.administrador) }),
    activa: row.activa, parametros: row.parametros, logoPng: row.logoPng,
  };
}

export function nextYear(row: Institution) {
  return row.ejercicios.find(year => year.anio === row.anio + 1);
}

export function registry(api: ApiClient, session: Session, lifetime: AbortSignal) {
  const platform = session.tenantId === "0" && session.rol === "plataforma" &&
    session.permisos.includes("instituciones.plataforma");
  const canManage = session.permisos.includes("instituciones.administrar");
  const signal = () => AbortSignal.any([lifetime, AbortSignal.timeout(20_000)]);
  function write(row: Institution | null, input: Input | Schema["EstadoInstitucion"]) {
    const status = "activa" in input;
    if (!canManage || (!platform && (!row || row.tenantId !== session.tenantId || !row.activa)))
      throw new Error("Operación fuera del ámbito");
    const url = row ? "instituciones/" + row.tenantId + (status ? "/estado" : "") : "instituciones";
    return api(url, value => {
      const saved = readInstitution(value, row?.tenantId ?? session.tenantId);
      if ((row && BigInt(saved.revision) <= BigInt(row.revision)) ||
          saved.activa !== (status ? input.activa : true))
        throw new Error("Respuesta de operación incompatible");
      return saved;
    }, {
      method: row ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
      signal: signal(), parseJson: parseExact,
    });
  }
  function adminRoute(row: Institution) {
    if (!platform || !canManage || !row.activa || !row.administrador || row.administrador.estado === "activo")
      throw new Error("Operación fuera del ámbito");
    return "instituciones/" + row.tenantId + "/administrador";
  }

  function post(datos: Schema["SolicitudAdministrador"] | Confirmation) {
    return {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: signal(),
      body: JSON.stringify(datos), parseJson: parseExact,
    };
  }

  function fiscalYear(row: Institution, money?: Schema["PreparacionEjercicio"]["moneda"]) {
    const next = nextYear(row);
    if (!canManage || !row.activa || (!platform && row.tenantId !== session.tenantId) ||
        row.anio >= 9999 || (next ? money !== undefined : !money))
      throw new Error("Ejercicio no disponible");
    const url = "instituciones/" + row.tenantId + (next ? "/ejercicio-vigente" : "/ejercicios");
    const input: Schema["PreparacionEjercicio"] | Schema["VigenciaEjercicio"] = next
      ? { ejercicioId: next.ejercicioId, revisionEsperada: row.revision }
      : { anio: row.anio + 1, moneda: money!, revisionEsperada: row.revision };
    return api(url, value => {
      const saved = readInstitution(value, row.tenantId);
      const expected = next ?? row;
      const supplied = nextYear(saved);
      if (!saved.activa || saved.ejercicioId !== expected.ejercicioId || saved.anio !== expected.anio ||
          saved.moneda !== expected.moneda || BigInt(saved.revision) !== BigInt(row.revision) + (next ? 1n : 0n) ||
          (!next && supplied?.moneda !== money) || row.ejercicios.some(old =>
            !saved.ejercicios.some(e => e.ejercicioId === old.ejercicioId && e.anio === old.anio && e.moneda === old.moneda)))
        throw new Error("Respuesta del ejercicio incompatible");
      return saved;
    }, {
      method: next ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, signal: signal(),
      body: JSON.stringify(input), parseJson: parseExact,
    });
  }

  return {
    platform, canManage, fiscalYear,
    prepare: (row: Institution, fields: { nombre: string; correo: string } | undefined) =>
      api(adminRoute(row) + "/clave", readPreview, post({ ...fields, revisionEsperada: row.administrador!.revision })),
    confirm: (row: Institution, proof: Confirmation) => api(adminRoute(row), value => {
      const next = administrator(value);
      if (next.estado !== "pendiente" || BigInt(next.revision) !== BigInt(row.administrador!.revision) + 1n)
        throw new Error("Respuesta incompatible");
      return { ...row, administrador: next };
    }, post(proof)),
    list: () => api("instituciones", value => {
      if (!Array.isArray(value)) throw new Error("Listado incompatible");
      return value.map(row => readInstitution(row, session.tenantId));
    }, { signal: signal(), parseJson: parseExact }),
    save: (row: Institution | null, data: Input) =>
      write(row, row ? { ...data, revisionEsperada: row.revision } : data),
    toggle: (row: Institution) => write(row, { activa: !row.activa, revisionEsperada: row.revision }),
  };
}
