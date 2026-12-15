import { Summary } from "../../shared/ui";
export function Budget() {
  return (
    <section className="surface">
      <h2>Disponible en DOP</h2>
      <Summary label="Institución" value="120,000.00" />
      <Summary label="Departamento" value="0.00" />
      <Summary label="Proyecto" value={null} />
    </section>
  );
}
