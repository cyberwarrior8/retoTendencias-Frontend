import { ApiError } from "../../../shared/api/client";
import type { components } from "../../../shared/api/contract/openapi";

export type Preview = components["schemas"]["VistaClave"];
export type Confirmation = components["schemas"]["ConfirmacionClave"];

export function readPreview(value: unknown): Preview {
  const preview = value as Preview | null;
  if (!preview || typeof preview.claveTemporal !== "string" || !preview.claveTemporal ||
      !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(preview.referencia) ||
      typeof preview.segundos !== "number" || !Number.isSafeInteger(preview.segundos) ||
      preview.segundos < 1 || preview.segundos > 300)
    throw new Error("Vista previa incompatible");
  return preview;
}

export function temporaryError(error: unknown) {
  if (error instanceof ApiError) {
    const problem = error.problem as { code?: string; errors?: Record<string, string[]> } | null;
    if (problem?.code === "VISTA_CADUCADA") return "La vista previa caducó. Genera otra contraseña.";
    if (problem?.code === "IDP_CUENTA_INCOMPATIBLE")
      return "El correo ya está en uso o la cuenta ya cambió su contraseña. Comprueba el estado antes de continuar.";
    if (error.status === 409 || error.status === 404)
      return "El registro cambió. Actualiza la lista antes de continuar.";
    if (error.status === 422) return problem?.errors?.correo?.[0] ?? problem?.errors?.nombre?.[0] ??
      "Revisa los datos de la cuenta.";
  }
  return "No se pudo confirmar la operación. Actualiza la lista antes de volver a intentarlo.";
}
