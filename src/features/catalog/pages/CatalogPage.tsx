import { catalogLabel, categoryLabel } from "../../../shared/catalogLabels";
import { CategoryHelp } from "../../../shared/ui/PurchaseCategory";
import { SaveQuery, useFormDraft } from "../../../shared/ui/FormDraft";
import { SymbolIcon } from "../../../shared/ui/Symbol";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePortal } from "../../../shared/auth/context";
import { ApiError } from "../../../shared/api/client";
import { catalogTerm, termError, catalogService, rejection, type Query, type References, type Request, type Result } from "../api/catalog";
import { ReferencesEditor, referenceLinks, type Kind } from "../components/References";
import { Editor, type Mode } from "../components/Editor";
import "./catalog.css";

type CatalogData = Awaited<ReturnType<ReturnType<typeof catalogService>["load"]>>;
const initial: Query = { texto: "", fecha: "", vista: "vigentes", estado: "", pagina: 1 };
const guidance: Record<string, string> = {
  CODIGO_INSUMO_DUPLICADO: "Usa un código diferente para cada insumo.",
  CAMPO_INVALIDO: "Revisa el formato y la longitud del valor.",
  REFERENCIA_INVALIDA: "Selecciona un código vigente de tu institución.",
  LIMITE_BYTES: "El archivo supera 5 000 000 bytes.",
  LIMITE_FILAS: "El archivo supera 5 000 filas.",
  ARCHIVO_INVALIDO: "Revisa el formato, las columnas y la versión de la plantilla.",
};
const name = (list: References["unidades"], code: string, stored?: string | null) => {
  const entry = list.find(item => item.codigo === code);
  return entry ? catalogLabel(entry.nombre, code)
    : <>{typeof stored === "string" && stored.trim() ? stored : "Nombre no disponible"} <span>{code} Sin vigencia</span></>;
};

