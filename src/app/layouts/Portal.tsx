import { Dialog } from "../../shared/ui";
import { Settings } from "./Settings";
import { ThemePicker, useThemePreference } from "../../shared/theme/ThemePicker";
import { Brand, SymbolIcon } from "../../shared/ui/Symbol";
import { Navigation } from "./Navigation";
import { Home } from "./Home";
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
import { destination, navigation } from "../routes/protected";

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

// El catálogo compara con la copia existente o, si se eliminó, con la versión del servidor.
// Solo los cambios de un registro cuentan, nunca las búsquedas o los filtros.
function changesInRecord() {
  return Array.from(document.querySelectorAll<HTMLFormElement>("#contenido form[data-editable-record]"))
    .some(form => Array.from(form.elements).some(field => {
      if (field instanceof HTMLSelectElement) {
        const initial = field.dataset.initial ?? Array.from(field.options).find(o => o.defaultSelected)?.value ??
          field.options[0]?.value;
        // Al renovar el catálogo el control puede mostrar un valor vacío hasta validar la selección.
        return (field.dataset.current ?? field.value) !== initial;
      }
      return (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
        field.value !== (field.dataset.initial ?? field.defaultValue).replace(/\r\n?/g, "\n");
    }));
}

type Props = PortalAccess & {
  renamed?: string;
  refresh: () => void;
  changeAccount: () => void;
  logout: () => void;
};

export function Portal({ session, api, refresh, logout, changeAccount, renamed }: Props) {
  const [hash, navigate] = useState(location.hash);
  const [period, setPeriod] = useState<Period>();
  const [warning, warn] = useState<string | null>(null);
  const preference = useThemePreference(session);
  const [leaving, confirmExit] = useState(false);

  function edited() {
    return !!warning || changesInRecord() || !!document.querySelector('#contenido [data-unsaved="true"]');
  }

  function openSettings() {
    confirmExit(false);
    if (hash === "#configuracion") {
      heading.current?.focus();
      return;
    }
    history.pushState({ paccFrom: destination(hash) }, "", "#configuracion");
    navigate("#configuracion");
  }

  function previous() {
    const from = history.state?.paccFrom;
    return typeof from === "string" && from !== "#configuracion" && destination(from) === from ? from : undefined;
  }

  function back() {
    if (previous()) history.back();
    else {
      history.replaceState(null, "", "#inicio");
      navigate("#inicio");
    }
  }

  const heading = useRef<HTMLHeadingElement>(null);
  const platform = session.tenantId === "0";
  const { menu, current } = navigation(session.permisos, hash, platform, session.departamentoId, session.rol);
  // Solo las salidas voluntarias pasan por este aviso. Una sesión invalidada desmonta el portal.
  useLayoutEffect(() => {
    const entry = window.navigation?.currentEntry?.index;
    const changed = () => {
      if (location.hash === hash) return;
      const settings = location.hash === "#configuracion";
      if (leaving || (settings ? edited() : warning && !window.confirm(warning))) {
        if (settings && !leaving) confirmExit(true);
        // Al cancelar Atrás/Adelante, restaurar la entrada sin perder el destino del historial.
        const current = window.navigation?.currentEntry?.index;
        if (entry != null && current != null && entry !== current) history.go(entry - current);
        else history.replaceState(history.state, "", hash || location.pathname + location.search);
        return;
      }
      navigate(location.hash);
    };
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("hashchange", changed);
    if (warning || leaving) window.addEventListener("beforeunload", unload);
    return () => {
      window.removeEventListener("hashchange", changed);
      window.removeEventListener("beforeunload", unload);
    };
  }, [hash, warning, leaving]);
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
          <b>{renamed ?? session.institucion}</b>
          {renamed && <small role="status">El nombre cambió. Guarda tu trabajo y actualiza el acceso para verlo en todas las vistas.</small>}
          <small>{session.rol}</small>
          {period?.tenantId === session.tenantId && <small>Ejercicio seleccionado {period.anio}</small>}
        </div>
        <a className="settings-link" href="#configuracion" aria-label="Configuración" title="Configuración"
          aria-current={current?.id === "configuracion" ? "page" : undefined}
          onClick={event => {
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
            event.preventDefault();
            if (edited()) confirmExit(true);
            else openSettings();
          }}><SymbolIcon name="settings" /></a>
      </header>
      {leaving && <Dialog title={warning ? "Antes de salir" : "Tienes cambios sin guardar"} close={() => confirmExit(false)}>
        <p>{warning ?? "Si sales, se perderán."}</p>
        <div className="actions">
          <button type="button" onClick={() => confirmExit(false)}>Seguir editando</button>
          <button type="button" className="danger" onClick={openSettings}>Descartar y continuar</button>
        </div>
      </Dialog>}
      <div className="layout">
        <Navigation menu={menu} current={current?.id} />
        <main id="contenido">
          <h1 ref={heading} tabIndex={-1}>{current?.label ?? "Acceso denegado"}</h1>
          {!current ? (
            <section className="notice">
              <p>Tu perfil no tiene acceso a la página solicitada.</p>
              <a href="#inicio">Volver al inicio</a>
            </section>
          ) : current.id === "configuracion" ? (
            <Settings theme={<ThemePicker preference={preference} />} logout={logout} back={back} changeAccount={platform ? undefined : () => {
              history.replaceState(null, "", previous() ?? "#inicio");
              changeAccount();
            }} />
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
            <Home menu={menu} refresh={refresh}
              period={period?.tenantId === session.tenantId ? period : undefined} />
          )}
        </main>
      </div>
    </PortalContext.Provider>
  );
}
