import { useLayoutEffect, useRef, type ComponentPropsWithoutRef } from "react";

type Props = Omit<ComponentPropsWithoutRef<"select">, "multiple" | "size">;

// El control nativo conserva el foco, el valor del formulario y el menú del sistema.
// La copia visual permite que los nombres largos ocupen varias líneas.
export function WrappedSelect({ onChange, ...props }: Props) {
  const select = useRef<HTMLSelectElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  function updateLabel() {
    if (text.current) text.current.textContent = select.current?.selectedOptions[0]?.label ?? "";
  }
  useLayoutEffect(updateLabel);
  return <span className="wrapped-select">
    <select ref={select} {...props} onChange={event => {
      onChange?.(event);
      if (props.value === undefined) updateLabel();
    }} />
    <span ref={text} aria-hidden="true" />
  </span>;
}
