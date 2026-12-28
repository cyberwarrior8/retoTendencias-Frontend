import { cents, type Balance, type Classifier, type Department, type Year } from "../api/budget";
import { allocation, formatAmount, missing } from "../model/allocation";
import { name } from "../model/budget";
import { LimitEditor } from "./LimitEditor";

export function Allocation({ year, departments, department, projects, project, rows, refresh, institution }: {
  year: Year; departments: Department[]; department?: Department; projects: Classifier[];
  project?: Classifier; rows: Balance[]; refresh: () => void; institution: string;
}) {
  const plan = allocation(rows);
  const issues: string[] = [];
  const amount = (value: bigint) => year.moneda + " " + formatAmount(value);
  if (plan.distributed > plan.total)
    issues.push("Los departamentos superan el techo institucional en " + amount(plan.distributed - plan.total) + ".");
  for (const d of departments) {
    const free = plan.freeDepartment(d.departamentoId);
    const previous = plan.pending.get(d.departamentoId);
    if (previous) issues.push(name(d) + " tiene " + amount(previous) +
      " en reservas anteriores sin participación. Este importe ya se ha apartado del reparto.");
    if (free < 0n) issues.push(name(d) + " supera su límite de reparto en " + amount(-free) + ".");
  }
  for (const p of projects) {
    const total = plan.projects.get(p.id);
    const sources = plan.bySource.get(p.id);
    if (total !== undefined && total > plan.total)
      issues.push(name(p) + " supera el techo institucional en " + amount(total - plan.total) + ".");
    if (sources !== undefined && total === undefined) {
      issues.push(name(p) + " requiere un techo general. Sus fuentes suman " + amount(sources) +
        (sources > plan.total ? " y exceden el institucional en " + amount(sources - plan.total) : "") + ".");
    } else if (sources !== undefined && total !== undefined) {
      if (sources > plan.total)
        issues.push("Las fuentes de " + name(p) + " exceden el institucional en " + amount(sources - plan.total) + ".");
      if (sources > total)
        issues.push("Las fuentes de " + name(p) + " exceden el proyecto en " + amount(sources - total) + ".");
    }
    if (plan.freeProject(p.id) < 0n)
      issues.push("Las participaciones de " + name(p) + " exceden el límite de reparto en " + amount(-plan.freeProject(p.id)) + ".");
  }
  const metrics: [string, bigint][] = [
    ["Asignado a departamentos", plan.distributed],
    ["Por asignar en la institución", plan.total - plan.distributed],
  ];
  if (department) metrics.push(["Por asignar en el departamento", plan.freeDepartment(department.departamentoId)]);
  if (project && plan.projects.has(project.id)) {
    metrics.push(["Por repartir en el proyecto", plan.freeProject(project.id)],
      ["Por distribuir entre fuentes", plan.freeSource(project.id)]);
  }
  return <section className="surface budget-allocation" aria-labelledby="allocation-title">
    <h2 id="allocation-title">Distribución anual</h2>
    <details className="calculation">
      <summary>Cómo se distribuye el presupuesto</summary>
      <p>Las participaciones consumen el presupuesto del departamento y el cupo del proyecto.
        Las fuentes detallan el mismo importe.</p>
    </details>
    {issues.length > 0 && <div role="alert" className="error">
      <strong>Revisa los importes del ejercicio antes de continuar.</strong>
      <ul>{issues.map((message, i) => <li key={i}>{message}</li>)}</ul>
    </div>}
    {plan.institution ? <dl>{metrics.map(([label, value]) => <div key={label}>
      <dt>{label}</dt><dd>{amount(value)}</dd>
    </div>)}</dl> : <p>Configura primero el techo institucional y luego los departamentos.</p>}
    {!department && <LimitEditor row={plan.institution ?? missing(year)} year={year}
      level="Institución" scope={institution} refresh={refresh} />}
    {project && <section aria-labelledby="participants-title">
      <h3 id="participants-title">Participación en {name(project)}</h3>
      {!plan.projects.has(project.id) ? <p>Configura el techo general del proyecto para repartirlo.</p> :
        <ul>{departments.map(d => {
          const id = d.departamentoId;
          const share = plan.shares.get(id + "/" + project.id);
          return <li className="budget-share" key={id}>
            <div><strong>{name(d)}</strong>
              <small>{plan.departments.has(id) ? "Por asignar " + amount(plan.freeDepartment(id)) :
                "Falta el techo del departamento"}</small>
            </div>
            <span>{share && share.monto !== "0.00" ? amount(cents(share.monto)) : "Sin participación"}</span>
            {plan.departments.has(id) && <LimitEditor row={share ?? missing(year, id, project.id)}
              year={year} level="Participación" scope={name(d) + " en " + name(project)}
              label={(share ? "Ajustar" : "Asignar") + " participación de " + d.codigo} refresh={refresh} />}
          </li>;
        })}</ul>}
    </section>}
  </section>;
}
