import { createRoot } from "react-dom/client";
import { Workspace } from "./app/layouts/Workspace";
import { sample } from "../tests/fixtures/demo";
import "./shared/theme/styles.css";

createRoot(document.getElementById("root")!).render(
  <Workspace read={sample} />,
);
