import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Input, Institution } from "../api/institutions";
import { accessConflicts, currencies, draft, failure, regionField, registeredCurrency, validate, type Draft, type Failure } from "../model/institutions";

type Props = {
  row: Institution | null;
  editable: boolean;
  directory: Institution[];
  close: (reload: boolean) => void;
  save: (input: Input) => Promise<void>;
};

export function InstitutionForm({ row, editable, directory, close, save }: Props) {
  const [form, setForm] = useState(() => draft(row));
  const [original] = useState(form);
  const conflicts: NonNullable<Failure["fields"]> = editable ? accessConflicts(form, directory, row?.tenantId) : {};
  const ambiguous = Object.keys(conflicts).length > 0;
  const changed = (Object.keys(original) as (keyof Draft)[]).some(key => form[key] !== original[key]);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<Failure>();
  const [fileError, setFileError] = useState("");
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
      await save(result.input);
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
      "aria-invalid": !!message, "aria-describedby": message || hint ? key + "-help" : undefined,
    };
    return (
      <div className={"institution-field " + key}>
        <label htmlFor={key}>{label}</label>
        {key === "parametros"
          ? <textarea {...props} rows={5} spellCheck={false} onChange={e => update(key, e.target.value)} />
          : <input {...props} inputMode={key === "anio" ? "numeric" : undefined}
              onChange={e => update(key, e.target.value)} />}
        {(message || hint) && <small id={key + "-help"} role={conflicts[key] ? "status" : undefined} className={message ? "error" : ""}>{message || hint}</small>}
      </div>
    );
  }

  const existingYear = registeredCurrency(row, form.anio);
  const currencyIssue = issue?.fields?.moneda;
  const region = regionField(form.parametros);
  const logoError = fileError || issue?.fields?.logoPng;
  return (
    <form data-unsaved={changed} onSubmit={submit} noValidate className="institution-form surface" ref={panel}>
      <h2 tabIndex={-1} ref={title}>{row ? (editable ? "Editar institución" : "Detalles de la institución") : "Nueva institución"}</h2>
      <p>{row ? <><strong>{row.nombre}</strong><small>{row.activa ? "Activa" : "Inactiva"}. Revisión {row.revision}</small></>
        : "La institución se activará al guardar su primer ejercicio."}</p>
      {!editable && <p>Solo lectura. {row?.activa ? "Tu cuenta tiene permiso de consulta." : "Activa la institución para editarla."}</p>}
      {issue && <p role="alert" tabIndex={-1} className="error">{issue.message}</p>}
      <fieldset disabled={busy}>
        <legend>Identificación</legend>
        <div className="institution-fields">
          {field("codigo", "Código", row ? "El código es permanente." : "Hasta 32 letras, números o guiones.")}
          {field("nombre", "Nombre")}
          {field("dominio", "Dominio", "Por ejemplo, compras.example.invalid")}
        </div>
        <div className="institution-logo">
          {form.logoPng && <img alt="Logo de la institución" src={"data:image/png;base64," + form.logoPng} />}
          {editable ? (
            <div>
              <label htmlFor="logoPng">Logo (opcional)</label>
              <input id="logoPng" type="file" ref={file} accept="image/png" aria-describedby="logo-help"
                aria-invalid={!!logoError} onChange={e => {
                  const selected = e.target.files?.[0];
                  if (selected) void selectLogo(selected);
                }} />
              <small id="logo-help" role={logoError ? "alert" : undefined} className={logoError ? "error" : ""}>
                {logoError || "PNG de hasta 256 KiB y 1024 × 1024 píxeles."}
              </small>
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
          {field("anio", "Ejercicio fiscal", row && editable ? "Usa la lista de instituciones para gestionar ejercicios." : undefined)}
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
            <small id="moneda-help" className={currencyIssue ? "error" : ""}>{currencyIssue ||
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
            value={region?.value ?? ""} readOnly={!editable || !region || region.full} aria-describedby="region-help"
            onChange={event => region && update("parametros", region.change(event.target.value))} />
          <small id="region-help">{region?.full
            ? "Ya hay 50 claves. Revisa los datos técnicos para liberar una antes de añadir la región."
            : region
            ? "Zona geográfica de referencia, por ejemplo, Norte. Hasta 500 caracteres. No modifica el acceso."
            : "Consulta los datos técnicos. Se conserva el contenido original hasta que lo revises."}</small>
        </div>
        <details className="institution-technical">
          <summary>Datos técnicos</summary>
          <p>Los datos adicionales se conservan al guardar. Una clave «activo» no cambia el estado de la institución.
            Usa las acciones Activar o Desactivar del registro.</p>
          {field("parametros", "Parámetros (JSON)", "Objeto con un máximo de 50 claves. La región se sincroniza con este campo.")}
        </details>
      </fieldset>
      <div className="actions">
        <button type="button" className={issue?.reload ? "danger" : ""} disabled={busy} onClick={() => close(!!issue?.reload)}>
          {issue?.reload ? "Descartar y actualizar" : editable ? "Cancelar" : "Volver"}
        </button>
        {editable && !issue?.reload &&
          <button type="submit" className="primary" disabled={busy || ambiguous}>{busy ? "Procesando…" : "Guardar cambios"}</button>}
      </div>
    </form>
  );
}
