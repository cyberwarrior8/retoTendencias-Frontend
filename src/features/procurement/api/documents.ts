import { ApiError, type ApiClient } from "../../../shared/api/client";
import { id } from "../../../shared/api/contract/id";
import { parseExact } from "../../../shared/api/contract/numbers";
import type { Session } from "../../../shared/api/contract/session";
import { purchases } from "./purchases";
import { canConsult, check } from "../model/purchases";
import { canAttach, pageSize, readEntry, readHistory, sameAttempt, sha256,
  type Entry, type Registration } from "../model/documents";

export async function readContent(response: Response, item: Entry) {
  check(response.status === 200 && response.headers.get("content-type")?.split(";")[0] === "application/octet-stream" &&
    response.body && (!response.headers.has("content-length") || response.headers.get("content-length") === String(item.longitud)));
  const stream = response.body.getReader();
  const bytes = new Uint8Array(item.longitud);
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await stream.read();
      if (done) break;
      check(value.length <= bytes.length - offset);
      bytes.set(value, offset);
      offset += value.length;
    }
  } finally { await stream.cancel(); }
  check(offset === bytes.length && await sha256(bytes.buffer) === item.sha256);
  return new Blob([bytes], { type: "application/octet-stream" });
}

export function documents(api: ApiClient, session: Session, lifetime: AbortSignal, folder: string) {
  check(canConsult(session));
  const root = "expedientes/" + id(folder);
  const options = () => ({ signal: AbortSignal.any([lifetime, AbortSignal.timeout(50_000)]), parseJson: parseExact });
  const attempt = (request: Registration) => root + "/cargas/" + request.body.referenciaOperacion;
  function decode(request: Registration) {
    return (data: unknown) => {
      const row = readEntry(data, folder);
      check(sameAttempt(row, request));
      return row;
    };
  }
  return {
    verify: purchases(api, session, lifetime).verify,
    list(cursor?: string) {
      const url = root + "/documentos?limite=" + pageSize + (cursor ? "&antesDe=" + id(cursor) : "");
      return api(url, raw => readHistory(raw, folder, cursor), options());
    },
    async lookup(request: Registration) {
      try { return await api(attempt(request), decode(request), options()); }
      catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
    },
    register(request: Registration) {
      check(canAttach(session));
      return api(root + "/documentos/" + request.document + "/cargas", decode(request), {
        ...options(), method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request.body),
      });
    },
    transfer(request: Registration, file: File) {
      check(canAttach(session));
      return api(attempt(request) + "/contenido", decode(request), {
        ...options(), method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: file,
      });
    },
    confirm(request: Registration) {
      check(canAttach(session));
      return api(attempt(request) + "/confirmar", decode(request), { ...options(), method: "POST" });
    },
    download(row: Entry) {
      check(row.expedienteId === folder && row.descargable && row.version);
      const path = root + "/documentos/" + row.documentoId + "/versiones/" + row.version + "/contenido";
      return api(path, blob => { check(blob instanceof Blob); return blob; },
        { ...options(), readBinary: response => readContent(response, row) });
    },
  };
}

export function documentError(error: unknown) {
  if (!(error instanceof ApiError)) return;
  const code = (error.problem as { code?: string } | null)?.code;
  switch (code) {
    case "OBJETO_AUSENTE": return "Falta el objeto de esa versión. Solicita una revisión del expediente.";
    case "OBJETO_NO_DISPONIBLE":
    case "ALMACEN_NO_DISPONIBLE": return "No se pudo leer el almacén. Vuelve a consultar más tarde.";
    case "REVISION_OBSOLETA": return "Ya existe otra versión. Actualiza el historial antes de adjuntar.";
    case "CONFLICTO_IDEMPOTENCIA": return "La referencia pertenece a otro intento. Consulta el historial.";
    case "CARGA_INCOMPLETA": return "La transferencia no recibió confirmación del almacén.";
    case "CONFIRMACION_PENDIENTE": return "Falta confirmar el objeto transferido.";
  }
  if (error.status === 404) return "La referencia no está disponible en este expediente.";
  if ([400, 413, 415, 422].includes(error.status)) return "Revisa el nombre, tamaño, formato, fechas y contenido del archivo.";
}
