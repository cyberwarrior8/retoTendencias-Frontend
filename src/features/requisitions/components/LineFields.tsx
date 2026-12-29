import { CategoryHelp } from "../../../shared/ui/PurchaseCategory";
import { catalogLabel, categoryLabel } from "../../../shared/catalogLabels";
import { useState } from "react";
import { displayQuantity } from "../../../shared/decimal";
import { amount, calculate, quarters, type Field, type Issue, type Line } from "../model/lines";

type Props = {
  line: Line; currency: string; editable: boolean; dirty: boolean; issue?: Issue; previewIssue?: Issue;
  update: (field: Field, value: string) => void;
};

export function LineFields({ line, currency, editable, dirty, issue, previewIssue, update }: Props) {
  const [typing, setTyping] = useState<{ name: Field; value: string }>();
  const result = dirty ? calculate(line) : null;
  const annual = !result ? line.importeAnual : result.field ? "—" : amount(result.annual);
  function field(name: Field) {
    const error = issue?.field === name ? "line-feedback"
      : previewIssue?.field === name ? "line-preview-error" : undefined;
    const hint = "line-hint-" + (name.startsWith("cantidad") ? "quantity" : name);
    const description = [error, editable && hint].filter(Boolean).join(" ");
    const quantity = name.startsWith("cantidad");
    const value = line[name] ?? "";
    return {
      name, value: typing?.name === name ? typing.value : quantity ? displayQuantity(value) : value,
      placeholder: !editable ? undefined : quantity ? "Ej. 12.5"
        : name === "rubro" ? "Ej. Materiales de oficina"
        : name === "precioUnitario" ? "Ej. 1250.50" : "Ej. Papel A4, 80 g/m², resma de 500 hojas",
      readOnly: !editable, "aria-invalid": !!error,
      "aria-describedby": description || undefined,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        if (quantity) setTyping({ name, value: e.target.value });
        update(name, e.target.value);
      },
      onBlur: () => setTyping(undefined),
    };
  }

  return <>
    <h3>{catalogLabel(line.nombreInsumo, line.codigoInsumo)}</h3>
    <dl className="line-codes">
      <div><dt>{categoryLabel}</dt><dd>{catalogLabel(line.nombreUnspsc, line.codigoUnspsc)}</dd></div>
      <div><dt>Unidad de medida</dt><dd>{catalogLabel(line.nombreUnidad, line.codigoUnidad)}</dd></div>
      <div><dt>Auxiliar presupuestario</dt><dd>{catalogLabel(line.nombreAuxiliar, line.codigoAuxiliar)}</dd></div>
      <div><dt>Revisión del insumo</dt><dd>{line.revisionInsumo}</dd></div>
    </dl>
    <CategoryHelp />
    <div className="line-fields">
      <div>
        <label>Rubro<input {...field("rubro")} required /></label>
        {editable && <small hidden id="line-hint-rubro">Ej. Materiales de oficina</small>}
      </div>
      <div>
        <label>Precio unitario ({currency})<input {...field("precioUnitario")} inputMode="decimal" required /></label>
        {editable && <small hidden id="line-hint-precioUnitario">
          Ej. 1250.50. Usa punto decimal y hasta 2 decimales.
        </small>}
      </div>
    </div>
    <label>Descripción técnica<textarea {...field("descripcionTecnica")} /></label>
    {editable && <small hidden id="line-hint-descripcionTecnica">
      Ej. Papel A4 blanco, 80 g/m², resma de 500 hojas.
    </small>}
    {editable && <small hidden id="line-hint-quantity">
      Cantidades de T1 a T4. Ej. 12.5. Usa punto decimal y hasta 4 decimales. Escribe 0 si no se requiere en ese trimestre.
    </small>}
    <div className="line-quarters">
      {quarters.map(q => <div key={q}>
        <label>Cantidad T{q}<input {...field(`cantidadT${q}`)} inputMode="decimal" required /></label>
        <small>Importe T{q}</small>
        <strong>{result ? result.parts?.[q - 1] ?? "—" : line[`importeT${q}`]}</strong>
      </div>)}
    </div>
    <p className="metric">Anual de la línea <strong>{annual} {currency}</strong></p>
  </>;
}
