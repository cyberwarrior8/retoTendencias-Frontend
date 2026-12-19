"""FE-05-04. Dos cortes reales y una recuperación con expediente sintético vinculado."""
import os
from pathlib import Path
import subprocess
import sys

portal = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(sys.argv[1]).resolve() / "tests/Pacc.IntegrationTests"))
from escenario_aprobacion import ADMIN, B, DIRECTOR, OTRO, PRESUPUESTO
from escenario_publicacion import EscenarioPublicacion, publicar
from test_envio import CONTEXT, balances
from test_lineas import PAPER

origin = "http://localhost:5198"


class Versiones(EscenarioPublicacion):
    server_config = {"Oidc__Origin": origin, "Planes__PublicacionInterna": "true"}

    def configure(self, realm, passwords):
        super().configure(realm, passwords)
        realm["accessTokenLifespan"] = 420
        self.accounts_ui = {"ADMIN_A": passwords["ADMIN_A"], "AUTHORITY": passwords[OTRO],
                            "OTHER_AUTHORITY": passwords[PRESUPUESTO], "READER": passwords[DIRECTOR],
                            "USER_B": passwords["USER_B"]}
        client = next(c for c in realm["clients"] if c["clientId"] == "pacc-spa")
        client["redirectUris"].append(origin + "/*")
        client["webOrigins"].append(origin)

    def prepare(self, db, issuer):
        self.issuer = issuer
        super().prepare(db, issuer)

    def check(self, db):
        first, publication = self.publicar_dos()
        self.vincular_compra(db, first["versionId"])
        links = self.links(db)
        self.assertEqual(len(links.splitlines()), 2)
        request = self.aprobar_area(11, PAPER)
        self.aprobar_presupuesto(request)
        second = self.consolidar(self.nueva())["version"]
        self.assertEqual((first["total"], second["total"]), ("50.06", "70.09"))
        self.perfil(PRESUPUESTO, "autoridad")
        self.perfil(DIRECTOR, "auditor")
        self.decidir(second["versionId"], publicar(), 403, DIRECTOR)
        db.sql(CONTEXT.replace("'101'", "'202'") + """
            SELECT pacc.asignar_permisos(202,usuario_id,'admin-b',revision,'auditor',ARRAY['planes.consultar'])
            FROM pacc.usuario WHERE tenant_id=202 AND cuenta='planificador-b'""")
        self.publicada(404, B)
        before = balances(db)
        env = os.environ | self.accounts_ui | {
            "PACC_VERSIONES_DEMO": "1", "VITE_API_BASE_URL": self.base + "/api/v1",
            "VITE_OIDC_AUTHORITY": self.issuer, "VITE_OIDC_CLIENT_ID": "pacc-spa", "NO_PROXY": "localhost,127.0.0.1",
            "PACC_FIRST": str(first["versionId"]), "PACC_SECOND": str(second["versionId"]),
            "PACC_PUBLICATION": publication["referenciaOperacion"], "PACC_CONTRIBUTION": request,
        }
        npm = "npm.cmd" if os.name == "nt" else "npm"
        subprocess.run([npm, "run", "test:oidc", "--", "versions.spec.ts"], cwd=portal, env=env, check=True)
        latest = self.publicada()
        third = self.request(ADMIN, 200, self.versions + "/" + str(latest["versionId"]))
        self.assertEqual((latest["revision"], latest["corte"], latest["total"]), (3, first["corte"], "50.06"))
        self.assertEqual((third["recuperadaDe"], third["grupos"]), (first["versionId"], first["grupos"]))
        self.assertEqual(db.sql("""SELECT count(*) FROM pacc.recuperacion_plan;
            SELECT count(*) FROM pacc.decision_plan;
            SELECT count(*) FROM pacc.version_plan;
            SELECT count(*) FROM pacc.evento_auditoria WHERE entidad='version_plan'
                AND accion IN ('Recuperar','Publicar','AprobarVersion')"""), "1\n4\n3\n5")
        self.assertEqual(self.links(db), links)
        self.assertEqual(balances(db), before)
        print("Tres versiones, dos publicaciones, una recuperación. Expediente y saldos conservados.")


if __name__ == "__main__":
    case = Versiones()
    case.ejecutar("030_publicacion", case.check)
