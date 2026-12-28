import { SaveQuery, useFormDraft } from "../../../shared/ui/FormDraft";
import { Badge } from "../../../shared/ui";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { useCallback, useEffect, useMemo, useState } from "react";
import { usePortal } from "../../../shared/auth/context";
import { readSession, sameAccess } from "../../../shared/api/contract/session";
import { budget, type BudgetService, type Department, type Filters, type Options, type Year } from "../api/budget";
import { ClassificationEditor } from "../components/ClassificationEditor";
import { Classifiers } from "../components/Classifiers";
import { Allocation } from "../components/Allocation";
import { Limits } from "../components/Limits";
import { name } from "../model/budget";
import "./budget.css";

type Load<T> = (signal: AbortSignal) => Promise<T>;

// Identificar cada resultado con su consulta también cubre el primer render
// tras cambiar de filtros, antes de que React limpie el efecto anterior.
function useQuery<T>(read: Load<T>) {
  const [attempt, restart] = useState(0);
  const [result, set] = useState<{ read: Load<T>; value?: T }>();
  useEffect(() => {
    const controller = new AbortController();
    read(controller.signal).then(value => {
      if (!controller.signal.aborted) set({ read, value });
    }).catch(() => {
      if (!controller.signal.aborted) set({ read });
    });
    return () => controller.abort();
  }, [read, attempt]);
  const current = result?.read === read ? result : undefined;
  return { data: current?.value, loading: !current, retry: () => { set(undefined); restart(n => n + 1); } };
}

function Pending({ loading, retry, resource }: { loading: boolean; retry: () => void; resource: string }) {
  if (loading) return <p role="status">Consultando {resource}…</p>;
  return <div className="budget-error">
    <p className="error" role="alert">No se pudieron verificar {resource}. Revisa la conexión y vuelve a consultar.</p>
    <button onClick={retry}>Reintentar consulta</button>
  </div>;
}

export function BudgetOverview({ refreshAccess }: { refreshAccess: () => void }) {
  const { api, session } = usePortal();
  const service = useMemo(() => budget(api, session.departamentoId), [api, session.departamentoId]);
  const options = useQuery(useCallback(async (signal: AbortSignal) => {
    const latest = await api("sesion", value => readSession(value, session.sujeto), {
      signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    });
    if (!sameAccess(session, latest)) {
      if (!signal.aborted) refreshAccess();
      return;
    }
    return service.scopes(signal);
  }, [api, session, refreshAccess, service]));
  return <div className="budget">
    <div className="toolbar">
      <h2>{session.institucion}</h2>
      <button onClick={options.retry} disabled={options.loading}>Actualizar ámbitos</button>
    </div>
    {options.data ? <Scope options={options.data} service={service} />
      : <Pending {...options} resource="los ejercicios y departamentos" />}
  </div>;
}

function Scope({ options, service }: { options: Options; service: BudgetService }) {
  const { years, departments } = options;
  const copy = useFormDraft(["consulta", "ambito-presupuestario"]);
  const [yearId, changeYear] = useState(() => copy.saved?.ejercicio ??
    (years.find(item => item.vigente) ?? years[0])?.ejercicioId);
  const [departmentId, changeDepartment] = useState(() =>
    copy.saved?.departamento ?? departments[0]?.departamentoId);
  const year = years.find(item => item.ejercicioId === yearId);
  const department = departments.find(item => item.departamentoId === departmentId);
  if (!years.length) return <p role="status">Tu institución aún no tiene ejercicios configurados.</p>;
  return <>
    <div className="surface budget-filters">
      <label>Ejercicio fiscal
        <WrappedSelect value={year?.ejercicioId ?? ""} onChange={event => changeYear(event.target.value)}>
          {!year && <option value="" disabled>Elige un ejercicio disponible</option>}
          {years.map(item => <option key={item.ejercicioId} value={item.ejercicioId}>
            {item.anio} {item.moneda}{item.vigente ? " (vigente)" : ""}
          </option>)}
        </WrappedSelect>
      </label>
      {departments.length ? <label>Departamento
        <WrappedSelect value={department?.departamentoId ?? ""} onChange={event => changeDepartment(event.target.value)}>
          {!department && <option value="" disabled>Elige un departamento disponible</option>}
          {departments.map(item =>
            <option key={item.departamentoId} value={item.departamentoId}>{name(item)}</option>)}
        </WrappedSelect>
      </label> : <p role="status">No hay departamentos disponibles para consultar saldos.</p>}
    </div>
    {(!year || !department) && copy.saved && <SaveQuery name="ámbito presupuestario" draft={copy} fields={copy.saved} />}
    {year && <FiscalYear key={yearId} copy={copy} departments={departments} service={service} year={year} department={department} />}
  </>;
}

