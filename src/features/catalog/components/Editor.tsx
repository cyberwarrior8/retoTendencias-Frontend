import { catalogLabel, categoryLabel } from "../../../shared/catalogLabels";
import { CategoryHelp } from "../../../shared/ui/PurchaseCategory";
import { FileInput } from "../../../shared/ui/FileInput";
import { SaveForLater, textFields, type FormDraft } from "../../../shared/ui/FormDraft";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { useActiveReferences, type LoadReferences } from "./useActiveReferences";
import { useState } from "react";
import { confirmDiscard, hasRecordChanges } from "../../../shared/ui/unsavedChanges";
import { change, upload, type References, type Item, type Request } from "../api/catalog";

export type Mode = "new" | "import" | Item;
type Props = {
  copy: FormDraft;
  mode: Mode; loadReferences: LoadReferences; date: string; locked: boolean; cancel: () => void; send: (input: Request) => void;
};
const template = "version_plantilla,codigo_insumo,nombre_insumo,descripcion_tecnica,codigo_unspsc,"
  + "codigo_auxiliar,codigo_unidad,precio_referencia,estado,vigente_desde\r\n"
  + "PACC-CAT-V1,INS-0002,Resma reciclada,,14111507,211101,RES,12.50,ACTIVO,2027-01-01\r\n";

type Codes = { unspsc: string; auxiliar: string; unidad: string };
function Options({ list, label, field, code, ready, codes, change }: {
  list?: References["unidades"]; ready: boolean; label: string; field: keyof Codes; code?: string;
  codes: Codes; change: (next: Codes) => void;
}) {
  const choice = codes[field];
  const exists = list?.some(row => row.codigo === choice);
  return <label>{label}
    <WrappedSelect name={field} data-initial={code ?? ""} data-current={choice}
      required disabled={!ready} value={exists ? choice : ""}
      onChange={event => change({ ...codes, [field]: event.target.value })}>
      <option value="">{ready && choice && !exists ? choice + " sin vigencia. Reemplazar" : "Selecciona una opción"}</option>
      {list?.map(row => <option key={row.codigo} value={row.codigo}>{catalogLabel(row.nombre, row.codigo)}</option>)}
    </WrappedSelect>
  </label>;
}

export function Editor({ copy, mode, loadReferences, date, locked, cancel, send }: Props) {
  const item = typeof mode === "object" ? mode : undefined;
  const { refs, state, retry } = useActiveReferences(loadReferences, mode !== "import" && !locked);
  const ready = mode === "import" || state === "ready";
  const [message, setMessage] = useState("");
  const [fields] = useState(copy.saved);
  const baseline = {
    codigo: item?.codigo ?? "", nombre: item?.nombre ?? "", descripcion: item?.descripcionTecnica ?? "",
    precio: item?.precioReferencia ?? "", estado: item?.estado ?? "ACTIVO", fecha: item?.vigenteDesde ?? date,
    unspsc: item?.codigoUnspsc ?? "", auxiliar: item?.codigoAuxiliar ?? "", unidad: item?.codigoUnidad ?? "",
    ...copy.saved,
  };
  const [codes, changeCodes] = useState<Codes>(() => ({
    unspsc: fields?.unspsc ?? item?.codigoUnspsc ?? "",
    auxiliar: fields?.auxiliar ?? item?.codigoAuxiliar ?? "",
    unidad: fields?.unidad ?? item?.codigoUnidad ?? "",
  }));
  const selection = { codes, change: changeCodes, ready };
  return <form data-editable-record data-unsaved={locked} onSubmit={event => {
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
        <p>Un error impide importar el archivo completo.</p>
        <p><a href={"data:text/csv;charset=utf-8," + encodeURIComponent(template)} download="PACC-CAT-V1.csv">
          Descargar ejemplo CSV</a></p>
        <label>Archivo CSV o XLSX<FileInput required name="archivo" accept=".csv,.xlsx"
          hint="PACC-CAT-V1 en CSV UTF-8 o XLSX con hoja Insumos. Hasta 5 000 filas y 5 MB" /></label>
      </> : <div className="catalog-fields">
        <label>Código del insumo<input name="codigo" data-initial={baseline.codigo} placeholder="Ej. INS-0002" defaultValue={item?.codigo ?? fields?.codigo} required readOnly={!!item}
          pattern="[A-Z0-9_\-]{2,32}" title="De 2 a 32 letras mayúsculas, dígitos, guion o guion bajo" /></label>
        <label>Nombre del insumo<textarea className="catalog-name" rows={1} name="nombre" data-initial={baseline.nombre} placeholder="Ej. Papel reciclado A4" defaultValue={fields?.nombre ?? item?.nombre} required /></label>
        <div>
          <Options {...selection} label={categoryLabel} field="unspsc" code={baseline.unspsc} list={refs?.unspsc} />
          <CategoryHelp />
        </div>
        <Options {...selection} label="Auxiliar presupuestario" field="auxiliar" code={baseline.auxiliar} list={refs?.auxiliares} />
        <Options {...selection} label="Unidad de medida" field="unidad" code={baseline.unidad} list={refs?.unidades} />
        <label>Precio de referencia<input name="precio" data-initial={baseline.precio} placeholder="0.00" inputMode="decimal" required
          pattern="[0-9]{1,16}([.][0-9]{1,2})?" title="Usa un punto y hasta dos decimales"
          defaultValue={fields?.precio ?? item?.precioReferencia} /></label>
        <label>Estado del insumo<WrappedSelect name="estado" data-initial={baseline.estado} defaultValue={fields?.estado ?? item?.estado}>
          <option value="ACTIVO">Activo</option><option value="INACTIVO">Inactivo</option>
        </WrappedSelect></label>
        <label>Vigente desde<input type="date" name="fecha" data-initial={baseline.fecha} required max="9999-12-31"
          defaultValue={fields?.fecha ?? item?.vigenteDesde ?? date} /></label>
        <label className="catalog-wide">Descripción técnica<textarea name="descripcion" data-initial={baseline.descripcion} placeholder="Ej. 80 g/m², resma de 500 hojas" defaultValue={fields?.descripcion ?? item?.descripcionTecnica ?? ""} /></label>
      </div>}
      {!ready && !locked && (state === "loading" ? <p role="status">Consultando referencias vigentes…</p> : <>
        <p role="alert">No se pudieron comprobar las referencias. Se conservan los datos del insumo.</p>
        <button type="button" onClick={retry}>Reintentar consulta de referencias</button>
      </>)}
      {message && <p role="alert" className="error">{message}</p>}
      <div className="actions">
        <button type="button" onClick={event => {
          const form = event.currentTarget.form;
          if (form && confirmDiscard(hasRecordChanges(form))) cancel();
        }}>Cancelar</button>
        {mode !== "import" && <SaveForLater draft={copy} leave={cancel} disabled={locked}
          fields={form => ({ ...codes, ...textFields(form, "codigo", "nombre", "descripcion", "precio", "fecha", "estado") })} />}
        <button className="primary" disabled={!ready}>{mode === "import" ? "Validar e importar" : "Guardar insumo"}</button>
      </div>
    </fieldset>
  </form>;
}
