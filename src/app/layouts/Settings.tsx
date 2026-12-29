import { useHasCopies } from "../../shared/ui/FormDraft";
import type { ReactNode } from "react";
import { SymbolIcon } from "../../shared/ui/Symbol";
import "./settings.css";

export function Settings({ theme, changeAccount, logout, back }: {
  theme: ReactNode;
  changeAccount: (() => void) | undefined;
  logout: () => void;
  back: () => void;
}) {
  const hasCopies = useHasCopies();
  return <div className="account-settings">
    <section className="surface">
      <div className="preference-row">
        <h2>Apariencia</h2>
        {theme}
      </div>
      {changeAccount && <div className="preference-row">
        <div>
          <h2>Cuenta</h2>
          <p id="account-change">Identifícate con otra cuenta en esta pestaña. Entrarás en Mi acceso.
            {hasCopies && " Se eliminarán las copias temporales de esta pestaña."}</p>
        </div>
        <button type="button" aria-describedby="account-change" onClick={changeAccount}>
          <SymbolIcon name="swap" />Cambiar cuenta
        </button>
      </div>}
      <div className="preference-row">
        <div>
          <h2>Sesión</h2>
          <p id="session-close">Se cerrará en todas las pestañas que comparten esta sesión.
            {hasCopies && " Se eliminarán las copias temporales."}</p>
        </div>
        <button type="button" className="danger" aria-describedby="session-close" onClick={logout}>
          <SymbolIcon name="exit" />Cerrar sesión
        </button>
      </div>
    </section>
    <button type="button" className="link" onClick={back}><SymbolIcon name="back" />Volver</button>
  </div>;
}
