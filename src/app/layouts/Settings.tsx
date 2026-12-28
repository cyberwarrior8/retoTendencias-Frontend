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
        <h2>Cuenta</h2>
        <button type="button" onClick={changeAccount}><SymbolIcon name="swap" />Cambiar cuenta</button>
      </div>}
      <div className="preference-row">
        <div>
          <h2>Sesión</h2>
          <p>{hasCopies ? "Se cerrará en todas las pestañas de esta sesión y se eliminarán las copias temporales."
            : "Se cerrará en todas las pestañas de esta sesión."}</p>
        </div>
        <button type="button" className="danger" onClick={logout}><SymbolIcon name="exit" />Cerrar sesión</button>
      </div>
    </section>
    <button type="button" className="link" onClick={back}><SymbolIcon name="back" />Volver</button>
  </div>;
}
