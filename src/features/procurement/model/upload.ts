import { InputError, inspect, invalidDates, obsolete, registration, type Entry, type Registration } from "./documents";

export const commands = {
  new: "Subir archivo", resume: "Completar carga", register: "Reintentar registro", transfer: "Reintentar transferencia",
  confirm: "Confirmar versión", lookup: "Consultar intento", restart: "Reiniciar con otra referencia", stale: "",
};

export type Draft = {
  target?: Entry;
  from: string;
  to: string;
  file?: File;
  checkedFile?: boolean;
  request?: Registration;
  action: keyof typeof commands;
};

export function begin(target?: Entry): Draft {
  const existing = target && !target.version;
  return {
    target, from: existing ? target.vigenteDesde ?? "" : "", to: existing ? target.vigenteHasta ?? "" : "",
    request: existing ? registration(target) : undefined,
    action: existing ? target.estadoCarga === "por_confirmar" ? "confirm"
      : target.estadoCarga === "incompleta" ? "restart" : "resume" : "new",
  };
}

export function requiresFile(draft: Draft) {
  return ["new", "resume", "restart", "transfer", "register"].includes(draft.action);
}

export async function prepare(draft: Draft): Promise<Registration> {
  if (!draft.file) throw new InputError("Selecciona un archivo PDF o TXT.");
  if (invalidDates(draft.from || null, draft.to || null))
    throw new InputError("Revisa la vigencia. La fecha de inicio debe ser anterior o igual al fin.");
  const metadata = await inspect(draft.file);
  const prior = draft.request;
  if (prior) {
    const { longitud, nombre, sha256 } = prior.body;
    if (longitud !== metadata.longitud || nombre !== metadata.nombre || sha256 !== metadata.sha256)
      throw new InputError("Selecciona el archivo original. Deben coincidir el nombre, el tamaño y la huella.");
    if (draft.action !== "restart") return prior;
  }
  return {
    document: draft.target?.documentoId ?? crypto.randomUUID(),
    body: { ...metadata, referenciaOperacion: crypto.randomUUID(), revisionEsperada: draft.target?.revisionActual ?? "0",
      vigenteDesde: draft.from || null, vigenteHasta: draft.to || null },
  };
}

export function recover(row: Entry): Pick<Draft, "action"> & { message: string } {
  if (obsolete(row)) return { action: "stale", message: "Otra versión ya se confirmó. Consulta el historial antes de continuar." };
  switch (row.estadoCarga) {
    case "incompleta": return { action: "restart", message: "Transferencia fallida. El almacén no devolvió un identificador. " +
      "Conserva la referencia para revisión. Reiniciar usará el mismo archivo con una referencia nueva." };
    case "transfiriendo": return { action: "lookup", message: "La transferencia sigue abierta. Consulta el intento más tarde. " +
      "Si permanece así, comunica la referencia a soporte." };
    case "por_confirmar": return { action: "confirm", message: "El archivo se transfirió. Confirma la misma versión sin volver a enviarla." };
    default: return { action: "transfer", message: "Carga pendiente. Vuelve a enviar el archivo con la misma referencia." };
  }
}
