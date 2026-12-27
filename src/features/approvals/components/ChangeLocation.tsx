import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import type { Location } from "../model/decisions";

type Props = {
  value?: Location; count: number; disabled: boolean; error?: string;
  onChange: (value?: Location) => void;
};

export function ChangeLocation({ value, count, disabled, error, onChange }: Props) {
  const line = value?.seccion === "linea" || value?.seccion === "cantidad";
  const quarter = value?.seccion === "cantidad";
  const invalid = !value ? "section" : line && !value.linea ? "line" : "quarter";
  function validation(field: string) {
    return { required: true, disabled, "aria-invalid": !!error && invalid === field,
      "aria-describedby": error && invalid === field ? "location-problem" : undefined };
  }
  return <div className="change-location">
    <label>¿Qué debe corregirse?
      <WrappedSelect {...validation("section")} value={value?.seccion ?? ""}
        onChange={event => onChange(event.target.value ? { seccion: event.target.value } : undefined)}>
        <option value="">Selecciona la ubicación</option>
        <option value="cabecera">Cabecera</option>
        <option value="linea">Línea del requerimiento</option>
        <option value="cantidad">Cantidad trimestral</option>
      </WrappedSelect>
    </label>
    {line && <label>Línea afectada
      <WrappedSelect {...validation("line")} value={value.linea ?? ""}
        onChange={event => onChange({ ...value, linea: Number(event.target.value) || null })}>
        <option value="">Selecciona la línea</option>
        {Array.from({ length: count }, (_, index) =>
          <option key={index} value={index + 1}>Línea {index + 1}</option>)}
      </WrappedSelect>
    </label>}
    {quarter && <label>Trimestre afectado
      <WrappedSelect {...validation("quarter")} value={value.trimestre ?? ""}
        onChange={event => onChange({ ...value, trimestre: Number(event.target.value) || null })}>
        <option value="">Selecciona el trimestre</option>
        {[1, 2, 3, 4].map(n => <option value={n} key={n}>T{n}</option>)}
      </WrappedSelect>
    </label>}
    {error && <small className="error" role="alert" id="location-problem">{error}</small>}
  </div>;
}
