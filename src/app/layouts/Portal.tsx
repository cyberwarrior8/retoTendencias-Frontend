import { Brand, SymbolIcon } from "../../shared/ui/Symbol";
import { Navigation } from "./Navigation";
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { PortalContext, type PortalAccess } from "../../shared/auth/context";
import { Institutions, Organization, Users } from "../../features/administration";
import { CaptureWindow, Periods, type Period } from "../../features/periods";
import { CatalogPage } from "../../features/catalog";
import { BudgetOverview } from "../../features/budget";
import { AuditPage } from "../../features/audit";
import { CorrectionsPage, Drafts } from "../../features/requisitions";
import { ApprovalQueue } from "../../features/approvals";
import { Notifications } from "../../features/notifications";
import { navigation } from "../routes/protected";

function PlanUnavailable() {
  return <p role="alert">No se pudo cargar el módulo de planes. Revisa la conexión y vuelve a cargar el portal.</p>;
}
const plans = (): Promise<typeof import("../../features/plans")> => import("../../features/plans").catch(() => ({
  Consolidation: PlanUnavailable, Versions: PlanUnavailable,
}));
const Consolidation = lazy(async () => ({ default: (await plans()).Consolidation }));
const Versions = lazy(async () => ({ default: (await plans()).Versions }));
const Panel = lazy(() => import("../../features/reports")
  .then(module => ({ default: module.Panel }))
  .catch(() => ({ default: () => <p role="alert">No se pudo cargar el panel. Vuelve a cargar el portal.</p> })));
const Orders = lazy(() => import("../../features/reports")
  .then(module => ({ default: module.Orders }))
  .catch(() => ({ default: () => <p role="alert">No se pudo cargar el reporte. Vuelve a cargar el portal.</p> })));
const Purchases = lazy(() => import("../../features/procurement")
  .then(module => ({ default: module.Purchases }))
  .catch(() => ({ default: () => <p role="alert">No se pudo cargar Compras. Vuelve a cargar el portal.</p> })));

type Props = PortalAccess & {
  refresh: () => void;
  changeAccount: () => void;
  logout: () => void;
};

