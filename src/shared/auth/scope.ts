export type Scope = {
  institution: string;
  year: string;
  role: "Planificador" | "Aprobador de área";
};
export type Item = {
  id: string;
  name: string;
  department: string;
  state: string;
  amount: string;
  quarters: [string, string, string, string];
  action?: "Editar" | "Revisar";
  reason?: string;
};
