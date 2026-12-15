import type { Scope, Item } from "../../src/shared/auth/scope";
// Adaptador local FE-01-01 v1. Solo datos de presentación, sin DTO de red.
export function sample(scope: Scope, corrections: boolean): Item[] {
  const review = scope.role === "Aprobador de área";
  const prefix =
    (scope.institution === "Instituto Norte" ? "N" : "S") +
    "-" +
    scope.year +
    "-";
  const department =
    scope.institution === "Instituto Norte"
      ? "Operaciones"
      : "Servicios generales";
  const rows: Item[] = [
    {
      id: prefix + "014",
      name: "Material de oficina",
      department,
      state: "Borrador",
      amount: "12,500.00",
      quarters: ["3,000.00", "2,500.00", "4,000.00", "3,000.00"],
    },
    {
      id: prefix + "015",
      name: "Mantenimiento de equipos",
      department,
      state: "Observado",
      amount: "48,000.00",
      quarters: ["12,000.00", "12,000.00", "12,000.00", "12,000.00"],
      reason: "Especifica los equipos incluidos en el mantenimiento.",
    },
    {
      id: prefix + "016",
      name: "Suministros de limpieza",
      department,
      state: "En Revisión",
      amount: "8,400.00",
      quarters: ["2,100.00", "2,100.00", "2,100.00", "2,100.00"],
    },
    {
      id: prefix + "017",
      name: "Servicios de impresión",
      department,
      state: "Aprobado Área",
      amount: "6,000.00",
      quarters: ["0.00", "3,000.00", "0.00", "3,000.00"],
    },
  ];
  return rows
    .filter((r) =>
      review
        ? r.state === "En Revisión"
        : !corrections || r.state === "Observado",
    )
    .map((r) => ({
      ...r,
      action: review
        ? "Revisar"
        : ["Borrador", "Observado"].includes(r.state)
          ? "Editar"
          : undefined,
    }));
}