export function Portal({ session, api, refresh, logout, changeAccount }: Props) {
  const [hash, navigate] = useState(location.hash);
  const [period, setPeriod] = useState<Period>();
  const [warning, warn] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const platform = session.tenantId === "0";
  const { menu, current } = navigation(session.permisos, hash, platform, session.departamentoId, session.rol);
  const next = menu.find(item => ["requerimientos", "bandeja", "compras", "instituciones", "panel", "auditoria"].includes(item.id));
  // Solo las salidas voluntarias pasan por este aviso. Una sesión invalidada desmonta el portal.
  useLayoutEffect(() => {
    const entry = window.navigation?.currentEntry?.index;
    const changed = () => {
      if (location.hash === hash) return;
      if (warning && !window.confirm(warning)) {
        // Al cancelar Atrás/Adelante, restaurar la entrada sin perder el destino del historial.
        const current = window.navigation?.currentEntry?.index;
        if (entry != null && current != null && entry !== current) history.go(entry - current);
        else history.replaceState(history.state, "", hash);
        return;
      }
      navigate(location.hash);
    };
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("hashchange", changed);
    if (warning) window.addEventListener("beforeunload", unload);
    return () => {
      window.removeEventListener("hashchange", changed);
      window.removeEventListener("beforeunload", unload);
    };
  }, [hash, warning]);
  useEffect(() => { heading.current?.focus(); }, [hash]);

  return (
    <PortalContext.Provider value={{ session, api }}>
      <a href="#contenido" className="skip" onClick={(event) => {
        event.preventDefault();
        heading.current?.focus();
      }}>Saltar al contenido</a>
      <header className="portal-header">
        <Brand />
        <div className="portal-context">
          <b>{session.institucion}</b>
          <small>{session.rol}{period?.tenantId === session.tenantId && " · Ejercicio seleccionado " + period.anio}</small>
        </div>
        <div className="session-tools">
        <button onClick={() => { if (!warning || window.confirm(warning)) changeAccount(); }}><SymbolIcon name="swap" />Cambiar cuenta</button>
        <button onClick={() => { if (!warning || window.confirm(warning)) logout(); }}><SymbolIcon name="exit" />Cerrar sesión</button>
        </div>
      </header>
      <div className="layout">
        <Navigation menu={menu} current={current?.id} />
        <main id="contenido">
          <h1 ref={heading} tabIndex={-1}>{current?.label ?? "Acceso denegado"}</h1>
          {!current ? (
            <section className="notice">
              <p>Tu perfil no tiene acceso a la página solicitada.</p>
              <a href="#inicio">Volver al inicio</a>
            </section>
          ) : current.id === "bandeja" ? (
            <ApprovalQueue warn={warn} refreshAccess={refresh} />
          ) : current.id === "catalogo" ? (
            <CatalogPage />
          ) : current.id === "auditoria" ? (
            <AuditPage refreshAccess={refresh} />
          ) : current.id === "techos" ? (
            <BudgetOverview refreshAccess={refresh} />
          ) : current.id === "panel" ? (
            <Suspense fallback={<p role="status">Cargando el panel…</p>}>
              <Panel refreshAccess={refresh}
                key={JSON.stringify([session.tenantId, session.sujeto, session.rol, session.departamentoId, session.permisos])} />
            </Suspense>
          ) : current.id === "reportes" ? (
            <Suspense fallback={<p role="status">Cargando el reporte…</p>}>
              <Orders refreshAccess={refresh}
                key={JSON.stringify([session.tenantId, session.sujeto, session.rol, session.departamentoId, session.permisos])} />
            </Suspense>
          ) : current.id === "consolidacion" || current.id === "versiones" ? (
            <Suspense fallback={<p role="status">Cargando planes…</p>}>
              {current.id === "consolidacion" ? <Consolidation warn={warn} /> :
                <Versions warn={warn} refreshAccess={refresh}
                  key={JSON.stringify([session.tenantId, session.sujeto, session.rol, session.permisos])} />}
            </Suspense>
          ) : current.id === "compras" ? (
            <Suspense fallback={<p role="status">Cargando compras…</p>}>
              <Purchases warn={warn} refreshAccess={refresh}
                key={JSON.stringify([session.tenantId, session.sujeto, session.rol, session.permisos])} />
            </Suspense>
          ) : current.id === "instituciones" ? (
            <Institutions refreshAccess={refresh} />
          ) : current.id === "organizacion" ? (
            <Organization />
          ) : current.id === "avisos" ? (
            <Notifications key={JSON.stringify([session.tenantId, session.sujeto, session.rol, session.departamentoId])} />
          ) : current.id === "usuarios" ? (
            <Users refreshAccess={refresh} />
          ) : current.id === "periodos" ? (
            <Periods selection={period} update={setPeriod} refreshAccess={refresh} />
          ) : current.id === "correcciones" ? (
            <CorrectionsPage warn={warn} refreshAccess={refresh} />
          ) : current.id === "requerimientos" ? (
            <Drafts warn={warn} period={period?.tenantId === session.tenantId ? period.periodoId : undefined} refreshAccess={refresh}>
              {period?.tenantId === session.tenantId && <CaptureWindow period={period} update={setPeriod} />}
            </Drafts>
          ) : (
            <section className="surface">
              <h2>{current.id === "inicio" ? "Ámbito de trabajo" : "Acceso al módulo"}</h2>
              <dl className="scope">
                <dt>Institución</dt><dd>{session.institucion}</dd>
                <dt>Perfil</dt><dd>{session.rol}</dd>
                <dt>Alcance</dt>
                <dd>{platform ? "Registro de instituciones" : session.departamentoId
                  ? "Departamento " + session.departamentoId : "Toda la institución"}</dd>
              </dl>
              {current.id === "inicio" ? (
                <p>El menú muestra los módulos disponibles para tu cuenta.</p>
              ) : (
                <p>Tu cuenta tiene acceso a esta sección. Las operaciones de este módulo aún no están disponibles.</p>
              )}
              <div className="actions">
                <button onClick={refresh}>Actualizar acceso</button>
                {current.id === "inicio" && next && <button className="primary" onClick={() => { location.hash = next.id; }}>
                  Abrir {next.label}
                </button>}
              </div>
            </section>
          )}
        </main>
      </div>
    </PortalContext.Provider>
  );
}
