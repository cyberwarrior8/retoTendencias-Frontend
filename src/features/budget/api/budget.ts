import type { ApiClient } from "../../../shared/api/client";
import { id } from "../../../shared/api/contract/id";
import { numberLiteral, parseExact } from "../../../shared/api/contract/numbers";
import type { components } from "../../../shared/api/contract/openapi";

type Schema = components["schemas"];
export type Year = Schema["EjercicioPresupuestario"] & { ejercicioId: string; anio: number };
export type Department = Schema["DepartamentoPresupuestario"] & { departamentoId: string };
export type Options = { years: Year[]; departments: Department[] };
export const dimensions = ["partida", "programa", "subprograma", "actividad", "proyecto",
  "fondo", "fuente", "financiador"] as const;
export type Classifier = Schema["Clasificador"] & {
  id: string; tipo: (typeof dimensions)[number]; padreId: string | null;
};
type Link = {
  clasificacionId: string; partidaId: string; actividadId: string; proyectoId: string | null;
  fondoId: string; fuenteId: string; financiadorId: string; codigoAuxiliar: string;
};
export type Catalog = { links: Link[]; items: Classifier[]; auxiliaries: Schema["AuxiliarPresupuestario"][] };
export type Filters = { year: Year; department: Department; project?: Classifier; source?: Classifier };
const conditions = ["DISPONIBLE", "CERO", "AGOTADO", "TECHO_NO_CONFIGURADO"] as const;
export type Balance = Schema["Techo"] & {
  ejercicioId: string; departamentoId: string | null; proyectoId: string | null; fuenteId: string | null;
  techoId: string | null; revision: string | null; nivel: "INSTITUCIONAL" | "DEPARTAMENTAL" | "PROYECTO" | "PARTICIPACION";
  condicion: (typeof conditions)[number];
};

function key(value: unknown) {
  return id(numberLiteral(value));
}
function nullable(value: unknown) {
  return value === null ? null : key(value);
}
function named(row: { codigo?: unknown; nombre?: unknown } | null | undefined) {
  if (typeof row?.codigo !== "string" || !row.codigo.trim() || typeof row.nombre !== "string" || !row.nombre.trim())
    throw new Error("Nombre o código incompatible");
  return { codigo: row.codigo, nombre: row.nombre };
}

export function readOptions(value: unknown, scope: string | null): Options {
  const data = value as Schema["AmbitosPresupuestarios"] | null;
  if (!Array.isArray(data?.ejercicios) || !Array.isArray(data?.departamentos))
    throw new Error("Ámbitos incompatibles");
  const years = data.ejercicios.map(row => {
    const anio = Number(key(row.anio));
    if (anio > 9999 || typeof row.moneda !== "string" || !/^[A-Z]{3}$/.test(row.moneda) ||
        typeof row.vigente !== "boolean") throw new Error("Ejercicio incompatible");
    return { ...row, ejercicioId: key(row.ejercicioId), anio };
  });
  const departments = data.departamentos.map(row => {
    const departamentoId = key(row.departamentoId);
    if (scope && departamentoId !== scope) throw new Error("Departamento fuera del ámbito");
    return { ...named(row), departamentoId };
  });
  if (new Set(years.map(year => year.ejercicioId)).size !== years.length ||
      years.filter(year => year.vigente).length > 1 ||
      new Set(departments.map(d => d.departamentoId)).size !== departments.length)
    throw new Error("Ámbitos repetidos");
  return { years, departments };
}

export function readCatalog(value: unknown, year: Year): Catalog {
  const data = value as Schema["CatalogoPresupuestario"] | null;
  if (!data || key(data.ejercicioId) !== year.ejercicioId || data.moneda !== year.moneda ||
      !Array.isArray(data.clasificadores) || !Array.isArray(data.auxiliares))
    throw new Error("Catálogo fuera del ejercicio");
  const seen = new Set<string>();
  const items = data.clasificadores.map(row => {
    const tipo = dimensions.find(kind => kind === row.tipo);
    const id = key(row.id);
    const token = row.tipo + "/" + id;
    if (!tipo || seen.has(token)) throw new Error("Clasificador incompatible");
    seen.add(token);
    return { ...named(row), id, tipo, padreId: nullable(row.padreId) };
  });
  for (const item of items) {
    const parent = item.tipo === "subprograma" ? "programa" : item.tipo === "actividad" ? "subprograma" : null;
    if (parent ? !seen.has(parent + "/" + item.padreId) : item.padreId !== null)
      throw new Error("Clasificador superior incompatible");
  }
  const auxiliaries = data.auxiliares.map(named);
  const links = data.clasificaciones.map(r => {
    const link = { clasificacionId: key(r.clasificacionId), partidaId: key(r.partidaId),
      codigoAuxiliar: r.codigoAuxiliar, actividadId: key(r.actividadId), proyectoId: nullable(r.proyectoId),
      fondoId: key(r.fondoId), fuenteId: key(r.fuenteId), financiadorId: key(r.financiadorId) };
    for (const type of ["partida", "actividad", "proyecto", "fondo", "fuente", "financiador"] as const) {
      const value = link[`${type}Id`];
      if (value && !seen.has(type + "/" + value)) throw new Error("Clasificación fuera del ejercicio");
    }
    if (!auxiliaries.some(a => a.codigo === link.codigoAuxiliar)) throw new Error("Auxiliar incompatible");
    return link;
  });
  return { items, auxiliaries, links };
}

