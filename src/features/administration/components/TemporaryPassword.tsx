import { useEffect, useRef, useState } from "react";
import type { Confirmation, Preview } from "../api/temporary";
import "./temporary.css";

type Props = {
  preview: Preview;
  label: string;
  cancel: (expired: boolean) => void;
  submit: (proof: Confirmation) => void;
};

export function TemporaryPassword({ preview, label, cancel, submit }: Props) {
  const [visible, reveal] = useState(false);
  const [saved, check] = useState(false);
  const [notice, notify] = useState("");
  const title = useRef<HTMLHeadingElement>(null);
  const discard = useRef(cancel);
  useEffect(() => { discard.current = cancel; }, [cancel]);
  useEffect(() => {
    title.current?.focus();
    const expire = () => discard.current(true);
    const timer = window.setTimeout(expire, Number(preview.segundos) * 1000);
    window.addEventListener("pagehide", expire);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", expire);
    };
  }, [preview]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(preview.claveTemporal);
      notify("Contraseña copiada.");
    } catch {
      reveal(true);
      notify("Selecciona la contraseña y cópiala manualmente.");
    }
  }

  return <section className="temporary" aria-labelledby="temporary-title">
    <h3 tabIndex={-1} id="temporary-title" ref={title}>Contraseña temporal</h3>
    <p>Guárdala ahora. No volverá a mostrarse.</p>
    <p className="muted">Tienes 5 minutos para confirmar. Entrégala por un canal privado solo después de confirmar la operación.</p>
    <div className="temporary-value">
      <code dir="ltr" aria-label={visible ? undefined : "Contraseña oculta"}>
        {visible ? preview.claveTemporal : "••••••••••••"}
      </code>
      <div className="actions">
        <button type="button" onClick={() => reveal(v => !v)}>{visible ? "Ocultar" : "Mostrar"}</button>
        <button type="button" onClick={copy}>Copiar</button>
      </div>
    </div>
    <div role="status">{notice}</div>
    <label className="temporary-saved">
      <input type="checkbox" checked={saved} onChange={event => check(event.target.checked)} />
      He guardado la contraseña temporal
    </label>
    <div className="actions">
      <button type="button" onClick={() => cancel(false)}>Descartar contraseña</button>
      <button className="primary" type="button" disabled={!saved}
        onClick={() => submit({ referencia: preview.referencia, guardada: true })}>{label}</button>
    </div>
  </section>;
}
