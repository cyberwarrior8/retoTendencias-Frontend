"""GAP-02. Administración presupuestaria sobre instituciones desechables."""
from entradas import Entradas


class Budget(Entradas):
    origin = "http://localhost:5209"
    server_config = {"Oidc__Origin": origin}


if __name__ == "__main__":
    case = Budget()
    case.ejecutar("015_auditoria_catalogo", lambda db: case.browser("budget.spec.ts", PACC_GESTION=1))
