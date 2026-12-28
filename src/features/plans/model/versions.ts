import type { Session } from "../../../shared/api/contract/session";
import type { components } from "../../../shared/api/contract/openapi";
import { cents, key, optional, requireValue, stamp, text, uuid } from "../api/values";

type Schema = components["schemas"];
export const states = {
  consolidado: "Consolidada", aprobado_autoridad: "Aprobada por autoridad", publicado: "Publicada",
} as const;
export const transitions = {
  AprobarVersion: { title: "Aprobar versión", from: "consolidado", to: "aprobado_autoridad",
    permission: "planes.aprobar", revision: "2" },
  Publicar: { title: "Publicar internamente", from: "aprobado_autoridad", to: "publicado",
    permission: "planes.publicar", revision: "3" },
} as const;
export type Action = keyof typeof transitions | "Recuperar";
export const title = (action: Action) => action === "Recuperar" ? "Recuperar versión" : transitions[action].title;
export type Period = ReturnType<typeof readPeriods>[number];
export type History = ReturnType<typeof readHistory>;
export type Version = History["versiones"][number];

export function readPeriods(value: unknown, tenantId: string) {
  requireValue(Array.isArray(value));
  const seen = new Set<string>();
  return value.map((item: Schema["PeriodoPlan"]) => {
    const periodoId = key(item?.periodoId);
    requireValue(!seen.has(periodoId) && typeof item.anio === "number" && Number.isInteger(item.anio) &&
      item.anio > 0 && item.anio <= 9999 && stamp(item.desde) && stamp(item.hasta) && item.desde <= item.hasta &&
      typeof item.moneda === "string" && /^[A-Z]{3}$/.test(item.moneda));
    seen.add(periodoId);
    return { ...item, periodoId, tenantId, ejercicioId: key(item.ejercicioId) };
  });
}

export function scope(data: Schema["HistorialPlan"] | Schema["ComparacionPlan"] | Schema["PublicacionPlan"],
  period: Period) {
  requireValue(key(data?.tenantId) === period.tenantId && key(data.ejercicioId) === period.ejercicioId &&
    key(data.periodoId) === period.periodoId);
}

export function readHistory(value: unknown, period: Period) {
  const data = value as Schema["HistorialPlan"];
  scope(data, period);
  requireValue(["programado", "abierto", "cerrado", "suspendido"].includes(data.estadoPeriodo) &&
    Array.isArray(data.versiones) && data.versiones.length);
  const ids = new Set<string>();
  let published = false;
  let prior: string | undefined;
  const versiones = data.versiones.map((row, index) => {
    const versionId = key(row.versionId);
    const revision = key(row.revision);
    const estado = row.estado as keyof typeof states;
    const recuperadaDe = optional(row.recuperadaDe);
    const vigente = !published && estado === "publicado";
    requireValue((!prior || BigInt(prior) > BigInt(versionId)) && row.actual === (index === 0) &&
      row.publicadaVigente === vigente && Object.hasOwn(states, estado) &&
      revision === (estado === "consolidado" ? "1" : estado === "aprobado_autoridad" ? "2" : "3") &&
      uuid(row.referenciaOperacion) && stamp(row.creada) && stamp(row.corte) && text(row.criterios) &&
      row.moneda === period.moneda && cents(row.total) >= 0n && text(row.sujeto) &&
      (row.motivo === null ? !recuperadaDe : recordedReason(row.motivo)) &&
      (!recuperadaDe || BigInt(recuperadaDe) < BigInt(versionId)));
    prior = versionId;
    published ||= vigente;
    ids.add(versionId);
    return { ...row, versionId, revision, estado, recuperadaDe };
  });
  requireValue(versiones.every(v => !v.recuperadaDe || ids.has(v.recuperadaDe)));
  return { period, versiones, revisionPeriodo: key(data.revisionPeriodo), estadoPeriodo: data.estadoPeriodo };
}

export function canRead(session: Session) {
  return session.tenantId !== "0" && session.departamentoId === null && session.permisos.includes("planes.consultar");
}

export function actionFor(session: Session, history: History, selected: Version): Action | undefined {
  if (!canRead(session) || session.tenantId !== history.period.tenantId ||
      !["abierto", "cerrado"].includes(history.estadoPeriodo) || !history.versiones.includes(selected)) return;
  if (session.rol === "administrador" && session.permisos.includes("planes.recuperar") &&
      (!selected.actual || selected.estado === "publicado")) return "Recuperar";
  if (session.rol !== "autoridad" || !selected.actual) return;
  for (const action of ["AprobarVersion", "Publicar"] as const) {
    const rule = transitions[action];
    if (selected.estado === rule.from && session.permisos.includes(rule.permission)) return action;
  }
}

// .NET reconoce NEL como espacio. El portal también descarta el BOM al pegar texto.
function normalizeReason(value: string) {
  const space = /[\s\u0085]/u;
  let start = 0;
  let end = value.length;
  while (start < end && space.test(value[start])) start++;
  while (end > start && space.test(value[end - 1])) end--;
  return value.slice(start, end);
}

// El servidor conserva los BOM de otros clientes. Leer el original sin volver a recortarlo.
export const recordedReason = (value: unknown) =>
  typeof value === "string" && /\P{White_Space}/u.test(value);

export function validateReason(action: Action, value: string) {
  const reason = normalizeReason(value);
  if (action === "Recuperar" && !reason) return "Indica por qué recuperas este corte.";
  if (Array.from(reason).length > 1000 || reason.includes("\0")) return "Usa hasta 1 000 caracteres válidos.";
}

export function command(session: Session, history: History, selected: Version, action: Action, value: string) {
  requireValue(actionFor(session, history, selected) === action && !validateReason(action, value));
  const latest = history.versiones[0];
  const fields = { referenciaOperacion: crypto.randomUUID(), revisionEsperada: latest.revision,
    motivo: normalizeReason(value) || null };
  const data: Schema["RecuperarVersion"] | Schema["AccionVersion"] = action === "Recuperar"
    ? { ...fields, revisionPeriodo: history.revisionPeriodo, versionActualId: latest.versionId }
    : { ...fields, accion: action };
  return { action, data, latest, selected, history };
}
export type Intent = ReturnType<typeof command>;
