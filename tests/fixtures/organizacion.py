"""RF-004. Organigrama con cuentas y una base desechable por ejecución."""
import os

from entradas import Entradas


if __name__ == "__main__":
    os.environ["PACC_GATEWAY"] = "1"
    case = Entradas()
    case.origin = "http://localhost:5211"
    case.server_config = {"Oidc__Origin": case.origin}
    case.cierre_sesion = True
    case.ejecutar("039_acceso", lambda db: case.browser("organization.spec.ts", PACC_ROLES_WEB=1))
