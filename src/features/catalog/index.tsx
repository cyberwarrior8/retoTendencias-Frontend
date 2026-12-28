export function Catalog() {
  return (
    <section className="surface">
      <h2>Insumos vigentes</h2>
      {["Paquete de papel", "Unidad de tóner", "Unidad de carpeta"].map((item) => (
        <p key={item} className="metric">
          {item}
        </p>
      ))}
    </section>
  );
}
export { CatalogPage } from "./pages/CatalogPage";
export { catalogTerm, termError, readPage, type Item as CatalogItem } from "./api/catalog";
