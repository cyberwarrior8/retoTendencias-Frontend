export function Catalog() {
  return (
    <section className="surface">
      <h2>Insumos vigentes</h2>
      {["Papel · Paquete", "Tóner · Unidad", "Carpeta · Unidad"].map((item) => (
        <p key={item} className="metric">
          {item}
        </p>
      ))}
    </section>
  );
}
export { CatalogPage } from "./pages/CatalogPage";
export { readPage, type Item as CatalogItem } from "./api/catalog";
