"""BE-01-02 y FE-02-02. Instituciones, ejercicios y primer administrador en una base desechable."""
import os
from presupuesto import Budget


if __name__ == "__main__":
    os.environ["PACC_GATEWAY"] = "1"
    case = Budget()
    case.cierre_sesion = True
    case.ejecutar("039_acceso", lambda db: case.browser(
        "institutions.spec.ts", PACC_GESTION=1, PACC_USERS_DEMO="online"))
