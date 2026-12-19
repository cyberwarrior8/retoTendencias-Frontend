import { ApiError, type ApiClient } from "../../../shared/api/client";
import { parseExact } from "../../../shared/api/contract/numbers";
import { readSession, type Session } from "../../../shared/api/contract/session";
import { canConsult, canStart, check, consistent, lineId, matches, readLines, readMethods, readPurchase, readRecord,
  readRecords, sameLine, type Intent, type PurchaseRecord, type Workspace } from "../model/purchases";

export function purchases(api: ApiClient, session: Session, lifetime: AbortSignal) {
  const options = () => ({ parseJson: parseExact, signal: AbortSignal.any([lifetime, AbortSignal.timeout(30_000)]) });
  const root = "compras/procesos";
  const records = () => api(root, readRecords, options());
  const lines = () => api("compras/lineas", readLines, options());

  return {
    async verify() {
      const now = await api("sesion", v => readSession(v, session.sujeto), options());
      return canConsult(now) && now.tenantId === session.tenantId && now.institucion === session.institucion &&
        now.permisos.every(p => session.permisos.includes(p)) && session.permisos.every(p => now.permisos.includes(p));
    },
    async load(): Promise<Workspace> {
      check(canConsult(session));
      const [methods, published] = await Promise.all([api("compras/modalidades", readMethods, options()), lines()]);
      let files = await records();
      if (consistent(published, files)) return { lines: published, records: files, methods };
      // Una apertura puede confirmarse entre las dos lecturas de un mismo periodo.
      const latest = await lines();
      files = await records();
      check(consistent(latest, files));
      return { lines: latest, records: files, methods };
    },
    async detail(row: PurchaseRecord) {
      check(canConsult(session) && row.solicitud);
      const data = await api("compras/solicitudes/" + row.solicitud.solicitudId, readRecord, options());
      check(JSON.stringify(data) === JSON.stringify(row));
      return data;
    },
    async submit(intent: Intent): Promise<PurchaseRecord> {
      check(canStart(session));
      const post = { ...options(), method: "POST", body: JSON.stringify(intent.data),
        headers: { "Content-Type": "application/json" } };
      const row = intent.kind === "open"
        ? { proceso: await api(root, readPurchase, post), solicitud: null }
        : await api(root + "/" + intent.purchase.procesoId + "/solicitud", readRecord, post);
      check(matches(row, intent));
      return row;
    },
    async receipt(intent: Intent): Promise<PurchaseRecord | undefined> {
      check(canConsult(session));
      if (intent.kind === "request") return (await records()).find(r => matches(r, intent));
      try {
        const path = "compras/operaciones/" + intent.data.referenciaOperacion;
        const row = { proceso: await api(path, readPurchase, options()), solicitud: null };
        check(matches(row, intent));
        return row;
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 404)) throw e;
      }
    },
  };
}

const errors: Record<string, string> = {
  PROCESO_ACTIVO: "Otro proceso ya ocupa esta línea o uno de sus orígenes. Consulta los expedientes vinculados.",
  SOLICITUD_EXISTENTE: "El expediente ya tiene una solicitud. Consulta la solicitud registrada.",
  PROCESO_NO_ELEGIBLE: "El expediente no admite solicitudes. Revisa sus vínculos antes de continuar.",
  VERSION_NO_VIGENTE: "La publicación cambió. Revisa las líneas vigentes antes de elegir otra.",
  REVISION_OBSOLETA: "La revisión cambió. Comprueba la última información antes de continuar.",
  CONFLICTO_IDEMPOTENCIA: "La referencia corresponde a otra operación. Comprueba los expedientes existentes.",
  MODALIDAD_NO_VIGENTE: "La modalidad dejó de estar vigente. Elige una de la lista actualizada.",
  ORIGEN_INDETERMINADO: "No se pudo determinar la procedencia. Pide una revisión del plan.",
};

export function rejection(error: unknown) {
  if (!(error instanceof ApiError) || ![400, 404, 409, 422].includes(error.status)) return;
  const code = (error.problem as { code?: string } | null)?.code;
  return code && Object.hasOwn(errors, code) ? errors[code] :
    "La operación fue rechazada. Comprueba la publicación y el expediente antes de volver a intentarlo.";
}

// La ficha confirmada prevalece si se pierde una respuesta o si otra sesión completa el segundo paso.
type Resolution = { confirmed?: boolean; record?: PurchaseRecord; retry?: boolean; error?: string };
export function resolve(intent: Intent, workspace: Workspace, receipt?: PurchaseRecord, refused?: string): Resolution {
  const { lines, methods, records } = workspace;
  if (receipt) check(matches(receipt, intent));
  const confirmed = records.find(r => matches(r, intent));
  if (confirmed && !refused) {
    if (receipt) check(JSON.stringify(confirmed.proceso) === JSON.stringify(receipt.proceso) &&
      (!receipt.solicitud || JSON.stringify(confirmed.solicitud) === JSON.stringify(receipt.solicitud)));
    return { confirmed: true, record: confirmed };
  }
  check(!receipt);
  if (intent.kind === "request") {
    const record = records.find(r => r.proceso.procesoId === intent.purchase.procesoId);
    check(record && JSON.stringify(record.proceso) === JSON.stringify(intent.purchase));
    if (record.solicitud || refused) return { record, error: refused ?? errors.SOLICITUD_EXISTENTE };
    return { record, retry: true };
  }
  const line = lines.find(row => lineId(row) === lineId(intent.line));
  const exact = records.find(r => sameLine(r.proceso, intent.line));
  const linked = line?.procesosActivos.length === 1 ? records.find(r =>
    r.proceso.procesoId === line.procesosActivos[0]) : undefined;
  if (exact || line?.procesosActivos.length)
    return { record: exact ?? linked, error: refused ?? errors.PROCESO_ACTIVO };
  if (refused) return { error: refused };
  if (!line || !line.elegible) return { error: line ? errors.ORIGEN_INDETERMINADO : errors.VERSION_NO_VIGENTE };
  if (!methods.some(m => m.codigo === intent.data.modalidad)) return { error: errors.MODALIDAD_NO_VIGENTE };
  return { retry: true };
}
