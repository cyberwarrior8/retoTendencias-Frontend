"""FE-07-03. Preparar en una base nueva los once avisos que consume Chromium."""
import os
from pathlib import Path
import shutil
import subprocess
import sys

FRONT = Path(__file__).resolve().parents[2]
BACK = Path(sys.argv[1]).resolve(strict=True)
sys.path.insert(0, str(BACK / "tests/Pacc.IntegrationTests"))
from escenario_aprobacion import DIRECTOR, EscenarioAprobacion
from test_cabeceras import operation
from test_oidc import dev

ORIGIN = "http://localhost:5212"


class Ensayo(EscenarioAprobacion):
    def configure(self, realm, passwords):
        super().configure(realm, passwords)
        self.passwords = passwords
        client = next(c for c in realm["clients"] if c["clientId"] == "pacc-spa")
        client["redirectUris"].append(ORIGIN + "/*")
        client["webOrigins"].append(ORIGIN)
        client["attributes"]["post.logout.redirect.uris"] = ORIGIN + "/*"

    def prepare(self, db, issuer):
        self.issuer = issuer
        super().prepare(db, issuer)

    def runTest(self):
        self.server_config = {"Oidc__Origin": ORIGIN}
        self.ejecutar("026_avisos", self.probar)

    def probar(self, db):
        for _ in range(11):
            path = self.enviar()
        data = operation({"accion": "AprobarArea", "revisionEsperada": 3})
        for _ in range(2):
            self.request(DIRECTOR, 200, path + "/acciones", "POST", data)
        self.assertEqual(len(self.request(DIRECTOR, 200, "/api/v1/avisos")["avisos"]), 11)
        env = dict(os.environ, PACC_AVISOS_DEMO="1", VITE_API_BASE_URL=self.base + "/api/v1",
                   VITE_OIDC_AUTHORITY=self.issuer, DIRECTOR_A=self.passwords[DIRECTOR],
                   ADMIN_A=self.passwords["ADMIN_A"], USER_B=self.passwords["USER_B"])
        subprocess.run([shutil.which("node"), "node_modules/@playwright/test/cli.js", "test",
                        "--config", "playwright.oidc.config.ts", "notifications.spec.ts"],
                       check=True, cwd=FRONT, env=env)


if __name__ == "__main__":
    dev.prepare()
    Ensayo().debug()
