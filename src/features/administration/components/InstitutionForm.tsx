import { confirmDiscard } from "../../../shared/ui/unsavedChanges";
import { FileInput } from "../../../shared/ui/FileInput";
import { SaveForLater, useFormDraft } from "../../../shared/ui/FormDraft";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Input, Institution } from "../api/institutions";
import { accessConflicts, currencies, draft, failure, regionField, registeredCurrency, validate, type Draft, type Failure } from "../model/institutions";

type Props = {
  row: Institution | null;
  editable: boolean;
  directory: Institution[];
  close: (reload: boolean) => void;
  save: (input: Input) => Promise<Institution>;
  apply: (saved: Institution) => void;
};

export function InstitutionForm({ row, editable, directory, close, save, apply }: Props) {
  const copy = useFormDraft(["institucion", row?.tenantId], row?.revision);
  const [original] = useState(() => draft(row));
  const [form, setForm] = useState(() => {
    const fields = editable && copy.saved;
    if (!fields) return original;
    return {
      ...original, nombre: fields.nombre ?? original.nombre, dominio: fields.dominio ?? original.dominio,
      codigo: row ? original.codigo : fields.codigo ?? "", anio: row ? original.anio : fields.anio ?? "",
      moneda: fields.moneda === "USD" || fields.moneda === "DOP" ? fields.moneda : original.moneda,
      parametros: fields.parametros ?? original.parametros, logoPng: fields.quitarLogo === "1" ? null : original.logoPng,
    };
  });
  const conflicts: NonNullable<Failure["fields"]> = editable ? accessConflicts(form, directory, row?.tenantId) : {};
  const ambiguous = Object.keys(conflicts).length > 0;
  const changed = (Object.keys(original) as (keyof Draft)[]).some(key => form[key] !== original[key]);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<Failure>();
  const [fileError, setFileError] = useState("");
  const unsaved = editable && (changed || busy || !!fileError);
  const focusError = useRef(false);
  const title = useRef<HTMLHeadingElement>(null);
  const panel = useRef<HTMLFormElement>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { title.current?.focus(); }, []);
  useEffect(() => {
    if (!issue || !focusError.current) return;
    focusError.current = false;
    const invalid = panel.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    const technical = invalid?.closest("details");
    if (technical) technical.open = true;
    (invalid ?? panel.current?.querySelector<HTMLElement>('[role="alert"]'))?.focus();
  }, [issue]);

  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    setForm(old => ({ ...old, [key]: value }));
    setIssue(old => {
      if (!old?.fields?.[key]) return old;
      const fields = { ...old.fields, [key]: undefined };
      return Object.values(fields).some(Boolean) ? { ...old, fields } : undefined;
    });
  }

  async function selectLogo(selected: File) {
    setFileError("");
    setBusy(true);
    try {
      if (selected.type !== "image/png" || !selected.size || selected.size > 262144)
        throw new Error();
      const bytes = new Uint8Array(await selected.arrayBuffer());
      let raw = "";
      for (let i = 0; i < bytes.length; i += 8192)
        raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
      const data = btoa(raw);
      if (!data.startsWith("iVBORw0KGgo")) throw new Error();
      update("logoPng", data);
    } catch {
      setFileError("Selecciona un archivo PNG de hasta 256 KiB o descarta la selección.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !editable || issue?.reload || ambiguous) return;
    const result = validate(form, row);
    if ("fields" in result || fileError) {
      focusError.current = true;
      setIssue({ message: "Revisa los campos marcados.", fields: "fields" in result ? result.fields : {} });
      return;
    }
    setBusy(true);
    setIssue(undefined);
    try {
      const saved = await save(result.input);
      copy.forget();
      apply(saved);
    } catch (error) {
      focusError.current = true;
      setIssue(failure(error));
      setBusy(false);
    }
  }

  function field(key: Exclude<keyof Draft, "logoPng">, label: string, hint?: string) {
    const message = conflicts[key] || issue?.fields?.[key];
    const props = {
      id: key, name: key, required: true,
      readOnly: !editable || ((key === "codigo" || key === "anio") && !!row),
      value: form[key],
      placeholder: editable ? hint : undefined,
      "aria-invalid": !!message, "aria-describedby": message ? key + "-help" : undefined,
    };
    return (
      <div className={"institution-field " + key}>
        <label htmlFor={key}>{label}</label>
        {key === "parametros"
          ? <textarea {...props} rows={5} spellCheck={false} onChange={e => update(key, e.target.value)} />
          : <input {...props} inputMode={key === "anio" ? "numeric" : undefined}
              onChange={e => update(key, e.target.value)} />}
        {message && <small id={key + "-help"} role={conflicts[key] ? "status" : undefined} className="error">{message}</small>}
      </div>
    );
  }

  const existingYear = registeredCurrency(row, form.anio);
  const currencyIssue = issue?.fields?.moneda;
  const region = regionField(form.parametros);
  const logoError = fileError || issue?.fields?.logoPng;
  return (
    <form data-unsaved={unsaved} onSubmit={submit} noValidate className="institution-form surface" ref={panel}>
      <h2 tabIndex={-1} ref={title}>{row ? (editable ? "Editar institución" : "Detalles de la institución") : "Nueva institución"}</h2>
      <p>{row ? <><strong>{row.nombre}</strong><small>{row.activa ? "Activa" : "Inactiva"}. Revisión {row.revision}</small></>
        : "El primer ejercicio activa la institución."}</p>
      {!editable && <p>Solo lectura. {row?.activa ? "Tu cuenta tiene permiso de consulta." : "Activa la institución para editarla."}</p>}
      {issue && <p role="alert" tabIndex={-1} className="error">{issue.message}</p>}
      <fieldset disabled={busy}>
        <legend>Identificación</legend>
        <div className="institution-fields">
          {field("codigo", "Código", row ? undefined : "Ej. INTEC")}
          {field("nombre", "Nombre")}
          {field("dominio", "Dominio", "compras.example.invalid")}
        </div>
        <div className="institution-logo">
          {form.logoPng && <img alt="Logo de la institución" src={"data:image/png;base64," + form.logoPng} />}
          {editable ? (
            <div>
              <label htmlFor="logoPng">Logo (opcional)</label>
              <FileInput id="logoPng" ref={file} accept="image/png" hint="PNG hasta 256 KiB y 1024 × 1024 px"
                aria-describedby={logoError ? "logo-help" : undefined}
                aria-invalid={!!logoError} onChange={e => {
                  const selected = e.target.files?.[0];
                  if (selected) void selectLogo(selected);
                }} />
              {logoError && <small id="logo-help" role="alert" className="error">{logoError}</small>}
              {(form.logoPng || fileError) && <button type="button" className="danger" onClick={() => {
                if (file.current) file.current.value = "";
                if (!fileError) update("logoPng", null);
                setFileError("");
              }}>{fileError ? "Descartar selección" : "Quitar logo"}</button>}
            </div>
          ) : !form.logoPng && <small>Sin logo</small>}
        </div>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Configuración fiscal</legend>
        <div className="institution-fields">
          {field("anio", "Ejercicio fiscal", row ? undefined : "AAAA")}
          <div className="institution-field">
            <label htmlFor="moneda">Moneda</label>
            {existingYear || !editable
              ? <input id="moneda" value={form.moneda} readOnly aria-describedby="moneda-help"
                  aria-invalid={!!currencyIssue} />
              : <select id="moneda" required value={form.moneda} aria-invalid={!!currencyIssue}
                  aria-describedby="moneda-help" onChange={event => update("moneda", event.target.value)}>
                  {!Object.hasOwn(currencies, form.moneda) && <option value={form.moneda} disabled>Selecciona una moneda</option>}
                  {Object.entries(currencies).map(([code, name]) =>
                    <option key={code} value={code}>{code} - {name}</option>)}
                </select>}
            <small hidden={!currencyIssue} id="moneda-help" className={currencyIssue ? "error" : ""}>{currencyIssue ||
              (existingYear ? "La moneda de un ejercicio existente es fija."
                : "Se aplica a los importes de este ejercicio. Los precios del catálogo no se convierten.")}</small>
          </div>
        </div>
        {row && row.ejercicios.length > 1 && <details>
          <summary>Ejercicios registrados</summary>
          <ul>{row.ejercicios.map(item => <li key={item.ejercicioId}>
            {item.anio} {item.moneda} ({item.anio === row.anio ? "vigente" : item.anio > row.anio ? "preparado" : "anterior"})
          </li>)}</ul>
        </details>}
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Información complementaria</legend>
        <div className="institution-field">
          <label htmlFor="region">Región (opcional)</label>
          <input id="region" name="region" type="text" autoComplete="off" maxLength={500}
            value={region?.value ?? ""} readOnly={!editable || !region || region.full} placeholder="Ej. Norte"
            aria-describedby={!region || region.full ? "region-help" : undefined}
            onChange={event => region && update("parametros", region.change(event.target.value))} />
          {(!region || region.full) && <small id="region-help">{region?.full
            ? "Ya hay 50 claves. Retira una antes de añadir la región."
            : "Revisa los datos técnicos para modificar la región."}</small>}
        </div>
        <details className="institution-technical">
          <summary>Datos técnicos</summary>
          {field("parametros", "Parámetros (JSON)", "Hasta 50 claves")}
        </details>
      </fieldset>
      <div className="actions">
        <button type="button" className={issue?.reload ? "danger" : ""} disabled={busy} onClick={() => {
          if (issue?.reload || confirmDiscard(unsaved)) close(!!issue?.reload);
        }}>
          {issue?.reload ? "Descartar y actualizar" : editable ? "Cancelar" : "Volver"}
        </button>
        {editable && !issue?.reload && <SaveForLater draft={copy} disabled={busy} leave={() => close(false)}
          hasFile={!!form.logoPng && form.logoPng !== original.logoPng}
          fields={{ nombre: form.nombre, dominio: form.dominio, codigo: form.codigo, anio: form.anio,
            moneda: form.moneda, parametros: form.parametros, quitarLogo: form.logoPng === null ? "1" : "0" }} />}
        {editable && !issue?.reload &&
          <button type="submit" className="primary" disabled={busy || ambiguous}>{busy ? "Procesando…" : "Guardar cambios"}</button>}
      </div>
    </form>
  );
}
