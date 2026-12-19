import { ApiError, type ApiClient } from "../../../shared/api/client";
import { parseExact } from "../../../shared/api/contract/numbers";
import type { Session } from "../../../shared/api/contract/session";
import { check, selection, type Options } from "../model/panel";
import { pageSize, parameters, readReport, type Criteria, type Report } from "../model/orders";
import { reporting } from "./panel";

const media = {
  csv: "text/csv", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf", digecog: "text/csv",
};
export type Format = keyof typeof media;
export const template = "DIGECOG-DEMO-1";

async function attachment(response: Response, format: Format) {
  check(response.status === 200 && response.headers.get("Content-Type")?.split(";")[0] === media[format]);
  const file = await response.blob();
  const start = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  const signature = format === "pdf" ? [37, 80, 68, 70, 45] : format === "xlsx" ? [80, 75, 3, 4] : [239, 187, 191, 34];
  check(file.size > signature.length && signature.every((byte, i) => byte === start[i]));
  return file;
}

export function orders(api: ApiClient, session: Session) {
  const { options, verify } = reporting(api, session);
  const scope = session.departamentoId;
  const root = "reportes/compras";
  return {
    options, verify,
    list(choices: Options, filters: Criteria, page: number, signal: AbortSignal) {
      const selected = selection(choices, scope, filters);
      check(Number.isInteger(page) && page >= 1 && page <= 2147483647 && (page === 1 || filters.corte));
      const params = parameters(filters, selected.period.moneda);
      params.set("pagina", String(page));
      params.set("limite", String(pageSize));
      return api(root + "?" + params, raw => readReport(raw, selected, filters, page), {
        signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]), parseJson: parseExact,
      });
    },
    download(snapshot: Report, format: Format, signal: AbortSignal) {
      const { criteria, period } = snapshot;
      check(criteria.corte && criteria.periodoId === period.periodoId && (scope === null || criteria.departamentoId === scope));
      const params = parameters(criteria, period.moneda);
      params.set("formato", format);
      if (format === "digecog") {
        check(import.meta.env.DEV);
        params.set("versionPlantilla", template);
      }
      return api(root + "/exportar?" + params, raw => {
        check(raw instanceof Blob);
        return raw;
      }, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]),
        readBinary: response => attachment(response, format),
      });
    },
  };
}

export function orderError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 404) return "La selección ya no está disponible. Revisa el periodo y las referencias al corte.";
    if (error.status === 422) return "Revisa los filtros y comprueba que el corte no sea futuro.";
  }
  return "No se pudo verificar el reporte de compras. Revisa la conexión e inténtalo de nuevo.";
}
