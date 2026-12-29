import { catalogLabel, categoryLabel } from "../../../shared/catalogLabels";
import { CategoryHelp } from "../../../shared/ui/PurchaseCategory";
import { DraftDefaults, SaveForLater, SaveQuery, textFields, useFormDraft, useFormReader } from "../../../shared/ui/FormDraft";
import { useEffect, useRef, useState } from "react";
import { ApiError } from "../../../shared/api/client";
import type { components } from "../../../shared/api/contract/openapi";
import { id } from "../../../shared/api/contract/id";
import { numberLiteral, parseExact } from "../../../shared/api/contract/numbers";
import { usePortal } from "../../../shared/auth/context";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";

const families = {
  unspsc: [categoryLabel, "[0-9]{8}", "8 dígitos"],
  auxiliares: ["Auxiliar presupuestario", "[A-Z0-9.\\-]{2,20}", "2 a 20 letras mayúsculas, dígitos, puntos o guiones"],
  unidades: ["Unidad de medida", "[A-Z0-9]{2,16}", "2 a 16 letras mayúsculas o dígitos"],
} as const;
export type Kind = keyof typeof families;
export const referenceLinks = [
  ["unspsc", categoryLabel],
  ["auxiliares", "Auxiliares presupuestarios"],
  ["unidades", "Unidades de medida"],
] as const satisfies readonly (readonly [Kind, string])[];
type Row = ReturnType<typeof read>;
const route = "catalogo/referencias/gestion";

function read(value: unknown) {
  const r = value as components["schemas"]["ReferenciaAdministrada"];
  if (!Object.hasOwn(families, r?.tipo) || !r.codigo || !r.nombre || typeof r.activo !== "boolean")
    throw new Error("Referencia inválida");
  return { ...r, revision: id(numberLiteral(r.revision)) };
}

