import { ApiError, type ApiClient } from "../../../shared/api/client";
import { parseExact } from "../../../shared/api/contract/numbers";
import type { components } from "../../../shared/api/contract/openapi";
import { readSession, sameAccess, type Session } from "../../../shared/api/contract/session";
import { readSnapshot, type Snapshot } from "./consolidation";
import { key, requireValue, stamp, text, uuid } from "./values";
import { readDifferences } from "../model/differences";
import { actionFor, canRead, readHistory, readPeriods, recordedReason, scope, transitions,
  type History, type Intent, type Period, type Version } from "../model/versions";

type Schema = components["schemas"];
export type View = Awaited<ReturnType<ReturnType<typeof versions>["load"]>>;
export type Confirmed = Awaited<ReturnType<ReturnType<typeof versions>["execute"]>>;

function readResult(data: Schema["PublicacionPlan"], period: Period, row: Version, revision: string) {
  scope(data, period);
  requireValue(key(data.versionId) === row.versionId && key(data.revision) === revision &&
    uuid(data.referenciaOperacion) && stamp(data.instante) && data.corte === row.corte &&
    data.total === row.total && data.moneda === period.moneda);
  return { versionId: row.versionId, revision, referenciaOperacion: data.referenciaOperacion,
    instante: data.instante, corte: row.corte, total: row.total, moneda: row.moneda };
}

function decision(value: unknown, period: Period, row: Version, action: keyof typeof transitions) {
  const data = value as Schema["DecisionVersion"];
  const rule = transitions[action];
  const result = readResult(data, period, row, rule.revision);
  requireValue(data.accion === action && data.estadoAnterior === rule.from && data.estado === rule.to &&
    text(data.sujeto) && (data.motivo === null || recordedReason(data.motivo)));
  return { ...result, action, estado: rule.to, sujeto: data.sujeto, motivo: data.motivo };
}

function readContent(value: unknown, period: Period, expected: Version) {
  const plan = readSnapshot(value, period);
  requireValue(plan.versionId === expected.versionId && plan.referenciaOperacion === expected.referenciaOperacion &&
    plan.corte === expected.corte && plan.total === expected.total && plan.creada === expected.creada &&
    plan.recuperadaDe === expected.recuperadaDe && plan.criterios === expected.criterios);
  return plan;
}

// Un recibo puede llegar tras una actualización del directorio o del contrato.
// El departamento de una exclusión se consulta al leer la solicitud, no forma parte del corte.
function content(plan: Snapshot) {
  return JSON.stringify({
    grupos: plan.grupos.map(({ departamento: _department, nombreUnidad: _unit, nombreAuxiliar: _account,
      nombreUnspsc: _category, origenes, ...group }) => ({
      ...group, origenes: origenes.map(({ proyecto: _project, fuente: _fund, nombreInsumo: _name, ...line }) => line),
    })),
    exclusiones: plan.exclusiones.map(({ departamentoId: _id, departamento: _name, ...data }) => data),
    duplicados: plan.duplicados,
  });
}

export function readConfirmation(value: unknown, intent: Intent, subject: string, original: Snapshot) {
  const { data, latest, action, selected, history: { period } } = intent;
  requireValue(original.versionId === selected.versionId && original.tenantId === period.tenantId &&
    original.periodoId === period.periodoId && original.referenciaOperacion === selected.referenciaOperacion);
  if (action === "Recuperar") {
    const plan = readSnapshot(value, period);
    requireValue(plan.referenciaOperacion === data.referenciaOperacion && plan.recuperadaDe === selected.versionId &&
      BigInt(plan.versionId) > BigInt(latest.versionId) && plan.corte === selected.corte &&
      plan.criterios === selected.criterios && plan.total === selected.total &&
      content(plan) === content(original));
    return { versionId: plan.versionId, revision: "1", estado: "consolidado" as const,
      referenciaOperacion: plan.referenciaOperacion, total: plan.total, moneda: plan.moneda, action };
  }
  const event = decision(value, period, selected, action);
  requireValue(event.referenciaOperacion === data.referenciaOperacion && event.sujeto === subject &&
    event.motivo === data.motivo);
  return event;
}

