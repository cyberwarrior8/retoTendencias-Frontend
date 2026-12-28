import { useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { SymbolIcon } from "../../shared/ui/Symbol";
import type { sections } from "../routes/protected";
import "./navigation.css";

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
  current?: Route | "configuracion";
}) {
  const navigation = useRef<HTMLDivElement>(null);
  const [expanded, expand] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { expand(false); }, [current]);
  useLayoutEffect(() => {
    const list = navigation.current;
    if (!list) return;
    const active = list.querySelector("a[aria-current]");
    const reveal = () => {
      if (expanded && toggle.current?.offsetWidth) return;
      const link = list.querySelector("a:focus-visible") ?? active;
      if (!link) return;
      const bounds = list.getBoundingClientRect();
      const rect = link.getBoundingClientRect();
      if (rect.left < bounds.left - 1 || rect.right > bounds.right + 1)
        list.scrollLeft += rect.left - bounds.left - 8;
      if (rect.top < bounds.top || rect.bottom > bounds.bottom)
        list.scrollTop += rect.top - bounds.top - 8;
    };
    const observer = new ResizeObserver(reveal);
    observer.observe(list);
    if (active) observer.observe(active);
    reveal();
    return () => observer.disconnect();
  }, [current, expanded]);

  return <nav className="modules" aria-label="Principal" onKeyDown={event => {
    if (event.key === "Escape" && expanded) {
      expand(false);
      toggle.current?.focus();
    }
  }}>
    <button ref={toggle} type="button" className="module-toggle" aria-controls="module-links"
      aria-expanded={expanded} aria-label={expanded ? "Contraer módulos" : "Mostrar todos los módulos"}
      onClick={() => expand(!expanded)}>
      <SymbolIcon name={expanded ? "close" : "menu"} />
    </button>
    <div className="module-links" id="module-links" ref={navigation}>
      {groups.map((group, n) => {
        const links = menu.filter(item => items[item.id][0] === n);
        if (!links.length) return null;
        return <div key={group}>
          <small>{group}</small>
          {links.map(({ id, label }) =>
            <a key={id} href={"#" + id}
              onClick={() => { if (id === current) expand(false); }} aria-current={id === current ? "page" : undefined}>
              <SymbolIcon name={items[id][1]} />{label}
            </a>)}
        </div>;
      })}
    </div>
  </nav>;
}
