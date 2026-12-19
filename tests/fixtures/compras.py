"""FE-06-01. Plan publicado de dos departamentos y proceso abierto antes de una segunda publicación."""
import os
from pathlib import Path
import subprocess
import sys

portal = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(sys.argv[1]).resolve() / "tests/Pacc.IntegrationTests"))
from escenario_aprobacion import ADMIN, PRESUPUESTO, USERS
from escenario_compras import COMPRAS, SEGUNDO, PROCESOS, EscenarioCompras, compra
from test_envio import balances
from test_lineas import PAPER

origin = "http://localhost:5200"


class Compras(EscenarioCompras):
    server_config = {"Oidc__Origin": origin, "Planes__PublicacionInterna": "true"}

    def configure(self, realm, passwords):
        super().configure(realm, passwords)
        self.keys = {"BUYER": passwords[COMPRAS], "SECOND": passwords[SEGUNDO],
                     "READER": passwords[PRESUPUESTO], "USER_B": passwords["USER_B"], "ADMIN_A": passwords["ADMIN_A"]}
        client = next(c for c in realm["clients"] if c["clientId"] == "pacc-spa")
        client["redirectUris"].append(origin + "/*")
        client["webOrigins"].append(origin)

    def prepare(self, db, issuer):
        self.issuer = issuer
        super().prepare(db, issuer)

    def check(self, db):
        first, _ = self.publicar_dos()
        reserved = self.iniciar(compra(self.oficina(self.lineas(), trimestre=2), "DEMO-B"))
        self.aprobar_presupuesto(self.aprobar_area(11, PAPER))
        second = self.consolidar(self.nueva())["version"]
        self.publicar_version(second["versionId"])
        lines = self.lineas()
        free, blocked = self.oficina(lines), self.oficina(lines, trimestre=2)
        self.assertEqual((first["total"], second["total"]), ("50.06", "70.09"))
        self.assertEqual((free["importe"], blocked["importe"], reserved["importe"]), ("12.52", "30.04", "15.02"))
        self.assertEqual(blocked["procesosActivos"], [reserved["procesoId"]])
        account = f"{USERS}/{self.users[PRESUPUESTO]}"
        revision = self.request(ADMIN, 200, account)["revision"]
        self.request(ADMIN, 200, account + "/permisos", "PUT", {
            "rol": "compras", "permisos": ["compras.consultar"], "revisionEsperada": revision})
        self.iniciar(compra(free), 403, PRESUPUESTO)
        before = balances(db)
        env = os.environ | self.keys | {
            "PACC_COMPRAS_DEMO": "1", "VITE_API_BASE_URL": self.base + "/api/v1",
            "VITE_OIDC_AUTHORITY": self.issuer, "VITE_OIDC_CLIENT_ID": "pacc-spa", "NO_PROXY": "localhost,127.0.0.1",
            "PACC_VERSION": str(second["versionId"]), "PACC_PREVIOUS": str(first["versionId"]),
            "PACC_FREE": str(free["grupoId"]), "PACC_BLOCKED": str(blocked["grupoId"]),
            "PACC_FILE": str(reserved["expedienteId"]),
        }
        npm = "npm.cmd" if os.name == "nt" else "npm"
        subprocess.run([npm, "run", "test:oidc", "--", "purchases.spec.ts"], cwd=portal, env=env, check=True)
        current, previous = self.request(COMPRAS, 200, PROCESOS)
        self.assertEqual(previous["proceso"], reserved)
        self.assertEqual((current["proceso"]["versionId"], current["proceso"]["grupoId"],
                          current["proceso"]["importe"], current["proceso"]["modalidad"]),
                         (free["versionId"], free["grupoId"], "12.52", "DEMO-A"))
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
