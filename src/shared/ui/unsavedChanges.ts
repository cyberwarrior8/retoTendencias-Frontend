export const discardChangesMessage = "Se perderán los cambios sin guardar. ¿Quieres salir?";

export function confirmDiscard(changed: boolean) {
  return !changed || window.confirm(discardChangesMessage);
}

// El catálogo compara con la copia vigente o con la versión del servidor.
export function hasRecordChanges(form: HTMLFormElement) {
  return Array.from(form.elements).some(field => {
    if (field instanceof HTMLSelectElement) {
      const initial = field.dataset.initial ?? Array.from(field.options).find(option => option.defaultSelected)?.value ??
        field.options[0]?.value;
      // Al renovar referencias, el selector puede parecer vacío mientras se valida el código.
      return (field.dataset.current ?? field.value) !== initial;
    }
    if (field instanceof HTMLInputElement && field.type === "file") return !!field.files?.length;
    return (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
      field.value !== (field.dataset.initial ?? field.defaultValue).replace(/\r\n?/g, "\n");
  });
}
