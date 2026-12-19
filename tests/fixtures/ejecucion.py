"""FE-06-02. Confirmación de importes, orígenes y reservas tras las interacciones del navegador."""
from decimal import Decimal
from portal_compras import PortalCompras
from escenario_aprobacion import B, PRESUPUESTO
from escenario_ejecucion import EscenarioEjecucion, documento
from test_envio import balances


class Ejecucion(PortalCompras, EscenarioEjecucion):
    origin = "http://localhost:5201"

    def check(self, db):
        self.publicar_dos()
        cab = self.solicitud(self.oficina(self.lineas()))
        self.assertEqual((cab["importe"], cab["cantidad"], cab["moneda"]), ("7.51", "1.5000", "DOP"))
        self.lector()
        self.registrar(cab, documento(cab, "orden", "OC-1", "7.51", "1.5"), 403, PRESUPUESTO)
        self.historial(cab, 404, B)
        before = balances(db)
        self.browser("execution.spec.ts", PACC_EJECUCION_DEMO=1, PACC_YEAR=cab["anio"],
                     PACC_VERSION=cab["versionId"], PACC_GROUP=cab["grupoId"])
        rows = self.historial(cab)["registros"]
        self.assertEqual(self.historial(cab, actor=PRESUPUESTO)["registros"], rows)
        self.assertEqual([r["numero"] for r in rows],
                         ["OC-1", "CT-1", "REC-1", "REC-2", "FAC-1", "FAC-2", "P-1", "P-2", "P-3"])
        self.assertEqual([r["origenId"] for r in rows], [None] + [rows[i]["registroId"] for i in (0, 1, 1, 2, 3, 4, 4, 5)])
        self.assertTrue(all(r["expedienteId"] == cab["expedienteId"] and r["moneda"] == cab["moneda"] for r in rows))
        self.assertEqual(len({r["referenciaOperacion"] for r in rows}), 9)
        for kind, amount in (("orden", "7.51"), ("contrato", "7.51"), ("recepcion", "7.51"),
                             ("factura", "7.51"), ("pago", "6.00")):
            self.assertEqual(sum(Decimal(r["importe"]) for r in rows if r["tipo"] == kind), Decimal(amount))
        self.assertEqual(sum(Decimal(r["cantidad"]) for r in rows if r["tipo"] == "recepcion"), Decimal("1.5000"))
        self.assertEqual(db.sql("""SELECT count(*) FROM pacc.evento_auditoria
            WHERE entidad='registro_ejecucion' AND tenant_id=101"""), "9")
        self.assertEqual(balances(db), before)
        print("Nueve registros y nueve eventos. Recibido 7.51 DOP, pagado 6.00, pendiente 1.51. Reservas intactas.")


if __name__ == "__main__":
    case = Ejecucion()
    case.ejecutar("036_parciales", case.check)
