import { useId, useImperativeHandle, useLayoutEffect, useRef, type ComponentPropsWithRef } from "react";
import { fileSize } from "../lib/fileSize";
import "./fileInput.css";

type Props = Omit<ComponentPropsWithRef<"input">, "type" | "multiple" | "value" | "defaultValue"> & {
  hint: string;
  selected?: File;
};

// El selector nativo conserva teclado, validación y envío. La etiqueta admite nombres largos.
export function FileInput({ ref, onChange, hint, selected, ...props }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const text = useRef<HTMLElement>(null);
  const hintId = useId();
  useImperativeHandle(ref, () => input.current!, []);

  function updateLabel() {
    const file = selected ?? input.current?.files?.[0];
    if (text.current) text.current.textContent = file ? file.name + " (" + fileSize(file.size) + ")" : hint;
  }
  useLayoutEffect(updateLabel);

  return <span className="file-input">
    <input type="file" ref={input} {...props} aria-describedby={[props["aria-describedby"], hintId].filter(Boolean).join(" ")}
      onChange={event => {
        onChange?.(event);
        updateLabel();
      }} />
    <span aria-hidden="true"><span>Elegir archivo</span><bdi ref={text} /></span>
    <small hidden id={hintId}>{hint}</small>
  </span>;
}
