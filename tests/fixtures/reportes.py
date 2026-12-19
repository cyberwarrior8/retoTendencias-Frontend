"""FE-07-02. Comparación de los adjuntos que el navegador recibe en el portal real."""
import json
from pathlib import Path
from uuid import uuid4

from portal_compras import PortalCompras, portal
from escenario_operacional import EscenarioOperacional, NORTE
from escenario_reportes import AUDITOR, AUTORIDAD, AUTORIDAD_B, CONSULTOR
from test_envio import balances
from test_exportaciones import Exportaciones
from test_operacional import COMBINADO, DEPTO_11, TOTAL, totales


class Reportes(PortalCompras, EscenarioOperacional):
    origin = "http://localhost:5205"

    def configure(self, realm, passwords):
        super().configure(realm, passwords)
        self.keys.update({key: passwords[key] for key in (AUDITOR, AUTORIDAD, AUTORIDAD_B, CONSULTOR)})

    def check(self, db):
        self.muestra(db)
        free = self.solicitud(self.oficina(self.lineas(), 11, 2))
        before = balances(db)
        self.assertEqual(self.compras()["totales"], TOTAL)
        self.assertEqual(self.compras(CONSULTOR)["totales"], DEPTO_11)
        self.compras(CONSULTOR, 404, departamentoId=12)
        self.compras(AUTORIDAD_B, 404, periodoId=self.periodo_a)
        output = portal / "test-results" / ("reportes-" + uuid4().hex)
        output.mkdir(parents=True)
        self.browser("orders.spec.ts", PACC_REPORTES_DEMO=1, PACC_DOWNLOADS=output,
                     PACC_ORDER_YEAR=free["anio"], PACC_ORDER_FILE=free["expedienteId"],
                     PACC_ORDER_USD=self.periodo_usd, PACC_ORDER_ACCOUNT=self.partida_11,
                     PACC_ORDER_PROJECT=self.proyecto_11, PACC_ORDER_PERIOD=self.periodo_a)
        meta = json.loads((output / "seleccion.json").read_text(encoding="utf-8"))
        reporte = self.compras(**self.combinacion(), corte=meta["corte"])
        self.assertEqual((reporte["totalFilas"], reporte["totales"]), (6, COMBINADO))
        for fmt in ("xlsx", "csv", "digecog"):
            Exportaciones.tabla(self, fmt, (output / ("compras." + fmt)).read_bytes(), reporte)
        Exportaciones.pdf(self, (output / "compras.pdf").read_bytes(), reporte)
        self.assertEqual(meta["vacio"], meta["corte"])
        empty = self.compras(periodoId=self.periodo_usd, moneda="USD", departamentoId=11,
                             trimestre=1, corte=meta["vacio"])
        self.assertEqual((empty["totalFilas"], empty["totales"]), (0, totales()))
        Exportaciones.tabla(self, "csv", (output / "vacio.csv").read_bytes(), empty)
        early = self.compras(proveedor=NORTE, moneda="DOP", corte="2000-01-01T00:00:00Z")
        self.assertEqual((early["totalFilas"], early["totales"], early["opciones"]["proveedores"]), (0, totales(), []))
        Exportaciones.tabla(self, "csv", (output / "anterior.csv").read_bytes(), early)
        self.compras(AUDITOR, 403)
        [order] = self.historial(free)["registros"]
        self.assertEqual((order["numero"], order["importe"], order["proveedor"], order["partidaId"]),
                         ("OC-5", "0.25", "Norte & Este", self.partida_11))
        self.assertEqual(self.compras(proveedor="Norte & Este")["totales"], totales("0.25"))
        self.assertEqual(self.compras(corte=meta["corte"])["totales"], TOTAL)
        self.assertEqual(balances(db), before)
        print("Descargas verificadas en", Path(output).relative_to(portal))
        print("Seis filas y cinco totales en los cuatro formatos. CSV vacío, permiso retirado y nueva orden verificados.")


if __name__ == "__main__":
    case = Reportes()
    case.ejecutar("038_operacional", case.check)
