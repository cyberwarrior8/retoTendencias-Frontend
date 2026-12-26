import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { useLayoutEffect, useRef, useState } from "react";
import { useUnsavedChanges } from "../../../shared/auth/context";
import { change, upload, type References, type Item, type Request } from "../api/catalog";

export type Mode = "new" | "import" | Item;
type Props = {
  mode: Mode; refs: References; date: string; locked: boolean; cancel: () => void; send: (input: Request) => void;
};
const template = "version_plantilla,codigo_insumo,nombre_insumo,descripcion_tecnica,codigo_unspsc,"
  + "codigo_auxiliar,codigo_unidad,precio_referencia,estado,vigente_desde\r\n"
  + "PACC-CAT-V1,INS-0002,Resma reciclada,,14111507,211101,RES,12.50,ACTIVO,2027-01-01\r\n";

function Options({ list, label, field, code }: {
  list: References["unidades"]; label: string; field: string; code?: string;
}) {
  const exists = list.some(row => row.codigo === code);
  return <label>{label}
    <WrappedSelect name={field} required defaultValue={exists ? code : ""}>
      <option value="">{code && !exists ? code + " sin vigencia. Reemplazar" : "Selecciona una opción"}</option>
      {list.map(row => <option key={row.codigo} value={row.codigo}>{row.codigo} · {row.nombre}</option>)}
    </WrappedSelect>
  </label>;
}

function formValues(form: HTMLFormElement) {
  return JSON.stringify(Array.from(new FormData(form), ([key, value]) => [
    key, typeof value === "string" ? value : value.name,
  ]));
}

export function Editor({ mode, refs, date, locked, cancel, send }: Props) {
  const item = typeof mode === "object" ? mode : undefined;
  const [message, setMessage] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const initialValues = useRef("");
  const [dirty, markDirty] = useState(false);
  useLayoutEffect(() => { initialValues.current = formValues(form.current!); }, []);
  const confirmExit = useUnsavedChanges(dirty || locked);
  return <form ref={form} onChange={event => {
    markDirty(formValues(event.currentTarget) !== initialValues.current);
  }} onSubmit={event => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const value = (key: string) => String(fields.get(key) ?? "");
    // El navegador representa CRLF y CR como LF en textarea. No cambiar el texto al editar solo el precio.
    const original = (key: string, before?: string | null) => {
      const current = value(key);
      return typeof before === "string" && before.replace(/\r\n?/g, "\n") === current ? before : current;
    };
    const reference = crypto.randomUUID();
    setMessage("");
    if (mode === "import") {
      const file = fields.get("archivo");
      if (!(file instanceof File)) return;
      try { send(upload(file, reference)); }
      catch (error) { setMessage((error as Error).message); }
    } else {
      send(change({
        codigo: value("codigo"), nombre: original("nombre", item?.nombre),
        descripcionTecnica: original("descripcion", item?.descripcionTecnica) || null,
        codigoUnspsc: value("unspsc"), codigoAuxiliar: value("auxiliar"), codigoUnidad: value("unidad"),
        precioReferencia: value("precio"), vigenteDesde: value("fecha"), estado: value("estado"),
        referenciaOperacion: reference, revisionEsperada: item?.revision,
      }));
    }
  }}>
    <fieldset disabled={locked}>
      <legend>{item ? "Editar revisión " + item.revision : mode === "new" ? "Nuevo insumo" : "Importar catálogo"}</legend>
      {mode === "import" ? <>
        <p>Usa PACC-CAT-V1 en CSV UTF-8 o XLSX con la hoja Insumos. Reemplaza el ejemplo y conserva las columnas.
          Máximo 5 000 filas de datos y 5 000 000 bytes. Si hay errores se rechaza todo el archivo.</p>
        <p><a href={"data:text/csv;charset=utf-8," + encodeURIComponent(template)} download="PACC-CAT-V1.csv">
          Descargar ejemplo CSV</a></p>
        <label>Archivo CSV o XLSX<input required type="file" name="archivo" accept=".csv,.xlsx" /></label>
      </> : <div className="catalog-fields">
        <label>Código del insumo<input name="codigo" defaultValue={item?.codigo} required readOnly={!!item}
          pattern="[A-Z0-9_\-]{2,32}" title="De 2 a 32 letras mayúsculas, dígitos, guion o guion bajo" /></label>
        <label>Nombre del insumo<textarea rows={2} name="nombre" defaultValue={item?.nombre} required /></label>
        <Options label="UNSPSC" field="unspsc" code={item?.codigoUnspsc} list={refs.unspsc} />
        <Options label="Auxiliar presupuestario" field="auxiliar" code={item?.codigoAuxiliar} list={refs.auxiliares} />
        <Options label="Unidad de medida" field="unidad" code={item?.codigoUnidad} list={refs.unidades} />
        <label>Precio de referencia<input name="precio" inputMode="decimal" required
          pattern="[0-9]{1,16}([.][0-9]{1,2})?" title="Usa un punto y hasta dos decimales"
          defaultValue={item?.precioReferencia} /></label>
        <label>Estado<WrappedSelect name="estado" defaultValue={item?.estado}>
          <option value="ACTIVO">Activo</option><option value="INACTIVO">Inactivo</option>
        </WrappedSelect></label>
        <label>Vigente desde<input type="date" name="fecha" required max="9999-12-31"
          defaultValue={item?.vigenteDesde ?? date} /></label>
        <label className="catalog-wide">Descripción técnica<textarea name="descripcion" defaultValue={item?.descripcionTecnica ?? ""} /></label>
      </div>}
      {message && <p role="alert" className="error">{message}</p>}
      <div className="actions">
        <button type="button" onClick={() => { if (confirmExit()) cancel(); }}>Cancelar</button>
        <button className="primary">{mode === "import" ? "Validar e importar" : "Guardar insumo"}</button>
      </div>
    </fieldset>
  </form>;
}
