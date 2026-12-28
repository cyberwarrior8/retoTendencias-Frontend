import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { useActiveReferences, type LoadReferences } from "./useActiveReferences";
import { useState } from "react";
import { change, upload, type References, type Item, type Request } from "../api/catalog";

export type Mode = "new" | "import" | Item;
type Props = {
  mode: Mode; loadReferences: LoadReferences; date: string; locked: boolean; cancel: () => void; send: (input: Request) => void;
};
const template = "version_plantilla,codigo_insumo,nombre_insumo,descripcion_tecnica,codigo_unspsc,"
  + "codigo_auxiliar,codigo_unidad,precio_referencia,estado,vigente_desde\r\n"
  + "PACC-CAT-V1,INS-0002,Resma reciclada,,14111507,211101,RES,12.50,ACTIVO,2027-01-01\r\n";

function Options({ list, label, field, code, ready }: {
  list?: References["unidades"]; ready: boolean; label: string; field: string; code?: string;
}) {
  const [choice, choose] = useState(code ?? "");
  const exists = list?.some(row => row.codigo === choice);
  return <label>{label}
    <WrappedSelect name={field} data-initial={code ?? ""} required disabled={!ready} value={exists ? choice : ""}
      onChange={event => choose(event.target.value)}>
      <option value="">{ready && choice && !exists ? choice + " sin vigencia. Reemplazar" : "Selecciona una opción"}</option>
      {list?.map(row => <option key={row.codigo} value={row.codigo}>{row.codigo} - {row.nombre}</option>)}
    </WrappedSelect>
  </label>;
}

export function Editor({ mode, loadReferences, date, locked, cancel, send }: Props) {
  const item = typeof mode === "object" ? mode : undefined;
  const { refs, state, retry } = useActiveReferences(loadReferences, mode !== "import" && !locked);
  const ready = mode === "import" || state === "ready";
  const [message, setMessage] = useState("");
  return <form data-editable-record onSubmit={event => {
    event.preventDefault();
    if (!ready || locked) return;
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
        <label>Nombre del insumo<textarea className="catalog-name" rows={1} name="nombre" defaultValue={item?.nombre} required /></label>
        <Options ready={ready} label="UNSPSC" field="unspsc" code={item?.codigoUnspsc} list={refs?.unspsc} />
        <Options ready={ready} label="Auxiliar presupuestario" field="auxiliar" code={item?.codigoAuxiliar} list={refs?.auxiliares} />
        <Options ready={ready} label="Unidad de medida" field="unidad" code={item?.codigoUnidad} list={refs?.unidades} />
        <label>Precio de referencia<input name="precio" inputMode="decimal" required
          pattern="[0-9]{1,16}([.][0-9]{1,2})?" title="Usa un punto y hasta dos decimales"
          defaultValue={item?.precioReferencia} /></label>
        <label>Estado del insumo<WrappedSelect name="estado" defaultValue={item?.estado}>
          <option value="ACTIVO">Activo</option><option value="INACTIVO">Inactivo</option>
        </WrappedSelect></label>
        <label>Vigente desde<input type="date" name="fecha" required max="9999-12-31"
          defaultValue={item?.vigenteDesde ?? date} /></label>
        <label className="catalog-wide">Descripción técnica<textarea name="descripcion" defaultValue={item?.descripcionTecnica ?? ""} /></label>
      </div>}
      {!ready && !locked && (state === "loading" ? <p role="status">Consultando referencias vigentes…</p> : <>
        <p role="alert">No se pudieron comprobar las referencias. Se conservan los datos del insumo.</p>
        <button type="button" onClick={retry}>Reintentar consulta de referencias</button>
      </>)}
      {message && <p role="alert" className="error">{message}</p>}
      <div className="actions">
        <button type="button" onClick={cancel}>Cancelar</button>
        <button className="primary" disabled={!ready}>{mode === "import" ? "Validar e importar" : "Guardar insumo"}</button>
      </div>
    </fieldset>
  </form>;
}
