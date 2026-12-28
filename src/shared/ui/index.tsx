import { useEffect, useId, useRef, type ReactNode } from "react";
import { SymbolIcon } from "./Symbol";

const statusIcons = {
  positive: "check", pending: "clock", blocked: "cross", attention: "attention", neutral: "neutral",
} as const;
export type StatusTone = keyof typeof statusIcons;

export function Badge({ tone, children }: { tone: StatusTone; children: string }) {
  return (
    <span className="badge" data-tone={tone}>
      <SymbolIcon name={statusIcons[tone]} />
      {children}
    </span>
  );
}

export function Notice({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="notice">
      <h2>{title}</h2>
      {children}
    </section>
  );
}
export function Field({
  label,
  value,
  onChange,
  error,
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  hint: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        required
        placeholder={hint}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!error}
        aria-describedby={error ? id + "-help" : undefined}
      />
      {error && <p id={id + "-help"} className="error">{error}</p>}
    </div>
  );
}
export function Dialog({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    id = useId();
  useEffect(() => {
    const node = ref.current!;
    const trigger = document.activeElement;
    node.showModal();
    return () => {
      node.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <h2 id={id}>{title}</h2>
      {children}
    </dialog>
  );
}
export function Pager({
  page,
  total,
  change,
}: {
  page: number;
  total: number;
  change: (n: number) => void;
}) {
  const navigation = useRef<HTMLElement>(null);
  function goTo(next: number) {
    // Antes de deshabilitar el botón, dejar Tab en el inicio de la paginación.
    if (next === 1 || next === total) navigation.current?.focus();
    change(next);
  }
  return (
    <nav ref={navigation} tabIndex={-1} className="pager" aria-label="Paginación">
      <button disabled={page <= 1} onClick={() => goTo(page - 1)}>
        Anterior
      </button>
      <span role="status">
        {page} de {total}
      </span>
      <button disabled={page >= total} onClick={() => goTo(page + 1)}>
        Siguiente
      </button>
    </nav>
  );
}
export function Timeline({
  events,
}: {
  events: { title: string; detail: string }[];
}) {
  return (
    <ol className="timeline">
      {events.map((e) => (
        <li key={e.title}>
          <strong>{e.title}</strong><small>{e.detail}</small>
        </li>
      ))}
    </ol>
  );
}
export function Summary({
  label,
  value,
}: {
  label: string;
  value: string | null;
}) {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong>{value === null ? "Sin configuración" : value}</strong>
    </div>
  );
}
export function ErrorSummary({
  message,
  focus,
}: {
  message: string;
  focus: () => void;
}) {
  return (
    <div role="alert">
      <button className="link error" onClick={focus} type="button">
        {message}
      </button>
    </div>
  );
}
