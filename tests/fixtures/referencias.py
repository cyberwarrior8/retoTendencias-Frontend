"""GAP-03. Catálogo de una institución de ensayo en el portal real."""
from entradas import Entradas


class Referencias(Entradas):
    origin = "http://localhost:5208"
    server_config = {"Oidc__Origin": origin}


if __name__ == "__main__":
    case = Referencias()
    case.ejecutar("015_auditoria_catalogo", lambda db: case.browser(
        "catalog.spec.ts", PACC_CATALOGO_DEMO=1, PACC_REFERENCIAS=1))
