import { createRoot } from "react-dom/client";
import { Badge } from "../../src/shared/ui";
import "../../src/shared/theme/styles.css";

createRoot(document.getElementById("root")!).render(<>
  <h1>Estados de PACC</h1>
  <p><Badge tone="positive">Activo</Badge></p>
  <p><Badge tone="pending">Pendiente de activación</Badge></p>
  <p><Badge tone="blocked">Bloqueado</Badge></p>
  <p><Badge tone="attention">Suspendido</Badge></p>
  <p><Badge tone="neutral">Borrador</Badge></p>
  <p><Badge tone="pending">Pendiente de pago 999,999,999,999.99 DOP</Badge></p>
</>);
