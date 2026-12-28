import { departmentName } from "../../shared/references";
import { References } from "../../shared/ui/References";
import { DeliverySummary } from "../../features/notifications";
import type { Period } from "../../features/periods";
import { usePortal } from "../../shared/auth/context";
import { SymbolIcon } from "../../shared/ui/Symbol";
import type { sections } from "../routes/protected";
import "./home.css";

type Section = (typeof sections)[number];
const tasks: Partial<Record<Section["id"], string>> = {
  requerimientos: "Consulta los borradores y revisa los importes por trimestre.",
  bandeja: "Revisa los requerimientos que esperan una decisión.",
  compras: "Consulta las líneas publicadas y sus expedientes de compra.",
  instituciones: "Consulta la configuración de tu institución.",
  panel: "Compara el plan publicado con los pagos registrados.",
  auditoria: "Consulta los movimientos y los cambios por fecha y actor.",
  versiones: "Consulta las versiones del plan y su historial.",
  periodos: "Comprueba las fechas de captura del ejercicio fiscal.",
};

export function Home({ menu, refresh, period }: {
  menu: readonly Section[]; refresh: () => void; period?: Period;
}) {
  const { session } = usePortal();
  const platform = session.tenantId === "0";
  const preferred = session.rol === "auditor" ? "auditoria"
    : session.rol === "compras" ? "compras"
    : session.rol === "director" || session.rol === "presupuesto" ? "bandeja" : undefined;
  const next = menu.find(item => item.id === preferred) ?? menu.find(item => tasks[item.id]);
  const scope = platform ? "Registro de instituciones"
    : session.departamentoId ? departmentName({ ...session, departamentoId: session.departamentoId }) : "Toda la institución";

  return <section className="surface home" data-entry={platform ? "platform" : "institution"}>
    <div className="home-summary">
      <div className="home-heading">
        <small>Ámbito de trabajo</small>
        <h2>{session.institucion}</h2>
      </div>
      <dl>
        <div><dt>Perfil</dt><dd>{session.rol}</dd></div>
        <div><dt>Alcance</dt><dd>{scope}</dd></div>
        {period && <div><dt>Ejercicio seleccionado</dt><dd>{period.anio} {period.moneda}</dd></div>}
      </dl>
      {session.departamentoId && <References values={{ Departamento: session.departamentoId }} />}
      <button className="link" onClick={refresh}><SymbolIcon name="refresh" />Actualizar acceso</button>
    </div>
    {!platform && session.rol === "administrador" && session.departamentoId === null &&
      session.permisos.includes("organizacion.administrar") &&
      <DeliverySummary key={JSON.stringify([session.tenantId, session.sujeto])} />}
    {next && <div className="home-task">
      <div>
        <h3>{next.label}</h3>
        <small>{platform ? "Consulta las instituciones registradas y su estado." : tasks[next.id]}</small>
      </div>
      <button className="primary" onClick={() => { location.hash = next.id; }}>
        Abrir {next.label}<SymbolIcon name="arrow" />
      </button>
    </div>}
  </section>;
}
