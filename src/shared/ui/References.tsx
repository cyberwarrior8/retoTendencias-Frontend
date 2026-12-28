import { useRef, useState } from "react";
import "./references.css";

type Values = Record<string, string | null | undefined>;

function Reference({ label, value }: { label: string; value: string }) {
  const field = useRef<HTMLElement>(null);
  const [notice, report] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      report("Copiado");
    } catch {
      const selection = window.getSelection();
      if (selection && field.current) {
        const range = document.createRange();
        range.selectNodeContents(field.current);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      report("Copia el texto manualmente.");
    }
  }
  return <div className="reference">
    <span>{label}</span>
    <bdi ref={field} dir="ltr">{value}</bdi>
    <button type="button" className="link" onClick={copy} aria-label={"Copiar " + label}>Copiar</button>
    <span role="status">{notice}</span>
  </div>;
}

export function References({ values, label = "Referencias" }: { values: Values; label?: string }) {
  const entries = Object.entries(values).filter((entry): entry is [string, string] =>
    typeof entry[1] === "string" && !!entry[1].trim());
  if (!entries.length) return null;
  return <details className="support-refs">
    <summary>{label}</summary>
    {entries.map(([name, value]) => <Reference key={name + "/" + value} label={name} value={value} />)}
  </details>;
}

type RequestKeys = { requerimientoId: string; departamentoId?: string; periodoId?: string };
export function RequestRefs({ row, extra }: { row: RequestKeys; extra?: Values }) {
  return <References values={{ Requerimiento: row.requerimientoId, Departamento: row.departamentoId,
    Periodo: row.periodoId, ...extra }} />;
}
