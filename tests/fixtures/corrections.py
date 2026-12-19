"""FE-05-01. Escenarios sintéticos en una base nueva con el backend indicado."""
import os
from pathlib import Path
import subprocess
import sys

portal = Path(__file__).resolve().parents[2]
backend = Path(sys.argv[1]).resolve()
sys.path.insert(0, str(backend / "tests" / "Pacc.IntegrationTests"))
from escenario_aprobacion import ADMIN, DIRECTOR, OTRO, PRESUPUESTO, USERS, EscenarioAprobacion
from test_resoluciones import decide

origin = "http://localhost:5187"


class Correcciones(EscenarioAprobacion):
    server_config = {"Oidc__Origin": origin}

    def configure(self, realm, passwords):
        super().configure(realm, passwords)
        self.planner = passwords["USER_A"]
        self.foreign = passwords["USER_B"]
        self.reader = passwords[OTRO]
        client = next(c for c in realm["clients"] if c["clientId"] == "pacc-spa")
        client["redirectUris"].append(origin + "/*")
        client["webOrigins"].append(origin)

    def prepare(self, db, issuer):
        super().prepare(db, issuer)
        self.issuer = issuer
        self.request(ADMIN, 200, f"{USERS}/{self.users[OTRO]}/permisos", "PUT", {
            "revisionEsperada": 2, "rol": "planificador", "permisos": ["requerimientos.consultar"]})
        self.cases = {}
        for key, reason in [
            ("AREA", "Aclarar las cantidades por trimestre"),
            ("BUDGET", "Justificar el precio de referencia"),
            ("REJECTED", "Compra fuera del plan"),
            ("CONFLICT", "Precisar la descripción técnica"),
            ("READ", "Verificar la fuente"),
        ]:
            route = self.enviar()
            self.cases["PACC_CASE_" + key] = route.rsplit("/", 1)[1]
            action = route + "/acciones"
            if key == "BUDGET":
                self.request(DIRECTOR, 200, action, "POST", decide("AprobarArea", 3, "Revisado por el área"))
                self.request(PRESUPUESTO, 200, action, "POST", decide("Observar", 4, reason))
            else:
                command = "Rechazar" if key == "REJECTED" else "Observar"
                self.request(DIRECTOR, 200, action, "POST", decide(command, 3, reason))

    def run_portal(self, db):
        env = os.environ | self.cases | {
            "PACC_CORRECCIONES_DEMO": "1", "USER_A": self.planner, "USER_B": self.foreign, "READER": self.reader,
            "VITE_API_BASE_URL": self.base + "/api/v1", "VITE_OIDC_AUTHORITY": self.issuer,
            "VITE_OIDC_CLIENT_ID": "pacc-spa", "NO_PROXY": "localhost,127.0.0.1",
        }
        npm = "npm.cmd" if os.name == "nt" else "npm"
        subprocess.run([npm, "run", "test:oidc", "--", "corrections.spec.ts"], cwd=portal, env=env, check=True)


if __name__ == "__main__":
    case = Correcciones()
    case.ejecutar("026_avisos", case.run_portal)
