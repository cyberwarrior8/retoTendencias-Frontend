import { useEffect, useRef, useState } from "react";
import { labels, resolve, routes } from "../routes";
import type { Item, Scope } from "../../shared/auth/scope";
import { Dialog, Notice } from "../../shared/ui";
import { Requests } from "../../features/requisitions";
import { Catalog } from "../../features/catalog";
import { Budget } from "../../features/budget";

const states = {
  listo: "Con datos",
  carga: "Cargando",
  vacio: "Sin registros",
  filtro: "Sin coincidencias",
  error: "Error de lectura",
  conflicto: "Conflicto de revisión",
  denegado: "Acceso denegado",
  sesion: "Sesión vencida",
};
type State = keyof typeof states;
const messages = {
  carga: "Consultando el ejercicio seleccionado…",
  vacio: "Todavía no hay registros para este ejercicio.",
  filtro: "Prueba otra búsqueda o limpia los filtros.",
  error: "No se pudo cargar la información. Vuelve a intentarlo.",
  conflicto:
    "La revisión cambió. Tu comentario sigue disponible en el detalle. Consulta la versión vigente antes de continuar.",
  denegado: "Este perfil no tiene acceso a la pantalla solicitada.",
  sesion: "Vuelve a identificarte para continuar.",
};
const choices = {
  institution: ["Instituto Norte", "Instituto Sur"],
  year: ["2026", "2027"],
  role: ["Planificador", "Aprobador de área"],
};
const captions = {
  institution: "Institución",
  year: "Ejercicio fiscal",
  role: "Perfil",
};
export function Workspace({
  read,
}: {
  read: (scope: Scope, corrections: boolean) => Item[];
}) {
  const [scope, update] = useState<Scope>({
    institution: "Instituto Norte",
    year: "2026",
    role: "Planificador",
  });
  const [pending, ask] = useState<Scope>(),
    [hash, navigate] = useState(location.hash);
  const [state, setState] = useState<State>("listo");
  const [drafts, save] = useState<Record<string, Record<string, string>>>({});
  const heading = useRef<HTMLHeadingElement>(null);
  const menu = routes(scope.role),
    route = resolve(scope.role, hash);
  const current = route ? state : "denegado";
  function reset(next: Scope) {
    save({});
    ask(undefined);
    update(next);
    setState("listo");
    history.replaceState(null, "", "#" + routes(next.role)[0]);
    navigate(location.hash);
    requestAnimationFrame(() => heading.current?.focus());
  }
  useEffect(() => {
    function changed() {
      navigate(location.hash);
      if (!resolve(scope.role, location.hash)) save({});
      requestAnimationFrame(() => heading.current?.focus());
    }
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, [scope.role]);
  return (
    <>
      <a
        href="#contenido"
        className="skip"
        onClick={(e) => {
          e.preventDefault();
          heading.current?.focus();
        }}
      >
        Saltar al contenido
      </a>
      <header>
        <strong>
          <span className="mark" aria-hidden="true">
            P
          </span>{" "}
          PACC
        </strong>
        {(Object.keys(choices) as (keyof Scope)[]).map((key) => (
          <label key={key}>
            {captions[key]}
            <select
              value={scope[key]}
              onChange={(e) => {
                const next = { ...scope, [key]: e.target.value };
                if (
                  Object.values(drafts).some((group) =>
                    Object.values(group).some(Boolean),
                  )
                )
                  ask(next);
                else reset(next);
              }}
            >
              {choices[key].map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
        ))}
      </header>
      <div className="layout">
        <nav aria-label="Principal">
          <small>Planificación</small>
          {menu.map((id) => (
            <a
              key={id}
              href={"#" + id}
              aria-current={route === id ? "page" : undefined}
            >
              {labels[id]}
            </a>
          ))}
        </nav>
        <main id="contenido">
          <p>
            {scope.institution} / {scope.year}
          </p>
          <h1 ref={heading} tabIndex={-1}>
            {route ? labels[route] : states.denegado}
          </h1>
          {current !== "listo" ? (
            <Notice title={states[current]}>
              <p role="status">{messages[current]}</p>
              {current !== "carga" && current !== "vacio" && (
                <button
                  onClick={() => {
                    if (current === "sesion" || current === "denegado")
                      reset(scope);
                    else {
                      setState("listo");
                      heading.current?.focus();
                    }
                  }}
                >
                  {current === "denegado" || current === "sesion"
                    ? "Volver al inicio de prueba"
                    : current === "filtro"
                      ? "Limpiar filtros"
                      : "Recuperar vista"}
                </button>
              )}
            </Notice>
          ) : route === "catalogo" ? (
            <Catalog />
          ) : route === "techos" ? (
            <Budget />
          ) : (
            route && (
              <Requests
                key={JSON.stringify([scope, route])}
                year={scope.year}
                rows={read(scope, route === "correcciones")}
                drafts={drafts[route] || {}}
                edit={(id, value) =>
                  save((old) => ({
                    ...old,
                    [route]: { ...old[route], [id]: value },
                  }))
                }
              />
            )
          )}
          <footer>
            Demostración · Datos sintéticos, sin guardado
            <label>
              Estado de referencia
              <select
                value={state}
                onChange={(e) => {
                  const next = e.target.value as State;
                  if (next === "denegado" || next === "sesion") save({});
                  setState(next);
                  heading.current?.focus();
                }}
              >
                {Object.entries(states).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </footer>
        </main>
      </div>
      {pending && (
        <Dialog
          title="¿Descartar los comentarios?"
          close={() => ask(undefined)}
        >
          <p>
            Al cambiar de contexto se perderán los borradores de este perfil.
          </p>
          <div className="actions">
            <button onClick={() => ask(undefined)}>Seguir editando</button>
            <button className="danger" onClick={() => reset(pending)}>
              Descartar y continuar
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
