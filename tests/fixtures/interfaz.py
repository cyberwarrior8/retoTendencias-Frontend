"""Interfaz interna con aprobaciones, compras e informes sobre datos de ensayo."""
import os
from portal_compras import PortalCompras
from escenario_aprobacion import DIRECTOR
from escenario_compras import COMPRAS
from escenario_reportes import AUDITOR, EscenarioReportes
from test_envio import balances


class Interfaz(PortalCompras, EscenarioReportes):
    origin = "http://localhost:5203"

    def configure(self, realm, passwords):
        super().configure(realm, passwords)
        self.keys = {"DIRECTOR": passwords[DIRECTOR], "BUYER": passwords[COMPRAS], "AUDITOR": passwords[AUDITOR]}

    def check(self, db):
        self.muestra(db)
        before = balances(db)
        self.browser("portal.spec.ts", PACC_PANEL_DEMO=1, PACC_UI_REPORTES=1)
        self.assertEqual(balances(db), before)


if __name__ == "__main__":
    os.environ["PACC_GATEWAY"] = "1"
    case = Interfaz()
    case.ejecutar("037_reportes", case.check)
