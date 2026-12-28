"""FE-05-03. Dos aprobaciones, coincidencias legítimas y una repetición en una base desechable."""
import os
from pathlib import Path
import shutil
import subprocess
import sys

FRONT = Path(__file__).resolve().parents[2]
BACK = Path(sys.argv[1]).resolve(strict=True)
sys.path.insert(0, str(BACK / "tests/Pacc.IntegrationTests"))
from escenario_consolidacion import A, ROUTE, EscenarioConsolidacion
from test_cabeceras import operation
from test_oidc import dev

ORIGIN = "http://localhost:5217"


class Ensayo(EscenarioConsolidacion):
    def configure(self, realm, passwords):
        super().configure(realm, passwords)
        self.passwords = passwords
        client = next(c for c in realm["clients"] if c["clientId"] == "pacc-spa")
        client["redirectUris"].append(ORIGIN + "/*")
        client["webOrigins"].append(ORIGIN)

    def prepare(self, db, issuer):
        self.issuer = issuer
        super().prepare(db, issuer)

    def runTest(self):
        self.server_config = {"Oidc__Origin": ORIGIN}
        self.ejecutar("027_consolidacion", self.probar)

    def probar(self, db):
        first, _ = self.aprobar_dos()
        self.request(A, 201, ROUTE, "POST", operation(self.draft))
        # Misma simulación de ESC-027 que en BE-05-01. Solo en la base efímera del ensayo.
        db.sql(f"""ALTER VIEW pacc.entradas_consolidacion RENAME TO entradas_originales;
          CREATE TABLE pacc.repeticion AS SELECT * FROM pacc.entradas_originales
              WHERE requerimiento_id='{first}' AND trimestre=2;
          CREATE VIEW pacc.entradas_consolidacion WITH (security_invoker=true) AS
            SELECT * FROM pacc.entradas_originales UNION ALL SELECT * FROM pacc.repeticion;""")
        env = dict(os.environ, PACC_CONSOLIDACION_DEMO="1", VITE_API_BASE_URL=self.base + "/api/v1",
                   VITE_OIDC_AUTHORITY=self.issuer, ADMIN_A=self.passwords["ADMIN_A"],
                   USER_A=self.passwords["USER_A"])
        subprocess.run([shutil.which("node"), "node_modules/@playwright/test/cli.js", "test",
                        "--config", "playwright.oidc.config.ts", "consolidation.spec.ts"],
                       check=True, cwd=FRONT, env=env)
        self.assertEqual(db.sql("""SELECT count(*),sum(total) FROM pacc.version_plan"""), "1|50.06")


if __name__ == "__main__":
    dev.prepare()
    Ensayo().debug()
