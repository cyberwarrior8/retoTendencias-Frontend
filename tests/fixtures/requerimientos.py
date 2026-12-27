"""PACC 02. Comprueba las ayudas en dos bases sintéticas independientes."""
import os
from pathlib import Path
import sys
from entradas import Entradas


class Requerimientos(Entradas):
    origin = "http://localhost:5216"
    server_config = {"Oidc__Origin": origin}

    def probar(self, db):
        if self.distribuir:
            self.browser("headers.spec.ts", PACC_AYUDAS="cabecera", PACC_CABECERA_DEMO=1)
        else:
            db.sql(Path(__file__).with_name("lines.sql").read_text(encoding="utf8"))
            self.browser("lines.spec.ts", PACC_AYUDAS="lineas", PACC_LINEAS_DEMO=1)


if __name__ == "__main__":
    os.environ["PACC_GATEWAY"] = "1"
    for section in (sys.argv[2:] or ("cabecera", "lineas")):
        if section not in ("cabecera", "lineas"):
            raise SystemExit("Indica cabecera o lineas.")
        case = Requerimientos()
        case.distribuir = section == "cabecera"
        case.ejecutar("039_acceso", case.probar)
