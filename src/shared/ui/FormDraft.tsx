import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Fields, FormStore } from "../auth/forms";
import { SymbolIcon } from "./Symbol";
import "./formDraft.css";

const Forms = createContext<FormStore | null>(null);
const Announce = createContext<(text: string) => void>(() => {});

function useFeedback() {
  const [notice, announce] = useState("");
  useEffect(() => {
    if (!notice) return;
    const dismiss = () => announce("");
    const timer = window.setTimeout(dismiss, 3200);
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("keydown", dismiss, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("keydown", dismiss, true);
    };
  }, [notice]);
  return [notice, announce] as const;
}

export function FormProvider({ store, children }: { store: FormStore; children: ReactNode }) {
  const [notice, announce] = useFeedback();
  return <Forms.Provider value={store}>
    <Announce.Provider value={announce}>
      {children}
      <div aria-live="polite" className="draft-feedback">{notice}</div>
    </Announce.Provider>
  </Forms.Provider>;
}

export function useHasCopies() {
  const store = useContext(Forms);
  if (!store) throw new Error("Falta la sesión de formularios");
  return useSyncExternalStore(store.subscribe, store.hasCopies);
}

type Part = string | number | null | undefined;
export function useFormReader() {
  const store = useContext(Forms);
  if (!store) throw new Error("Falta la sesión de formularios");
  return useCallback((parts: readonly Part[], version: Part = "") =>
    store.read(JSON.stringify(parts), String(version ?? "")), [store]);
}

// Solo para preseleccionar el ámbito. El editor recupera los campos mediante su clave y revisión exactas.
export function useLastForm(parts: readonly Part[]) {
  const store = useContext(Forms);
  if (!store) throw new Error("Falta la sesión de formularios");
  const prefix = JSON.stringify(parts).slice(0, -1) + ",";
  return useSyncExternalStore(store.subscribe, () => store.recent(prefix));
}

export function useFormDraft(parts: readonly Part[], version: Part = "") {
  const store = useContext(Forms);
  if (!store) throw new Error("Falta la sesión de formularios");
  const id = JSON.stringify(parts);
  const revision = String(version ?? "");
  const saved = useSyncExternalStore(store.subscribe, () => store.read(id, revision));
  const forget = useCallback(() => store.forget(id, revision), [store, id, revision]);
  const save = useCallback((values: Fields) => store.save(id, revision, values), [store, id, revision]);
  return useMemo(() => ({ saved, forget, save }), [saved, forget, save]);
}

export type FormDraft = ReturnType<typeof useFormDraft>;

// Se monta dentro de la sección identificada por la operación y el registro.
// Los campos nativos conservan sus valores iniciales aunque se quite la copia.
export function DraftDefaults({ draft, children }: {
  draft: FormDraft; children: (fields: Fields) => ReactNode;
}) {
  const [initial] = useState(() => draft.saved ?? {});
  return children(initial);
}

// Leer únicamente campos de texto nombrados por el editor. No copiar ficheros ni controles de autenticación.
export function textFields(form: HTMLFormElement | null, ...names: string[]): Fields {
  const values: Fields = {};
  for (const name of names) {
    const field = form?.elements.namedItem(name);
    if (field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement ||
        field instanceof HTMLInputElement && ["text", "search", "email", "date", "number"].includes(field.type)) {
      values[name] = field.value;
    }
  }
  return values;
}

type Props = {
  draft: FormDraft;
  fields: Fields | ((form: HTMLFormElement | null) => Fields);
  leave?: () => void;
  beforeSave?: () => boolean;
  disabled?: boolean;
  hasFile?: boolean;
};

export function SaveForLater({ draft, fields, leave, beforeSave, disabled, hasFile }: Props) {
  const announce = useContext(Announce);
  const saveButton = useRef<HTMLButtonElement>(null);
  const [problem, fail] = useState("");
  const [feedback, report] = useFeedback();
  useEffect(() => { fail(""); }, [draft.save]);
  function pause(event: React.MouseEvent<HTMLButtonElement>) {
    if (beforeSave && !beforeSave()) return;
    const values = typeof fields === "function" ? fields(event.currentTarget.form) : fields;
    if (!draft.save(values)) {
      fail("No se pudo guardar en esta pestaña. Conservamos el formulario abierto.");
      return;
    }
    fail("");
    const notify = leave ? announce : report;
    notify(hasFile ? "Datos guardados para esta sesión. Vuelve a elegir el archivo al continuar."
      : "Guardado para esta sesión.");
    leave?.();
  }
  return <>
    <span className="draft-actions">
      <button ref={saveButton} type="button" disabled={disabled} className="draft-pause" onClick={pause}>
        <SymbolIcon name="bookmark" />Guardar para después
      </button>
      {draft.saved && <button type="button" disabled={disabled} className="draft-remove"
        aria-label="Eliminar copia de esta sesión" title="Eliminar copia de esta sesión" onClick={() => {
          if (!draft.forget()) return fail("No se pudo eliminar la copia de esta sesión.");
          fail("");
          saveButton.current?.focus();
          report("Copia eliminada.");
        }}><SymbolIcon name="trash" /></button>}
      <span aria-live="polite" className="draft-feedback">{feedback}</span>
    </span>
    {problem && <span role="alert" className="error">{problem}</span>}
  </>;
}

// Un control de teclado para las consultas. Solo guarda los criterios, nunca resultados ni páginas.
export function SaveQuery({ draft, fields, name, disabled }: {
  draft: FormDraft; fields: Fields; name: string; disabled?: boolean;
}) {
  const [feedback, report] = useFeedback();
  const [error, fail] = useState(false);
  const saved = draft.saved;
  const same = !!saved && Object.entries(fields).every(([key, value]) => saved[key] === value);
  const label = same ? "Eliminar la copia de " + name : "Guardar " + name + " para después";
  useEffect(() => { fail(false); }, [draft.save]);
  return <span className="query-copy">
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={() => {
      const ok = same ? draft.forget() : draft.save(fields);
      fail(!ok);
      if (ok) report(same ? "Copia eliminada." : "Guardado para esta sesión.");
    }}>
      <SymbolIcon name={same ? "trash" : "bookmark"} />
    </button>
    <span className="draft-feedback" aria-live="polite">{feedback}</span>
    {error && <span className="error" role="alert">No se pudo actualizar la copia de esta sesión.</span>}
  </span>;
}
