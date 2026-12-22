import { useEffect, useRef, type ComponentProps } from "react";
import { SymbolIcon } from "../../shared/ui/Symbol";
import type { sections } from "../routes/protected";

type Route = (typeof sections)[number]["id"];
type Icon = ComponentProps<typeof SymbolIcon>["name"];
const groups = ["Cuenta", "Planificación", "Compras", "Seguimiento", "Administración"];
const items: Record<Route, [number, Icon]> = {
  inicio: [0, "user"], avisos: [0, "bell"],
  requerimientos: [1, "list"], correcciones: [1, "edit"], bandeja: [1, "check"],
  catalogo: [1, "books"], techos: [1, "budget"], periodos: [1, "calendar"],
  consolidacion: [1, "layers"], versiones: [1, "folder"],
  compras: [2, "cart"], panel: [3, "bars"], reportes: [3, "list"], auditoria: [3, "clock"],
  instituciones: [4, "bank"], usuarios: [4, "user"], organizacion: [4, "layers"],
};

export function Navigation({ menu, current }: {
  menu: readonly { id: Route; label: string }[];
  current?: Route;
}) {
  const active = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const link = active.current;
    const nav = link?.closest("nav");
    if (!link || !nav) return;
    const bounds = nav.getBoundingClientRect();
    const rect = link.getBoundingClientRect();
    if (rect.left < bounds.left || rect.right > bounds.right)
      nav.scrollLeft += rect.left - bounds.left - 12;
    if (rect.top < bounds.top || rect.bottom > bounds.bottom)
      nav.scrollTop += rect.top - bounds.top - 12;
  }, [current]);
  return <nav className="modules" aria-label="Principal">
    {groups.map((group, n) => {
      const links = menu.filter(item => items[item.id][0] === n);
      if (!links.length) return null;
      return <div key={group}>
        <small>{group}</small>
        {links.map(({ id, label }) =>
          <a key={id} href={"#" + id} ref={id === current ? active : null}
            aria-current={id === current ? "page" : undefined}>
            <SymbolIcon name={items[id][1]} />{label}
          </a>)}
      </div>;
    })}
  </nav>;
}
