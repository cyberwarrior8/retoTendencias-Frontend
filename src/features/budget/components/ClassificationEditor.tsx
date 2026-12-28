import { DraftDefaults, SaveForLater, textFields, useFormDraft, useLastForm } from "../../../shared/ui/FormDraft";
import { useState } from "react";
import { ApiError } from "../../../shared/api/client";
import { usePortal } from "../../../shared/auth/context";
import { Dialog } from "../../../shared/ui";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { dimensions, type BudgetService, type Catalog, type Classifier, type Year } from "../api/budget";
import { hierarchy, labels, name } from "../model/budget";

type Kind = Classifier["tipo"];
type Action = Kind | "combinacion";
type Props = { service: BudgetService; catalog: Catalog; year: Year; done: (message: string) => void };
const parts = ["partida", "actividad", "proyecto", "fondo", "fuente", "financiador"] as const;

export function ClassificationEditor({ service, catalog, year, done }: Props) {
  const { session } = usePortal();
  const [kind, choose] = useState<Action>("partida");
  const [target, select] = useState("");
  const [open, show] = useState(false);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const recent = useLastForm(["clasificador", year.ejercicioId]);
  const copy = useFormDraft(["clasificador", year.ejercicioId, kind, target]);
  if (session.departamentoId !== null || !session.permisos.includes("techos.administrar")) return null;
  const items = (type: Kind) => catalog.items.filter(c => c.tipo === type);
  const combo = kind === "combinacion";
  const parent = kind === "actividad" ? "subprograma" : kind === "subprograma" ? "programa" : null;
  const current = combo ? undefined : items(kind).find(c => c.id === target);
  const link = catalog.links.find(c => c.clasificacionId === target);
  const title = combo ? "Clasificación presupuestaria" : labels[kind];

  async function save(form: HTMLFormElement) {
    if (busy) return;
    const expired = Array.from(form.querySelectorAll("select")).find(input => input.selectedOptions[0]?.disabled);
    if (expired) {
      expired.focus();
      return fail("Una opción ya no está vigente. Revisa la selección antes de guardar.");
    }
    const fields = new FormData(form);
    const value = (field: string) => String(fields.get(field) ?? "").trim();
    const body = combo ? {
      codigoAuxiliar: value("auxiliar"), partidaId: value("partida"), actividadId: value("actividad"),
      proyectoId: value("proyecto") || null, fondoId: value("fondo"), fuenteId: value("fuente"),
      financiadorId: value("financiador"),
    } : { codigo: value("codigo"), nombre: value("nombre"), padreId: value("padre") || null };
    wait(true);
    fail("");
    try {
      await service.save(year, combo ? "clasificaciones" : "clasificadores/" + kind, target, body);
      copy.forget();
      show(false);
      done(title + ". Cambio guardado para " + year.anio);
    } catch (e) {
      fail(e instanceof ApiError && e.status === 409 ? "Código duplicado, versión sustituida o vínculo activo. Revisa el ejercicio."
        : e instanceof ApiError && e.status === 422 ? "Revisa los datos y las referencias del ejercicio."
        : "No se confirmó el cambio. Actualiza los ámbitos antes de reintentar.");
    } finally { wait(false); }
  }

  function openEditor() {
    const dimension = recent?.dimension === "combinacion" ? "combinacion" :
      dimensions.find(d => d === recent?.dimension) ?? kind;
    const valid = dimension === "combinacion" ? catalog.links.some(c => c.clasificacionId === recent?.registro)
      : items(dimension).some(row => row.id === recent?.registro);
    choose(dimension);
    select(valid && recent ? recent.registro : "");
    fail("");
    show(true);
  }

  function field(type: Kind, fieldName: string, id?: string | null) {
    const choices = items(type);
    return <label key={type}>{labels[type]}
      <WrappedSelect required={type !== "proyecto"} name={fieldName} defaultValue={id ?? ""}>
        <option value="">{type === "proyecto" ? "Sin proyecto" : "Selecciona una opción"}</option>
        {id && !choices.some(row => row.id === id) &&
          <option value={id} disabled>Sin vigencia. Vuelve a elegir</option>}
        {choices.map(row => <option key={row.id} value={row.id}>{hierarchy(catalog.items, row)}</option>)}
      </WrappedSelect>
    </label>;
  }
  return <div className="surface">
    <div className="toolbar"><h3>Administrar clasificadores</h3>
      <button onClick={openEditor}>Gestionar clasificadores</button>
    </div>
    {open && <Dialog title={"Clasificadores " + year.anio} close={() => { if (!busy) show(false); }}>
      <form onSubmit={event => { event.preventDefault(); void save(event.currentTarget); }}>
        <fieldset disabled={busy} className="budget-editor">
          <label>Dimensión<WrappedSelect value={kind} onChange={e => {
            choose(e.target.value as Action); select(""); fail("");
          }}>
            {dimensions.map(type => <option key={type} value={type}>{labels[type]}</option>)}
            <option value="combinacion">Clasificación presupuestaria</option>
          </WrappedSelect></label>
          <label>Registro<WrappedSelect value={target} onChange={e => { select(e.target.value); fail(""); }}>
            <option value="">Crear registro</option>
            {combo ? catalog.links.map(c => <option key={c.clasificacionId} value={c.clasificacionId}>
              Auxiliar {c.codigoAuxiliar} con {parts.map(type => {
                const item = items(type).find(i => i.id === c[`${type}Id`]);
                return item ? hierarchy(catalog.items, item, true) : "—";
              }).join(", ")}
            </option>) : items(kind).map(row => <option key={row.id} value={row.id}>{hierarchy(catalog.items, row)}</option>)}
          </WrappedSelect></label>
          <div key={kind + "/" + target} className="budget-filters">
            <DraftDefaults draft={copy}>{initial => {
              const auxiliary = initial.auxiliar ?? link?.codigoAuxiliar ?? "";
              return combo ? <>
                <label>Auxiliar del catálogo<WrappedSelect name="auxiliar" defaultValue={auxiliary} required>
                  <option value="">Selecciona un auxiliar</option>
                  {auxiliary && !catalog.auxiliaries.some(row => row.codigo === auxiliary) &&
                    <option value={auxiliary} disabled>Sin vigencia. Vuelve a elegir</option>}
                  {catalog.auxiliaries.map(a => <option key={a.codigo} value={a.codigo}>{name(a)}</option>)}
                </WrappedSelect></label>
                {parts.map(type => field(type, type, initial[type] ?? link?.[`${type}Id`]))}
              </> : <>
                <label>Código<input name="codigo" placeholder="Ej. A01" required maxLength={100} pattern="\S+" defaultValue={initial.codigo ?? current?.codigo} /></label>
                <label>Nombre<input name="nombre" required maxLength={200} defaultValue={initial.nombre ?? current?.nombre} /></label>
                {parent && field(parent, "padre", initial.padre ?? current?.padreId)}
              </>;
            }}</DraftDefaults>
          </div>
          {error && <p role="alert">{error}</p>}
          <div className="actions">
            <button type="button" onClick={() => show(false)}>Cancelar</button>
            <SaveForLater draft={copy} leave={() => show(false)} fields={form => ({
              dimension: kind, registro: target,
              ...textFields(form, ...(combo ? ["auxiliar", ...parts] : ["codigo", "nombre", "padre"])),
            })} />
            <button className="primary">{target ? "Guardar nueva versión" : "Crear registro"}</button>
          </div>
        </fieldset>
      </form>
    </Dialog>}
  </div>;
}
