import type { ApiClient } from "../../../shared/api/client";
import { id } from "../../../shared/api/contract/id";
import { numberLiteral, parseExact } from "../../../shared/api/contract/numbers";
import type { components } from "../../../shared/api/contract/openapi";
import type { Session } from "../../../shared/api/contract/session";

type Schema = components["schemas"];
export type Year = Schema["EjercicioFiscal"] & { ejercicioId: string; anio: number };
export const transitions = {
  programado: [], abierto: ["suspender"], suspendido: ["reanudar"], cerrado: [],
} as const;
export type State = keyof typeof transitions;

export function isPeriodState(value: unknown): value is State {
  return typeof value === "string" && Object.hasOwn(transitions, value);
}

export type Action = (typeof transitions)[State][number];
export type Period = Omit<Schema["Periodo"], "acciones"> & Year & {
  periodoId: string; tenantId: string; revision: string; estado: State; acciones: Action[];
};
export type Dates = Pick<Period, "desde" | "hasta">;

function key(value: unknown) {
  return id(numberLiteral(value));
}

export function readYear(value: unknown): Year {
  const item = value as Partial<Year> | null;
  const anio = Number(key(item?.anio));
  if (anio > 9999 || typeof item?.moneda !== "string" || !/^[A-Z]{3}$/.test(item.moneda))
    throw new Error("Ejercicio incompatible");
  return { ejercicioId: key(item.ejercicioId), anio, moneda: item.moneda };
}

// Fechas civiles ISO, sin convertirlas en instantes de la zona del navegador.
export function validDate(date: unknown, year: number): date is string {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [y, month, day] = date.split("-").map(Number);
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  const lengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return y >= Math.max(1, year - 1) && y <= year && day > 0 && day <= lengths[month - 1];
}

export function canAdminister(session: Session) {
  return session.tenantId !== "0" && !session.departamentoId && session.permisos.includes("periodos.administrar");
}

export function readPeriod(value: unknown, session: Session): Period {
  const item = value as Partial<Period> | null;
  const year = readYear(item);
  if (!item || key(item.tenantId) !== session.tenantId || !validDate(item.desde, year.anio) ||
      !validDate(item.hasta, year.anio) || item.desde > item.hasta ||
      item.zonaHoraria !== "America/Santo_Domingo" || !isPeriodState(item.estado) ||
      typeof item.enPlazo !== "boolean" || item.admiteCaptura !== (item.enPlazo && item.estado === "abierto") ||
      (item.estado === "abierto" && !item.enPlazo) || (item.estado === "programado" && item.enPlazo) ||
      !Array.isArray(item.acciones)) throw new Error("Periodo incompatible");
  const allowed: readonly Action[] = item.enPlazo ? transitions[item.estado] : [];
  if (!item.acciones.every(action => allowed.includes(action))) throw new Error("Acciones incompatibles");
  return {
    ...year, tenantId: session.tenantId, periodoId: key(item.periodoId), revision: key(item.revision),
    desde: item.desde, hasta: item.hasta, zonaHoraria: item.zonaHoraria, estado: item.estado,
    enPlazo: item.enPlazo, admiteCaptura: item.admiteCaptura,
    acciones: canAdminister(session) ? item.acciones : [],
  };
}

function list<T>(read: (value: unknown) => T) {
  return (values: unknown) => {
    if (!Array.isArray(values)) throw new Error("Calendario incompatible");
    return values.map(read);
  };
}

export function calendar(api: ApiClient, session: Session, signal: AbortSignal) {
  const route = "periodos";
  const read = (value: unknown) => readPeriod(value, session);
  const options = () => ({
    signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]), parseJson: parseExact,
  });
  function write(input: Schema["NuevoPeriodo"] | Schema["CambioPeriodo"], prior?: Period) {
    if (!canAdminister(session)) throw new Error("Periodo de solo lectura");
    return api(prior ? route + "/" + prior.periodoId + "/estado" : route, value => {
      const saved = read(value);
      if (prior && "accion" in input) {
        const state = input.accion === "suspender" ? "suspendido" : "abierto";
        if (saved.periodoId !== prior.periodoId || saved.ejercicioId !== prior.ejercicioId ||
            saved.desde !== prior.desde || saved.hasta !== prior.hasta || (saved.estado !== state && !(saved.estado === "cerrado" && !saved.enPlazo)) ||
            BigInt(saved.revision) <= BigInt(prior.revision)) throw new Error("Cambio sin confirmar");
      } else if ("desde" in input && (saved.estado === "suspendido" || saved.ejercicioId !== input.ejercicioId ||
          saved.desde !== input.desde || saved.hasta !== input.hasta)) throw new Error("Alta sin confirmar");
      return saved;
    }, {
      ...options(), method: prior ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
    });
  }
  return {
    years: () => api(route + "/ejercicios", list(readYear), options()),
    periods: (year: Year) => api(route + "?ejercicioId=" + year.ejercicioId, value => {
      const records = list(read)(value);
      if (records.some(p => p.ejercicioId !== year.ejercicioId || p.anio !== year.anio || p.moneda !== year.moneda))
        throw new Error("Calendario fuera de ámbito");
      return records;
    }, options()),
    current: (period: Period) => api(route + "/" + period.periodoId, value => {
      const next = read(value);
      if (next.periodoId !== period.periodoId || next.ejercicioId !== period.ejercicioId ||
          BigInt(next.revision) < BigInt(period.revision)) throw new Error("Periodo desactualizado");
      return next;
    }, options()),
    create: (year: Year, dates: Dates) =>
      write({ ejercicioId: year.ejercicioId, desde: dates.desde, hasta: dates.hasta }),
    change: (period: Period, action: Action, reason: string) => {
      if (session.tenantId !== period.tenantId || !period.acciones.includes(action)) throw new Error("Acción no permitida");
      if (!reason.trim() || reason.length > 500) throw new Error("Indica el motivo del cambio.");
      return write({ accion: action, revisionEsperada: period.revision, motivo: reason.trim() }, period);
    },
  };
}
