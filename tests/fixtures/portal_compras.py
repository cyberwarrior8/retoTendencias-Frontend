"""Portal OIDC desechable para las pruebas de compras de dos instituciones."""
import os
from pathlib import Path
import subprocess
import sys

portal = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(sys.argv[1]).resolve() / "tests/Pacc.IntegrationTests"))
from escenario_aprobacion import ADMIN, PRESUPUESTO, USERS
from escenario_compras import COMPRAS, SEGUNDO


class PortalCompras:
    origin = "http://localhost:5200"

    @property
    def server_config(self):
        return {"Oidc__Origin": self.origin, "Planes__PublicacionInterna": "true"}

    def configure(self, realm, passwords):
        super().configure(realm, passwords)
        self.keys = {"BUYER": passwords[COMPRAS], "SECOND": passwords[SEGUNDO],
                     "READER": passwords[PRESUPUESTO], "USER_B": passwords["USER_B"], "ADMIN_A": passwords["ADMIN_A"]}
        client = next(c for c in realm["clients"] if c["clientId"] == "pacc-spa")
        client["redirectUris"].append(self.origin + "/*")
        client["webOrigins"].append(self.origin)

    def prepare(self, db, issuer):
        self.issuer = issuer
        super().prepare(db, issuer)

    def lector(self):
        account = f"{USERS}/{self.users[PRESUPUESTO]}"
        revision = self.request(ADMIN, 200, account)["revision"]
        self.request(ADMIN, 200, account + "/permisos", "PUT", {
            "rol": "compras", "permisos": ["compras.consultar"], "revisionEsperada": revision})

    def browser(self, spec, **params):
        env = os.environ | self.keys | {
            "VITE_API_BASE_URL": self.base + "/api/v1", "VITE_OIDC_AUTHORITY": self.issuer,
            "VITE_OIDC_CLIENT_ID": "pacc-spa", "NO_PROXY": "localhost,127.0.0.1",
        } | {key: str(value) for key, value in params.items()}
        npm = "npm.cmd" if os.name == "nt" else "npm"
        subprocess.run([npm, "run", "test:oidc", "--", spec], cwd=portal, env=env, check=True)