export function CatalogPage() {
  const { api, session } = usePortal();
  const editable = session.departamentoId === null && session.permisos.includes("catalogo.administrar");
  const [lifetime] = useState(() => new AbortController());
  const service = useMemo(() => catalogService(api, lifetime.signal), [api, lifetime]);
  const filters = useFormDraft(["consulta", "catalogo"]);
  const [query, search] = useState<Query>(() => {
    const saved = filters.saved;
    if (!saved || !["vigentes", "historial"].includes(saved.vista) ||
      !["", "ACTIVO", "INACTIVO"].includes(saved.estado) ||
      saved.fecha && !/^\d{4}-\d{2}-\d{2}$/.test(saved.fecha)) return initial;
    return { pagina: 1, texto: catalogTerm(saved.texto ?? "") ?? saved.texto, fecha: saved.fecha ?? "", estado: saved.estado,
      vista: saved.vista === "historial" ? "historial" : "vigentes" };
  });
  const [criteria, fill] = useState(query);
  const [data, populate] = useState<CatalogData>();
  const [manage, administer] = useState<Kind>();
  const [mode, edit] = useState<Mode>();
  const item = typeof mode === "object" ? mode : undefined;
  const copy = useFormDraft(["insumo", item?.codigo], item?.revision);
  const [failure, fail] = useState(false);
  const [busy, saving] = useState(false);
  const [pending, track] = useState<Request>();
  const [missing, markMissing] = useState(false);
  const [issue, warn] = useState<ReturnType<typeof rejection>>();
  const [result, show] = useState<Result>();
  const region = useRef<HTMLElement>(null);

  useEffect(() => () => lifetime.abort(), [lifetime]);
  useEffect(() => {
    if (catalogTerm(query.texto) === null) return;
    let active = true;
    service.load(query).then(snapshot => { if (active) populate(snapshot); })
      .catch(() => { if (active) fail(true); });
    return () => { active = false; };
  }, [query, service]);

  function open(next?: Mode) {
    warn(undefined);
    show(undefined);
    edit(next);
    region.current?.focus();
  }
  function refresh(next: Query) {
    open();
    fail(false);
    populate(undefined);
    search({ ...next });
    fill(next);
  }
  async function submit(request: Request, lookup = false) {
    saving(true);
    warn(undefined);
    markMissing(false);
    try {
      const confirmed = await (lookup ? service.lookup(request.reference) : service.send(request));
      if (mode !== "import") copy.forget();
      track(undefined);
      refresh({ ...initial, vista: "historial", texto: confirmed.filas.length === 1 ? confirmed.filas[0].codigo : "" });
      show(confirmed);
    } catch (error) {
      const validation = !lookup && rejection(error);
      if (validation) {
        track(undefined);
        warn(validation);
      } else {
        track(request);
        markMissing(lookup && error instanceof ApiError && error.status === 404);
      }
    } finally {
      saving(false);
      region.current?.focus();
    }
  }
  const term = catalogTerm(criteria.texto);
  const retry = failure && term === query.texto && criteria.fecha === query.fecha &&
    criteria.vista === query.vista && criteria.estado === query.estado;
  const filterForm = <form className="catalog-filters" onSubmit={event => {
      event.preventDefault();
      if (retry) {
        fail(false);
        search({ ...query });
      } else refresh({ ...criteria, texto: term ?? criteria.texto, pagina: 1 });
    }}>
      <label>Buscar por código o nombre<input name="texto" type="search" placeholder="Ej. INS-0002" value={criteria.texto} maxLength={200}
        aria-invalid={term === null} aria-describedby={term === null ? "catalog-term-error" : undefined}
        onChange={event => fill({ ...criteria, texto: event.target.value })} /></label>
      {term === null && <small role="alert" className="error" id="catalog-term-error">{termError}</small>}
      <label>Vista<select name="vista" value={criteria.vista}
        onChange={event => fill({ ...criteria, vista: event.target.value === "historial" ? "historial" : "vigentes" })}>
        <option value="vigentes">Vigentes</option><option value="historial">Historial</option>
      </select></label>
      <label>Fecha de consulta<input name="fecha" type="date" max="9999-12-31" value={criteria.fecha}
        onChange={event => fill({ ...criteria, fecha: event.target.value })} /></label>
      <label>Filtrar por estado<select name="estado" value={criteria.estado}
        onChange={event => fill({ ...criteria, estado: event.target.value })}>
        <option value="">Todos</option><option value="ACTIVO">Activo</option><option value="INACTIVO">Inactivo</option>
      </select></label>
      <div className="actions">
        <button><SymbolIcon name="search" />{retry ? "Reintentar consulta" : "Buscar"}</button>
        <SaveQuery name="filtros del catálogo" draft={filters}
          fields={{ texto: term ?? criteria.texto, fecha: criteria.fecha, vista: criteria.vista, estado: criteria.estado }} />
        <button type="button" className="link" onClick={() => refresh(initial)}>Limpiar filtros</button>
      </div>
    </form>;
  const page = data?.page;
  const refs = data?.refs;
  return <section ref={region} tabIndex={-1} className="surface catalog" aria-label={manage ? "Referencias del catálogo" : "Insumos"}>
    {result && <div className="catalog-receipt">
      <strong role="status">Operación confirmada. {result.filas.length} {result.filas.length === 1 ? "fila aplicada" : "filas aplicadas"}</strong>
      <details>
        <summary>Ver comprobante</summary>
        <p>Lote {result.importacionId}</p>
        <ul>{result.filas.map(row => <li key={row.fila}>Fila {row.fila} con código {row.codigo}. Revisión {row.revision}</li>)}</ul>
      </details>
    </div>}
    {editable && manage ? <ReferencesEditor initialKind={manage} close={() => { administer(undefined); refresh(query); }} /> : catalogTerm(query.texto) === null ? filterForm : failure ? <>
      <p role="alert">No se pudo consultar el catálogo. Revisa la conexión o los filtros.</p>
      {filterForm}
    </> : !page || !refs ? <p role="status">Consultando catálogo…</p> : mode ? <>
      {issue && <div role="alert">
        <p className="error">{issue.message}</p>
        {issue.errors.length > 0 && <ul className="catalog-errors" tabIndex={0} aria-label="Errores por fila">
          {issue.errors.map((error, i) => <li key={i}>{Number(error.fila) > 0 ? "Fila " + error.fila : "Archivo"}
            {" "}{error.campo} <strong>{error.valor}</strong> {guidance[error.codigo] ?? "Revisa este valor."} <small>{error.codigo}</small></li>)}
        </ul>}
        <button onClick={() => refresh(query)}>Actualizar lista y descartar cambios</button>
      </div>}
      {busy ? <p role="status">Esperando confirmación…</p> : pending && <>
        <p role="alert">{missing ? "La operación aún no aparece en el registro." : "No se pudo confirmar la operación."}
          {" "}Referencia {pending.reference}</p>
        <div className="actions">
          <button onClick={() => submit(pending, true)}>Consultar confirmación</button>
          {missing && <button onClick={() => submit(pending)}>Reintentar el mismo envío</button>}
        </div>
      </>}
      <Editor copy={copy} mode={mode} locked={busy || !!pending} loadReferences={service.references} date={page.fecha} cancel={() => refresh(query)} send={submit} />
    </> : <>
      <div className="toolbar">
        <h2>Insumos</h2>
        {editable ? <div className="actions">
          <button onClick={() => open("import")}>Importar archivo</button>
          <button className="primary" onClick={() => open("new")}><SymbolIcon name="plus" />Nuevo insumo</button>
        </div> : <span>Solo consulta</span>}
      </div>
      {editable && <section className="catalog-directory" aria-labelledby="catalog-maintenance">
        <h3 id="catalog-maintenance">Referencias del catálogo</h3>
        <div>{referenceLinks.map(([kind, name]) =>
          <button key={kind} onClick={() => { open(); administer(kind); }}>
            {name}<SymbolIcon name="arrow" />
          </button>)}</div>
      </section>}
      {filterForm}
      {term !== null && <>
        <p role="status">{page.total} {page.total === "1" ? "resultado" : "resultados"}. Vigencia al {page.fecha}
          {query.vista === "historial" && ". Incluye revisiones históricas y futuras."}</p>
        {!page.items.length && <p>No hay insumos con estos filtros.</p>}
        {!!page.items.length && <CategoryHelp />}
        {page.items.map(row => <article key={row.codigo + "/" + row.revision}>
          <div className="toolbar">
            <div>
              <small>{row.codigo}</small><small>Revisión {row.revision} {row.estado}</small>
              <h3>{row.nombre}</h3>
            </div>
            <strong>{row.precioReferencia} {page.moneda}</strong>
          </div>
          {row.descripcionTecnica && <p>{row.descripcionTecnica}</p>}
          <dl>
            <div><dt>{categoryLabel}</dt><dd>{name(refs.unspsc, row.codigoUnspsc, row.nombreUnspsc)}</dd></div>
            <div><dt>Auxiliar</dt><dd>{name(refs.auxiliares, row.codigoAuxiliar, row.nombreAuxiliar)}</dd></div>
            <div><dt>Unidad</dt><dd>{name(refs.unidades, row.codigoUnidad, row.nombreUnidad)}</dd></div>
          </dl>
          <div className="toolbar">
            <span>{row.vigente ? "Vigente" : "No vigente"}. Fecha de efecto {row.vigenteDesde}</span>
            {editable && (row.revision === row.revisionActual
              ? <button onClick={() => open(row)}>Editar {row.codigo}</button>
              : <small>Para editar, abre la revisión {row.revisionActual} en el historial.</small>)}
          </div>
        </article>)}
        {BigInt(page.total) > 20n && <div className="pager">
          <button disabled={query.pagina <= 1} onClick={() => refresh({ ...query, pagina: query.pagina - 1 })}>Anterior</button>
          Página {query.pagina}
          <button disabled={BigInt(query.pagina * 20) >= BigInt(page.total)}
            onClick={() => refresh({ ...query, pagina: query.pagina + 1 })}>Siguiente</button>
        </div>}
      </>}
    </>}
  </section>;
}
