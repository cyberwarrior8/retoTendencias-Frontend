import { cents, type Balance, type Year } from "../api/budget";
import { money } from "./budget";

export function formatAmount(value: bigint) {
  const digits = (value < 0n ? -value : value).toString().padStart(3, "0");
  return (value < 0n ? "−" : "") + money(digits.slice(0, -2) + "." + digits.slice(-2));
}

export function missing(year: Year, department?: string, project?: string): Balance {
  return {
    ejercicioId: year.ejercicioId, moneda: year.moneda,
    nivel: project ? "PARTICIPACION" : "INSTITUCIONAL",
    departamentoId: department ?? null, proyectoId: project ?? null, fuenteId: null,
    monto: null, disponible: null, revision: null, techoId: null, condicion: "TECHO_NO_CONFIGURADO",
  };
}

export function allocation(rows: Balance[]) {
  const institution = rows.find(t => t.nivel === "INSTITUCIONAL");
  const departments = new Map<string, bigint>();
  const projects = new Map<string, bigint>();
  const fromDepartment = new Map<string, bigint>();
  const toProject = new Map<string, bigint>();
  const bySource = new Map<string, bigint>();
  const shares = new Map<string, Balance>();
  const total = institution ? cents(institution.monto) : 0n;
  let distributed = 0n;
  for (const row of rows) {
    const amount = cents(row.monto);
    const d = row.departamentoId, p = row.proyectoId;
    if (d && p) {
      shares.set(d + "/" + p, row);
      fromDepartment.set(d, (fromDepartment.get(d) ?? 0n) + amount);
      toProject.set(p, (toProject.get(p) ?? 0n) + amount);
    } else if (d) {
      departments.set(d, amount);
      distributed += amount;
    } else if (p) {
      if (row.fuenteId) bySource.set(p, (bySource.get(p) ?? 0n) + amount);
      else projects.set(p, amount);
    }
  }
  return {
    institution, total, distributed, departments, projects, shares, fromDepartment, toProject, bySource,
    freeDepartment: (d: string) => (departments.get(d) ?? 0n) - (fromDepartment.get(d) ?? 0n),
    freeProject: (p: string) => (projects.get(p) ?? 0n) - (toProject.get(p) ?? 0n),
    freeSource: (p: string) => (projects.get(p) ?? 0n) - (bySource.get(p) ?? 0n),
  };
}