export function ReferencesEditor({ initialKind, close }: { initialKind: Kind; close: () => void }) {
  const { api } = usePortal();
  const [rows, show] = useState<Row[]>();
  const [kind, choose] = useState<Kind>(initialKind);
  const [editing, edit] = useState<Row>();
  const copy = useFormDraft(["referencia", kind, editing?.codigo], editing?.revision);
  const readFilter = useFormReader();
  const filter = useFormDraft(["consulta", "referencias", kind]);
  const [query, search] = useState(filter.saved?.texto ?? "");
  const [error, fail] = useState("");
  const [status, report] = useState("");
  const [busy, wait] = useState(false);
  const [reload, refresh] = useState(0);
  const [label, pattern, hint] = families[kind];
  const heading = useRef<HTMLHeadingElement>(null);
  const name = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const confirmation = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (status) confirmation.current?.focus(); }, [status]);
  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => { if (editing) name.current?.focus(); }, [editing]);
  useEffect(() => {
    const controller = new AbortController();
    api(route, data => (data as unknown[]).map(read), { parseJson: parseExact, signal: controller.signal })
      .then(show).catch(() => { if (!controller.signal.aborted) fail("No se pudieron consultar las referencias."); });
    return () => controller.abort();
  }, [api, reload]);

  function reset() {
    edit(undefined);
    show(undefined);
    fail("");
    search("");
    refresh(n => n + 1);
  }

  async function save(form: HTMLFormElement) {
    const data = new FormData(form);
    const codigo = String(data.get("codigo"));
    const nombre = String(data.get("nombre")).trim();
    const activo = data.get("activo") !== "no";
    report("");
    if (!nombre) return fail("Indica un nombre.");
    wait(true);
    fail("");
    try {
      const saved = await api(route, read, {
        method: "PUT", parseJson: parseExact, signal: AbortSignal.timeout(30000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tipo: kind, codigo, nombre, activo, revisionEsperada: editing?.revision ?? 0 }),
      });
      if (saved.codigo !== codigo || saved.tipo !== kind || saved.activo !== activo || saved.nombre !== nombre)
        throw new Error();
      copy.forget();
      reset();
      report("Referencia " + codigo + " guardada.");
    } catch (e) {
      fail(e instanceof ApiError && e.status === 409 ? "Código existente o revisión desactualizada. Actualiza las referencias."
        : "No se confirmó el cambio. Actualiza las referencias antes de reintentar.");
    } finally { wait(false); }
  }

  const filtered = rows?.filter(r => r.tipo === kind &&
    (r.codigo + " " + r.nombre).toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <div className="toolbar">
      <h2 ref={heading} tabIndex={-1}>{referenceLinks.find(([key]) => key === kind)?.[1]}</h2>
      <button disabled={busy} onClick={close}>Volver a insumos</button>
    </div>
    {kind === "unspsc" && <CategoryHelp />}
    {error && <p role="alert">{error}</p>}
    {status && <p role="status" ref={confirmation} tabIndex={-1}>{status}</p>}
    <div className="catalog-filters">
      <label>Tipo de referencia<WrappedSelect value={kind} disabled={busy || !rows || !!editing} onChange={e => {
        choose(e.target.value as Kind);
        search(readFilter(["consulta", "referencias", e.target.value])?.texto ?? "");
        report(""); fail("");
      }}>
        {Object.entries(families).map(([key, [name]]) => <option key={key} value={key}>{name}</option>)}
      </WrappedSelect></label>
      <div className="query-field">
        <input type="search" aria-label="Buscar referencia" aria-description="Código o nombre"
          placeholder={kind === "unspsc" ? "Ej. 1411" : kind === "unidades" ? "Ej. RES" : "Ej. 2111"}
          value={query} onChange={e => search(e.target.value)} />
        <SaveQuery name="búsqueda de referencias" draft={filter} fields={{ texto: query }} disabled={busy} />
      </div>
      <button disabled={busy} onClick={() => { reset(); report(""); }}>Actualizar referencias</button>
    </div>
    {!rows && !error && <p role="status">Consultando referencias…</p>}
    {rows && <form data-editable-record key={kind + editing?.codigo} onSubmit={e => { e.preventDefault(); void save(e.currentTarget); }}>
      <fieldset disabled={busy}>
        <legend>{editing ? "Editar" : "Registrar"} {label}</legend>
        <DraftDefaults draft={copy}>{initial =>
          <div className="catalog-fields">
            <label>Código de referencia<input name="codigo" required pattern={pattern} title={hint}
              readOnly={!!editing} data-initial={editing?.codigo ?? copy.saved?.codigo ?? ""}
              defaultValue={editing?.codigo ?? initial.codigo}
              placeholder={kind === "unspsc" ? "Ej. 14111507" : kind === "unidades" ? "Ej. RES" : "Ej. 211101"}
              aria-description={hint} /></label>
            <label>Nombre de referencia<input ref={name} name="nombre" required maxLength={200}
              data-initial={copy.saved?.nombre ?? editing?.nombre ?? ""} defaultValue={initial.nombre ?? editing?.nombre} /></label>
            {editing && <label>Estado de la referencia<WrappedSelect name="activo"
              data-initial={copy.saved?.activo ?? (editing.activo ? "si" : "no")} defaultValue={initial.activo ?? (editing.activo ? "si" : "no")}>
              <option value="si">Activa</option><option value="no">Inactiva</option>
            </WrappedSelect></label>}
          </div>
        }</DraftDefaults>
        <div className="actions">
          {editing && <button type="button" onClick={() => {
            edit(undefined);
            fail("");
            report("");
            (opener.current?.isConnected ? opener.current : heading.current)?.focus();
          }}>Cancelar</button>}
          <SaveForLater draft={copy} fields={form => textFields(form, "codigo", "nombre", "activo")} leave={close} />
          <button className="primary">Guardar referencia</button>
        </div>
      </fieldset>
    </form>}
    {filtered && <p>{filtered.length === 1 ? "1 referencia" : filtered.length + " referencias"}. Las inactivas se conservan en el historial.</p>}
    {filtered?.map(row => <article className="toolbar" key={row.codigo}>
      <div><strong>{catalogLabel(row.nombre, row.codigo)}</strong><p>{row.activo ? "Activa" : "Inactiva"}. Revisión {row.revision}</p></div>
      <button disabled={busy} onClick={e => { opener.current = e.currentTarget; edit(row); fail(""); report(""); }}>Editar referencia {row.codigo}</button>
    </article>)}
  </>;
}
