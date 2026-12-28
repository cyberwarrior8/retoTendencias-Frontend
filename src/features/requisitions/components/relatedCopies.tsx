import { useState } from "react";
import type { Fields } from "../../../shared/auth/forms";
import { useFormDraft } from "../../../shared/ui/FormDraft";

type Editor = "cabecera" | "lineas" | "respuesta" | "importar-lineas";

// Una escritura cambia la revisión común. Nunca pasar una copia a la versión siguiente.
export function useRelatedCopies(editor: Editor, id?: string, revision?: string) {
  const header = useFormDraft(["cabecera", id, null], revision);
  const lines = useFormDraft(["lineas", id], revision);
  const response = useFormDraft(["respuesta", id], revision);
  const batch = useFormDraft(["importar-lineas", id], revision);
  const others = [
    { key: "cabecera", name: "cabecera", draft: header },
    { key: "lineas", name: "detalle trimestral", draft: lines },
    { key: "respuesta", name: "comentario", draft: response },
    { key: "importar-lineas", name: "importación", draft: batch },
  ].filter(item => id && revision && item.key !== editor && item.draft.saved);
  const [accepted, select] = useState<(Fields | undefined)[]>();
  const consent = others.length === accepted?.length && others.every((item, i) => accepted[i] === item.draft.saved);

  return {
    blocked: others.length > 0 && !consent,
    notice: !!others.length && <div className="related-copies">
      <p>Hay copias sin aplicar de {others.map(item => item.name).join(", ")}. Puedes volver a editarlas.</p>
      <label>
        <input type="checkbox" checked={consent} onChange={e =>
          select(e.target.checked ? others.map(item => item.draft.saved) : undefined)} />
        Descartar esas copias al confirmar la operación
      </label>
    </div>,
    confirmed() {
      if (consent) for (const { draft } of others) draft.forget();
    },
  };
}