export function versions(api: ApiClient, session: Session, signal: AbortSignal) {
  const options = () => ({ signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]), parseJson: parseExact });
  const root = (p: Period) => "periodos/" + p.periodoId + "/versiones";
  async function history(period: Period) {
    requireValue(canRead(session) && session.tenantId === period.tenantId);
    return api(root(period), value => readHistory(value, period), options());
  }
  return {
    async verify() {
      const now = await api("sesion", v => readSession(v, session.sujeto), options());
      return canRead(now) && sameAccess(session, now);
    },
    periods: () => api("planes/periodos", data => readPeriods(data, session.tenantId), options()),
    history,
    async load(period: Period, target?: string) {
      const list = await history(period);
      const selected = target ? list.versiones.find(v => v.versionId === target) : list.versiones[0];
      requireValue(selected);
      const published = list.versiones.find(v => v.publicadaVigente);
      const path = root(period) + "/" + selected.versionId;
      const [content, decisions, current] = await Promise.all([
        api(path, v => readContent(v, period, selected), options()),
        api(path + "/acciones", rows => {
          requireValue(Array.isArray(rows) && rows.length === Number(selected.revision) - 1);
          return rows.map((d, i) => decision(d, period, selected, i === 0 ? "AprobarVersion" : "Publicar"));
        }, options()),
        published && api(root(period) + "/publicada",
          v => readResult(v as Schema["PublicacionPlan"], period, published, "3"), options()),
      ]);
      if (selected.publicadaVigente)
        requireValue(current && current.referenciaOperacion === decisions[1].referenciaOperacion &&
          current.instante === decisions[1].instante);
      return { history: list, selected, content, decisions, current };
    },
    compare(list: History, from: Version, to: Version) {
      requireValue(from !== to && list.versiones.includes(from) && list.versiones.includes(to));
      return api(root(list.period) + "/" + from.versionId + "/comparar/" + to.versionId,
        value => readDifferences(value, list.period, from, to), options());
    },
    execute(intent: Intent, content: Snapshot, lookup = false) {
      const { action, data, selected, history: list } = intent;
      requireValue(actionFor(session, list, selected) === action);
      const path = root(list.period);
      const source = path + "/" + selected.versionId;
      const receipt = "/" + data.referenciaOperacion;
      const endpoint = action === "Recuperar"
        ? lookup ? path + "/recuperaciones" + receipt : source + "/recuperar"
        : source + "/acciones" + (lookup ? receipt : "");
      return api(endpoint, v => readConfirmation(v, intent, session.sujeto, content),
        lookup ? options() : { ...options(), method: "POST", body: JSON.stringify(data),
          headers: { "Content-Type": "application/json" } });
    },
  };
}

const errors: Record<string, string> = {
  REVISION_OBSOLETA: "La versión o el periodo cambiaron. Comprueba la última revisión.",
  TRANSICION_NO_DISPONIBLE: "La versión ya no admite esa acción. Comprueba el estado actual.",
  PERIODO_NO_DISPONIBLE: "El periodo está suspendido o aún no se ha abierto.",
  CONFLICTO_IDEMPOTENCIA: "La referencia ya corresponde a otra operación. Revisa el historial.",
  PUBLICACION_DESHABILITADA: "El canal interno está deshabilitado. La versión conserva su aprobación.",
  PLAN_SIN_CONCILIAR: "No se pudieron conciliar los importes. Revisa los grupos y sus orígenes.",
  AUDITORIA_NO_DISPONIBLE: "No se registró la auditoría. La operación se revirtió.",
};
export function refused(error: unknown) {
  if (!(error instanceof ApiError)) return;
  const code = (error.problem as { code?: string } | null)?.code;
  if (code && Object.hasOwn(errors, code)) return errors[code];
  if ([400, 404, 409, 422].includes(error.status))
    return "El servidor no admitió la operación. Comprueba la versión y los datos.";
}
