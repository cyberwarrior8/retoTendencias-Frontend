import { Badge } from "../../../shared/ui";
import { WrappedSelect } from "../../../shared/ui/WrappedSelect";
import { useCallback, useEffect, useMemo, useState } from "react";
import { usePortal } from "../../../shared/auth/context";
import { readSession } from "../../../shared/api/contract/session";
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
    if (latest.tenantId !== session.tenantId || latest.departamentoId !== session.departamentoId ||
        latest.institucion !== session.institucion || latest.rol !== session.rol ||
        latest.permisos.length !== session.permisos.length ||
        latest.permisos.some(permission => !session.permisos.includes(permission))) {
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
  const [yearId, changeYear] = useState(() => (years.find(item => item.vigente) ?? years[0])?.ejercicioId);
  const [departmentId, changeDepartment] = useState(departments[0]?.departamentoId);
  const year = years.find(item => item.ejercicioId === yearId);
  const department = departments.find(item => item.departamentoId === departmentId);
  if (!year) return <p role="status">Tu institución aún no tiene ejercicios configurados.</p>;
  return <>
    <div className="surface budget-filters">
      <label>Ejercicio fiscal
        <WrappedSelect value={yearId} onChange={event => changeYear(event.target.value)}>
          {years.map(item => <option key={item.ejercicioId} value={item.ejercicioId}>
            {item.anio} {item.moneda}{item.vigente ? " (vigente)" : ""}
          </option>)}
        </WrappedSelect>
      </label>
      {department ? <label>Departamento
        <WrappedSelect value={departmentId} onChange={event => changeDepartment(event.target.value)}>
          {departments.map(item =>
            <option key={item.departamentoId} value={item.departamentoId}>{name(item)}</option>)}
        </WrappedSelect>
      </label> : <p role="status">No hay departamentos disponibles para consultar saldos.</p>}
    </div>
    <FiscalYear key={yearId} departments={departments} service={service} year={year} department={department} />
  </>;
}

function FiscalYear({ year, department, departments, service }: {
  year: Year; departments: Department[]; department?: Department; service: BudgetService;
}) {
  const { session } = usePortal();
  const plan = useQuery(useCallback((signal: AbortSignal) => service.allocation(year, signal), [service, year]));
  const catalog = useQuery(useCallback((signal: AbortSignal) => service.catalog(year, signal), [service, year]));
  const [notice, report] = useState("");
  const [projectId, changeProject] = useState("");
  const [sourceId, changeSource] = useState("");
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
        {year.vigente && <Badge>Vigente</Badge>}</div>
      <button disabled={query.loading} onClick={refresh}>Actualizar saldos</button>
    </div>
    {query.data
      ? <Limits refresh={refresh} rows={query.data} filters={filters} institution={session.institucion} />
      : <Pending {...query} resource="los saldos" />}
  </section>;
}
