"""FE-07-01. Dos publicaciones y documentos reales con las muestras de BE-09-01."""
from portal_compras import PortalCompras
from escenario_reportes import AUDITOR, AUTORIDAD, AUTORIDAD_B, CONSULTOR, EscenarioReportes
from test_envio import balances
from test_indicadores import D11, TOTAL


class Panel(PortalCompras, EscenarioReportes):
    origin = "http://localhost:5203"

    def configure(self, realm, passwords):
        super().configure(realm, passwords)
        self.keys = {key: passwords[key] for key in (AUDITOR, AUTORIDAD, AUTORIDAD_B, CONSULTOR, "ADMIN_A")}

    def check(self, db):
        self.muestra(db)
        before = balances(db)
        actual = self.panel()
        self.assertEqual(actual["total"], TOTAL)
        self.assertEqual(self.panel(CONSULTOR)["total"], D11)
        self.panel(CONSULTOR, 404, departamentoId=12)
        self.panel(AUTORIDAD_B, 404, periodoId=self.periodo_a)
        self.browser("panel.spec.ts", PACC_PANEL_DEMO=1, PACC_PANEL_PERIOD=self.periodo_a,
                     PACC_PANEL_USD=self.periodo_usd, PACC_EMPTY_DEPT=self.sin_datos,
                     PACC_PANEL_VERSION=actual["versionId"], PACC_BEFORE_PAY=self.antes_de_pagar)
        self.panel(AUDITOR, 403)
        self.assertEqual(self.panel(corte=actual["corte"]), actual)
        self.assertEqual(balances(db), before)
        print("Panel verificado en dos instituciones. Retirada del permiso efectiva. Presupuesto sin cambios.")


if __name__ == "__main__":
    case = Panel()
    case.ejecutar("037_reportes", case.check)
