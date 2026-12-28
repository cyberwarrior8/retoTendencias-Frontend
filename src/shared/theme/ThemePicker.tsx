import { useLayoutEffect, useState } from "react";
import type { Session } from "../api/contract/session";
import { SymbolIcon } from "../ui/Symbol";
import { accountKey, applyTheme, currentTheme, entryKey, readTheme, saveTheme, theme, type Theme } from "./preference";

export function useThemePreference(session?: Session) {
  const [key, setKey] = useState<string | null>();
  const [value, display] = useState(currentTheme);
  const [temporary, warn] = useState(false);

  function select(next: Theme) {
    applyTheme(next);
    display(next);
  }

  useLayoutEffect(() => {
    let active = true;
    let owner: string | null = null;
    function load() {
      select(readTheme(owner));
      warn(false);
    }
    function sync(event: StorageEvent) {
      if (owner && (event.key === owner || event.key === null) && event.storageArea === localStorage) load();
    }
    async function init() {
      const resolved = session ? await accountKey(session) : entryKey;
      if (!active) return;
      owner = resolved;
      setKey(owner);
      load();
      window.addEventListener("storage", sync);
    }
    void init();
    return () => {
      active = false;
      window.removeEventListener("storage", sync);
    };
  }, [session]);

  function change(next: Theme) {
    select(next);
    warn(!saveTheme(key ?? null, next));
  }
  return { value, change, temporary, disabled: key === undefined };
}

export function ThemePicker({ preference }: { preference: ReturnType<typeof useThemePreference> }) {
  const { value, change, temporary, disabled } = preference;
  return <div className="theme-picker">
    <div className="theme-control">
      <SymbolIcon name={value} />
      <select aria-label="Tema" title="Tema" value={value} disabled={disabled}
        onChange={event => change(theme(event.target.value))}>
        <option value="light">Claro</option>
        <option value="dark">Oscuro</option>
        <option value="system">Seguir al sistema</option>
      </select>
    </div>
    {temporary && <small role="status">No se pudo guardar el tema en este navegador.</small>}
  </div>;
}
