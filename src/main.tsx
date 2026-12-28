import { createRoot } from "react-dom/client";
import { SessionProvider } from "./app/providers/SessionProvider";
import { Access } from "./features/auth";
import { accessConfig } from "./shared/config/access";
import { identity } from "./shared/auth/identity";
import { startTheme } from "./shared/theme/preference";
import "./shared/theme/styles.css";

startTheme();
const root = createRoot(document.getElementById("root")!);

if (import.meta.env.DEV && import.meta.env.MODE === "demo") {
  const { Workspace } = await import("./app/layouts/Workspace");
  const { sample } = await import("../tests/fixtures/demo");
  root.render(<Workspace read={sample} />);
} else {
  try {
    const { api, authority, clientId } = accessConfig();
    const manager = identity(authority, clientId);
    if (location.pathname === "/callback/renovar" && window.parent !== window) {
      await manager.signinSilentCallback();
    } else {
      root.render(<SessionProvider manager={manager} base={api} />);
    }
  } catch {
    root.render(<Access status="configuration" />);
  }
}
