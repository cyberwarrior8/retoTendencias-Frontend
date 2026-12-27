"""GAP-05 · El avance de una factura no modifica el estado del plan."""
from portal_compras import PortalCompras
from escenario_aprobacion import OTRO
from escenario_compras import compra
from escenario_ejecucion import EscenarioEjecucion, documento
from test_envio import balances
from test_lineas import PAPER


class Avance(PortalCompras, EscenarioEjecucion):
    def check(self, db):
        paper = PAPER | {"precioUnitario": "12.50", "cantidadT1": "2", "cantidadT2": "0"}
        self.aprobar_presupuesto(self.aprobar_area(11, paper))
        version = self.consolidar(self.nueva())["version"]
        self.perfil(OTRO, "autoridad")
        published = self.publicar_version(version["versionId"])
        reserved = balances(db)
        line = self.oficina(self.lineas())
        self.assertEqual(line["importe"], "25.00")
        cab = self.solicitud(line)

        def record(*args):
            return self.registrar(cab, documento(cab, *args))["registroId"]

        order = record("orden", "OC-25", "25.00", "2")
        receipt = record("recepcion", "REC-25", "25.00", "2", order, "02-02")
        invoice = record("factura", "FAC-25", "25.00", None, receipt, "02-03")
        payment = documento(cab, "pago", "P-10", "10.00", None, invoice, "02-04")
        saved = self.registrar(cab, payment)
        before = self.historial(cab)
        self.assertEqual(self.registrar(cab, payment), saved)
        self.assertEqual(self.historial(cab), before)
        self.assertEqual(len(before["registros"]), 4)
        self.browser("avance.spec.ts", PACC_COMPRAS_DEMO=1, PACC_AVANCE=1, PACC_YEAR=cab["anio"])
        payments = [r for r in self.historial(cab)["registros"] if r["tipo"] == "pago"]
        self.assertEqual([(p["origenId"], p["importe"]) for p in payments],
                         [(invoice, "10.00"), (invoice, "15.00")])
        self.assertEqual(self.publicada(), published)
        self.assertEqual(balances(db), reserved)
        self.assertEqual(self.iniciar(compra(line), 409)["code"], "PROCESO_ACTIVO")
        print("FAC-25 · dos pagos (10.00 + 15.00 DOP). Versión y reserva conservadas. RN-005 vigente.")


if __name__ == "__main__":
    case = Avance()
    case.ejecutar("036_parciales", case.check)
