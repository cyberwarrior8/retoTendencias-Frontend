import { amount, calculate, quarters, type Field, type Issue, type Line } from "../model/lines";

type Props = {
  line: Line; currency: string; editable: boolean; dirty: boolean; issue?: Issue;
  update: (field: Field, value: string) => void;
};

export function LineFields({ line, currency, editable, dirty, issue, update }: Props) {
  const result = dirty ? calculate(line) : null;
  const annual = !result ? line.importeAnual : result.field ? "—" : amount(result.annual);
  function field(name: Field) {
    const invalid = issue?.field === name;
    return {
      name, value: line[name] ?? "", readOnly: !editable, "aria-invalid": invalid,
      "aria-describedby": invalid ? "line-feedback" : undefined,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => update(name, e.target.value),
    };
  }

  return <>
    <h3>{line.codigoInsumo} · {line.nombreInsumo}</h3>
    <dl className="line-codes">
      <div><dt>Revisión del insumo</dt><dd>{line.revisionInsumo}</dd></div>
      <div><dt>UNSPSC</dt><dd>{line.codigoUnspsc}</dd></div>
      <div><dt>Auxiliar</dt><dd>{line.codigoAuxiliar}</dd></div>
      <div><dt>Unidad</dt><dd>{line.codigoUnidad}</dd></div>
    </dl>
    <div className="line-fields">
      <label>Rubro<input {...field("rubro")} required /></label>
      <label>Precio unitario ({currency})<input {...field("precioUnitario")} inputMode="decimal" required /></label>
    </div>
    <label>Descripción técnica<textarea {...field("descripcionTecnica")} /></label>
    {editable && <small>Usa punto decimal. Hasta dos decimales para el precio y cuatro para las cantidades.</small>}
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