function FiscalYear({ copy, year, department, departments, service }: {
  copy: ReturnType<typeof useFormDraft>;
  year: Year; departments: Department[]; department?: Department; service: BudgetService;
}) {
  const { session } = usePortal();
  const plan = useQuery(useCallback((signal: AbortSignal) => service.allocation(year, signal), [service, year]));
  const catalog = useQuery(useCallback((signal: AbortSignal) => service.catalog(year, signal), [service, year]));
  const [notice, report] = useState("");
  const saved = copy.saved?.ejercicio === year.ejercicioId && copy.saved?.departamento === department?.departamentoId
    ? copy.saved : undefined;
  const [projectId, changeProject] = useState(saved?.proyecto ?? "");
  const [sourceId, changeSource] = useState(saved?.fuente ?? "");
  if (!catalog.data) return <Pending {...catalog} resource="los clasificadores" />;
  if (!plan.data) return <Pending {...plan} resource="el reparto presupuestario" />;
  const participating = new Set(plan.data.filter(row =>
    row.nivel === "PARTICIPACION" && row.monto !== "0.00").map(row => row.proyectoId));
  const projects = catalog.data.items.filter(item => item.tipo === "proyecto" &&
    (session.departamentoId === null || participating.has(item.id)));
  const sources = catalog.data.items.filter(item => item.tipo === "fuente");
  const project = projects.find(item => item.id === projectId);
  const source = project && sources.find(item => item.id === sourceId);
  return <>
    {department && <>
      <div className="surface budget-filters budget-secondary">
        <label>Proyecto
          <WrappedSelect value={project?.id ?? ""} onChange={event => {
            changeProject(event.target.value);
            changeSource("");
          }}>
            <option value="">Sin proyecto</option>
            {projects.map(item => <option key={item.id} value={item.id}>{name(item)}</option>)}
          </WrappedSelect>
        </label>
        <label>Fuente de financiamiento
          <WrappedSelect value={source?.id ?? ""} disabled={!project} onChange={event => changeSource(event.target.value)}>
            <option value="">{project ? "Sin fuente específica" : "Selecciona un proyecto"}</option>
            {project && sources.map(item => <option key={item.id} value={item.id}>{name(item)}</option>)}
          </WrappedSelect>
        </label>
        <SaveQuery name="ámbito presupuestario" draft={copy} fields={{
          ejercicio: year.ejercicioId, departamento: department.departamentoId,
          proyecto: project?.id ?? "", fuente: source?.id ?? "",
        }} />
      </div>
    </>}
    {session.departamentoId === null && session.permisos.includes("techos.administrar") &&
      <Allocation year={year} department={department} departments={departments} project={project}
        projects={projects} rows={plan.data} refresh={plan.retry} institution={session.institucion} />}
    {department && <Availability service={service} year={year} department={department} project={project}
      source={source} refresh={plan.retry} />}
    {notice && <p role="status">{notice}</p>}
    <ClassificationEditor service={service} catalog={catalog.data} year={year}
      done={message => { report(message); catalog.retry(); }} />
    <Classifiers catalog={catalog.data} year={year} />
  </>;
}

function Availability({ service, year, department, project, source, refresh }: Filters & { service: BudgetService; refresh: () => void }) {
  const { session } = usePortal();
  const filters = useMemo(() => ({ year, department, project, source }), [year, department, project, source]);
  const query = useQuery(useCallback((signal: AbortSignal) =>
    service.balances(filters, signal), [service, filters]));
  return <section className="surface budget-results" aria-label="Saldos por ámbito">
    <div className="toolbar">
      <div><h2>Disponibilidad {year.anio} {year.moneda}</h2>
        {year.vigente && <Badge tone="positive">Vigente</Badge>}</div>
      <button disabled={query.loading} onClick={refresh}>Actualizar saldos</button>
    </div>
    {query.data
      ? <Limits refresh={refresh} rows={query.data} filters={filters} institution={session.institucion} />
      : <Pending {...query} resource="los saldos" />}
  </section>;
}
