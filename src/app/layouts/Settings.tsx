import type { ReactNode } from "react";
import { SymbolIcon } from "../../shared/ui/Symbol";
import "./settings.css";

export function Settings({ theme, changeAccount, logout, back }: {
  theme: ReactNode;
  changeAccount: (() => void) | undefined;
  logout: () => void;
  back: () => void;
}) {
  return <div className="account-settings">
    <section className="surface">
      <div className="preference-row">
        <div>
          <h2>Apariencia</h2>
          <p>Elige el tema para esta cuenta en este navegador.</p>
        </div>
        {theme}
      </div>
      {changeAccount && <div className="preference-row">
        <div>
          <h2>Cuenta</h2>
          <p>Usa otra cuenta en este mismo acceso.</p>
        </div>
        <button type="button" onClick={changeAccount}><SymbolIcon name="swap" />Cambiar cuenta</button>
      </div>}
      <div className="preference-row">
        <div>
          <h2>Sesión</h2>
          <p>Vuelve al acceso y cierra esta sesión en las pestañas que la comparten.</p>
        </div>
        <button type="button" className="danger" onClick={logout}><SymbolIcon name="exit" />Cerrar sesión</button>
      </div>
    </section>
    <button type="button" className="link" onClick={back}><SymbolIcon name="back" />Volver</button>
  </div>;
}
