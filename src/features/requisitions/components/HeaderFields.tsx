import { requestContext, shortKey } from "../../../shared/references";
import { RequestRefs } from "../../../shared/ui/References";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import type { Header, Options } from "../api/headers";
import { caption, choices, comparedLabels, editable, fields, fixed, labels, values, type Field, type Values } from "../model/headers";

type Props = {
  options: Options; source?: Header; data: Values; errors?: Partial<Values>;
  change: (field: Field, input: string) => void;
};

export function HeaderFields({ source, data, options, errors, change }: Props) {
  const available = choices(options, data);
  return <div className="draft-fields">
    {fields.map(field => {
      const list = available[field];
      const locked = source && fixed(field);
      const selected = list.find(ref => ref.id === data[field]);
      const missing = data[field] && !selected;
      const message = errors?.[field] || (missing ? "Esta referencia ya no está disponible." : "");
      const fallback = source && data[field] === source[field] ? caption(source, field) : "ID " + data[field];
      const name = "draft-" + field;
      const hint = locked ? undefined : field === "ejercicioId" ? "Selecciona el ejercicio fiscal."
        : field === "periodoId" ? "Elige un periodo abierto del ejercicio seleccionado." : undefined;
      const description = [message && name + "-error", hint && name + "-hint"].filter(Boolean).join(" ");
      return <div key={field}>
        <label htmlFor={name}>{labels[field]}</label>
        <WrappedSelect id={name} name={field} required={fixed(field)} value={data[field]}
          onChange={event => change(field, event.target.value)}
          aria-invalid={!!message} aria-describedby={description || undefined}
          disabled={!!locked || !list.length && !missing}>
          <option value="">{field === "ejercicioId" ? "Selecciona el ejercicio" : field === "periodoId"
            ? "Elige un periodo abierto" : fixed(field) ? "Selecciona una opción" : "Sin asignar"}</option>
          {missing && <option disabled value={data[field]}>{fallback} (no disponible)</option>}
          {list.map(row => <option key={row.id} value={row.id}>{row.label}</option>)}
        </WrappedSelect>
        {hint && <small hidden id={name + "-hint"}>{hint}</small>}
        {message && <small className="error" id={name + "-error"}>{message}</small>}
      </div>;
    })}
  </div>;
}

export function HeaderRefs({ row }: { row: Header }) {
  return <>
    {row.areaId && <small>Área {caption(row, "areaId")}</small>}
    {row.responsableId && <small>Responsable {caption(row, "responsableId")}</small>}
    <RequestRefs row={row} extra={{ Proyecto: row.proyectoId, Fuente: row.fuenteId,
      Área: row.areaId, Responsable: row.responsableId }} />
  </>;
}

export function Summary({ row }: { row: Header }) {
  return <>
    <strong>{requestContext(row)}</strong>
    <small>Solicitud {shortKey(row.requerimientoId)}. Revisión {row.revision}</small>
    <HeaderRefs row={row} />
    <small>{lineCount(row.numeroLineas)}. Total anual {row.montoAnual} {row.moneda}</small>
  </>;
}

export const lineCount = (n: number) => n === 1 ? "1 línea" : n + " líneas";

export function Changes({ source, draft, current, options }: {
  source: Header; draft: Values; current: Header; options: Options;
}) {
  const latest = values(current);
  const prior = values(source);
  const list = choices(options, latest);
  const changed = editable.filter(field => latest[field] !== prior[field] || draft[field] !== prior[field]);
  function display(field: Field, id: string) {
    if (!id) return "Sin asignar";
    return list[field].find(choice => choice.id === id)?.label ??
      (id === latest[field] ? caption(current, field) : id === prior[field] ? caption(source, field) : "ID " + id);
  }
  return <div>
    <p>Revisión {source.revision} → {current.revision}. Revisa los cambios antes de seguir.</p>
    {changed.length ? <dl className="draft-comparison">
      {changed.map(field => {
        const [actual, proposal] = comparedLabels(latest[field], display(field, latest[field]),
          draft[field], display(field, draft[field]));
        return <div key={field}>
          <dt>{labels[field]}</dt>
          <dd>Actual {actual}</dd>
          <dd>Tu propuesta {proposal}</dd>
        </div>;
      })}
    </dl> : <p>La cabecera conserva los mismos valores.</p>}
    <p>Al conservar tu propuesta solo se reemplazarán los campos que editaste.</p>
  </div>;
}
