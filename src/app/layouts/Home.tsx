import { departmentName } from "../../shared/references";
import { References } from "../../shared/ui/References";
import { DeliverySummary } from "../../features/notifications";
import type { Period } from "../../features/periods";
import { usePortal } from "../../shared/auth/context";
import { SymbolIcon } from "../../shared/ui/Symbol";
import type { sections } from "../routes/protected";
import "./home.css";

type Section = (typeof sections)[number];
const shortcuts: ReadonlySet<Section["id"]> = new Set([
  "requerimientos", "bandeja", "compras", "instituciones", "panel", "auditoria", "versiones", "periodos",
]);

export function Home({ menu, refresh, period }: {
  menu: readonly Section[]; refresh: () => void; period?: Period;
}) {
  const { session } = usePortal();
  const platform = session.tenantId === "0";
  const preferred = session.rol === "auditor" ? "auditoria"
    : session.rol === "compras" ? "compras"
    : session.rol === "director" || session.rol === "presupuesto" ? "bandeja" : undefined;
  const next = menu.find(item => item.id === preferred) ?? menu.find(item => shortcuts.has(item.id));
  const scope = platform ? "Registro de instituciones"
    : session.departamentoId ? departmentName({ ...session, departamentoId: session.departamentoId }) : "Toda la institución";

  return <section className="surface home" data-entry={platform ? "platform" : "institution"}>
    <div className="home-summary">
      <h2>{session.institucion}</h2>
      <dl>
        <div><dt>Perfil</dt><dd>{session.rol}</dd></div>
        <div><dt>Alcance</dt><dd>{scope}</dd></div>
        {period && <div><dt>Ejercicio seleccionado</dt><dd>{period.anio} {period.moneda}</dd></div>}
      </dl>
      {session.departamentoId && <References values={{ Departamento: session.departamentoId }} />}
      <div className="home-actions">
        {next && <button className="primary" onClick={() => { location.hash = next.id; }}>
          Abrir {next.label}<SymbolIcon name="arrow" />
        </button>}
        <button className="link" onClick={refresh}><SymbolIcon name="refresh" />Actualizar acceso</button>
      </div>
    </div>
    {!platform && session.rol === "administrador" && session.departamentoId === null &&
      session.permisos.includes("organizacion.administrar") &&
      <DeliverySummary key={JSON.stringify([session.tenantId, session.sujeto])} />}
  </section>;
}
