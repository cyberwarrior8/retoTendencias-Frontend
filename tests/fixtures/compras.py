"""FE-06-01. Plan publicado de dos departamentos y proceso abierto antes de una segunda publicación."""
from portal_compras import PortalCompras
from escenario_aprobacion import PRESUPUESTO
from escenario_compras import COMPRAS, PROCESOS, EscenarioCompras, compra
from test_cabeceras import ROOT
from test_envio import balances
from test_lineas import PAPER


class Compras(PortalCompras, EscenarioCompras):
    def check(self, db):
        first, _ = self.publicar_dos()
        reserved = self.iniciar(compra(self.oficina(self.lineas(), trimestre=2), "DEMO-B"))
        db.sql((ROOT / "tests/Fixtures/modalidades_srs.sql").read_text(encoding="utf-8"))
        self.aprobar_presupuesto(self.aprobar_area(11, PAPER))
        second = self.consolidar(self.nueva())["version"]
        self.publicar_version(second["versionId"])
        lines = self.lineas()
        free, blocked = self.oficina(lines), self.oficina(lines, trimestre=2)
        self.assertEqual((first["total"], second["total"]), ("50.06", "70.09"))
        self.assertEqual((free["importe"], blocked["importe"], reserved["importe"]), ("12.52", "30.04", "15.02"))
        self.assertEqual(blocked["procesosActivos"], [reserved["procesoId"]])
        self.lector()
        self.iniciar(compra(free), 403, PRESUPUESTO)
        before = balances(db)
        self.browser("purchases.spec.ts", PACC_COMPRAS_DEMO=1, PACC_VERSION=second["versionId"],
                     PACC_PREVIOUS=first["versionId"], PACC_FREE=free["grupoId"], PACC_BLOCKED=blocked["grupoId"],
                     PACC_FILE=reserved["expedienteId"])
        current, previous = self.request(COMPRAS, 200, PROCESOS)
        self.assertEqual(previous["proceso"], reserved)
        self.assertEqual((current["proceso"]["versionId"], current["proceso"]["grupoId"],
                          current["proceso"]["importe"], current["proceso"]["modalidad"]),
                         (free["versionId"], free["grupoId"], "12.52", "CM"))
        self.assertEqual(self.oficina(self.lineas())["procesosActivos"], [current["proceso"]["procesoId"]])
        self.assertNotEqual(current["solicitud"]["solicitudId"], previous["solicitud"]["solicitudId"])
        self.assertEqual(db.sql("""SELECT count(*) FROM pacc.proceso_compra;
            SELECT count(*) FROM pacc.expediente;
            SELECT count(*) FROM pacc.solicitud_compra;
            SELECT count(*) FROM pacc.evento_auditoria WHERE accion='GenerarSolicitud';
            SELECT count(*) FROM pacc.evento_auditoria WHERE accion='IniciarCompra'"""), "2\n2\n2\n2\n2")
        self.assertEqual(balances(db), before)
        print("Dos procesos, dos expedientes, dos solicitudes y cuatro eventos. Saldos sin cambios.")


if __name__ == "__main__":
    case = Compras()
    case.ejecutar("033_solicitudes", case.check)