export function cents(value: unknown) {
  if (typeof value !== "string" || !/^(0|[1-9][0-9]{0,15})\.[0-9]{2}$/.test(value))
    throw new Error("Importe incompatible");
  return BigInt(value.replace(".", ""));
}

type Scope = [Balance["nivel"], string | null, string | null, string | null];

function decode(value: unknown[], year: Year, expected: Scope[]): Balance[] {
  if (expected.length !== value.length) throw new Error("Niveles incompletos");
  const seen = new Set<string>();
  return expected.map(([nivel, departamentoId, proyectoId, fuenteId], index) => {
    const row = value[index] as Schema["Techo"] | null;
    if (!row || row.nivel !== nivel || key(row.ejercicioId) !== year.ejercicioId || row.moneda !== year.moneda ||
        nullable(row.departamentoId) !== departamentoId || nullable(row.proyectoId) !== proyectoId ||
        nullable(row.fuenteId) !== fuenteId) throw new Error("Saldo fuera del ámbito");
    const techoId = nullable(row.techoId);
    const revision = nullable(row.revision);
    const condicion = conditions.find(state => state === row.condicion);
    if (!condicion) throw new Error("Estado incompatible");
    if (condicion === "TECHO_NO_CONFIGURADO") {
      if (techoId || revision || row.monto !== null || row.disponible !== null)
        throw new Error("Techo ausente incompatible");
    } else {
      const amount = cents(row.monto);
      const available = cents(row.disponible);
      if (!techoId || seen.has(techoId) || !revision || available > amount ||
          condicion !== (!amount ? "CERO" : !available ? "AGOTADO" : "DISPONIBLE"))
        throw new Error("Saldo incompatible");
      seen.add(techoId);
    }
    return { ...row, ejercicioId: year.ejercicioId, nivel, departamentoId, proyectoId, fuenteId,
      techoId, revision, condicion };

  });
}

export function readBalances(value: unknown, filters: Filters): Balance[] {
  const { year, department, project, source } = filters;
  if (!Array.isArray(value)) throw new Error("Respuesta incompatible");
  const expected: Scope[] = [
    ["INSTITUCIONAL", null, null, null],
    ["DEPARTAMENTAL", department.departamentoId, null, null],
  ];
  if (project) {
    expected.push(["PROYECTO", null, project.id, null], ["PARTICIPACION", department.departamentoId, project.id, null]);
    if (source) expected.push(["PROYECTO", null, project.id, source.id]);
  }
  return decode(value, year, expected);
}

export function readAllocation(value: unknown, year: Year, department: string | null): Balance[] {
  if (!Array.isArray(value)) throw new Error("Reparto incompatible");
  const keys = new Set<string>();
  const scopes = value.map((item): Scope => {
    const level = item?.nivel;
    const d = nullable(item?.departamentoId), p = nullable(item?.proyectoId), f = nullable(item?.fuenteId);
    if (item?.sinParticipacion != null) {
      cents(item.sinParticipacion);
      if (department || !(level === "DEPARTAMENTAL" || level === "PROYECTO" && !f))
        throw new Error("Reserva histórica fuera del reparto");
    }
    const token = JSON.stringify([level, d, p, f]);
    if (keys.has(token) || (department && d && department !== d) || item?.condicion === "TECHO_NO_CONFIGURADO" ||
        !(level === "INSTITUCIONAL" && !d && !p && !f || level === "DEPARTAMENTAL" && d && !p && !f ||
          level === "PROYECTO" && !d && p || level === "PARTICIPACION" && d && p && !f))
      throw new Error("Ámbito de reparto incorrecto");
    keys.add(token);
    return [level, d, p, f];
  });
  return decode(value, year, scopes);
}

export function budget(api: ApiClient, scope: string | null) {
  const options = (signal: AbortSignal) => ({
    signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]), parseJson: parseExact,
  });
  const route = "presupuesto";
  return {
    save(year: Year, resource: string, target: string, body: object) {
      return api(route + "/" + year.ejercicioId + "/" + resource + (target ? "/" + target : ""), value => {
        const row = value as Record<string, unknown>;
        const field = resource === "clasificaciones" ? "clasificacionId" : "id";
        return key(row[field]);
      }, { ...options(AbortSignal.timeout(20000)), method: target ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    },
    scopes: (signal: AbortSignal) => api(route, value => readOptions(value, scope), options(signal)),
    catalog: (year: Year, signal: AbortSignal) => api(route + "/" + year.ejercicioId + "/clasificadores",
      value => readCatalog(value, year), options(signal)),
    allocation: (year: Year, signal: AbortSignal) => api(route + "/" + year.ejercicioId + "/techos",
      value => readAllocation(value, year, scope), options(signal)),
    balances(filters: Filters, signal: AbortSignal) {
      const { year, department, project, source } = filters;
      const query = new URLSearchParams({ departamentoId: department.departamentoId });
      if (project) query.set("proyectoId", project.id);
      if (source) query.set("fuenteId", source.id);
      return api(route + "/" + year.ejercicioId + "/disponibilidad?" + query,
        value => readBalances(value, filters), options(signal));
    },
  };
}
export type BudgetService = ReturnType<typeof budget>;
