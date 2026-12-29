"""FE-05-02. Ensayo desechable con la API, Keycloak, PostgreSQL y el portal."""
import argparse
import os
from pathlib import Path
import subprocess
import sys

portal = Path(__file__).resolve().parents[1]


def run(backend):
    sys.path.insert(0, str(backend / "tests/Pacc.IntegrationTests"))
    from escenario_aprobacion import (A, ADMIN, AJENO, DIRECTOR, OTRO, PRESUPUESTO, USERS, EscenarioAprobacion)
    from test_area import approve
    from test_envio import QUEUE
    origin = "http://localhost:5215"

    class Bandejas(EscenarioAprobacion):
        def configure(self, realm, passwords):
            super().configure(realm, passwords)
            realm["accessTokenLifespan"] = 420
            client = next(c for c in realm["clients"] if c["clientId"] == "pacc-spa")
            client["redirectUris"].append(origin + "/*")
            client["webOrigins"].append(origin)
            self.keys = {"USER_B": passwords["USER_B"], "AREA_DEMO": passwords[DIRECTOR], "AREA_12_DEMO": passwords[AJENO],
                         "BUDGET_DEMO": passwords[PRESUPUESTO], "SECOND_DEMO": passwords[OTRO]}

        def prepare(self, db, issuer):
            super().prepare(db, issuer)
            self.issuer = issuer
            self.request(ADMIN, 200, f"{USERS}/{self.users[OTRO]}/permisos", "PUT", {
                "rol": "presupuesto", "revisionEsperada": 2, "permisos": self.grants["presupuesto"]})

        def exercise(self, db):
            routes = [self.enviar() for _ in range(5)]
            self.assertEqual(self.request(AJENO, 200, QUEUE), [])
            self.request(AJENO, 404, routes[0] + "/detalle-revision")
            self.request(AJENO, 404, routes[0] + "/acciones", "POST", approve())
            env = os.environ | self.keys | {
                "VITE_OIDC_AUTHORITY": self.issuer, "VITE_OIDC_CLIENT_ID": "pacc-spa",
                "VITE_API_BASE_URL": self.base + "/api/v1", "NO_PROXY": "localhost,127.0.0.1",
                "PACC_APPROVAL_IDS": ",".join(r.rsplit("/", 1)[-1] for r in routes),
            }
            npm = "npm.cmd" if os.name == "nt" else "npm"
            subprocess.run([npm, "run", "test:oidc", "--", "approvals.spec.ts"], env=env, cwd=portal, check=True)
            for route, state, reason, actor, revision in zip(routes,
                ["aprobado_presupuesto", "observado", "rechazado", "observado", "rechazado"],
                ["Monto conforme", "Aclare la cantidad", "Financiamiento incompatible",
                 "Revise el material", "Fuera del programa"],
                [PRESUPUESTO, PRESUPUESTO, PRESUPUESTO, DIRECTOR, DIRECTOR], [5, 5, 5, 4, 4], strict=True):
                events = self.request(A, 200, route + "/cronologia")
                last = events[-1]
                place = "Línea 1, cantidad del T3" if actor == PRESUPUESTO else "Cabecera"
                self.assertEqual(last["ubicacion"], place if state == "observado" else None)
                self.assertEqual((len(events), last["estado"], last["motivo"], last["autor"]),
                                 (revision, state, reason, self.subjects[actor]))
            self.assertEqual(db.sql("""SELECT (SELECT count(*) FROM pacc.operacion_presupuestaria),
                (SELECT count(*) FROM pacc.movimiento_presupuestario WHERE importe=-20.03),
                (SELECT count(*) FROM pacc.evento_auditoria WHERE accion='AprobarPresupuesto'),
                (SELECT disponible FROM pacc.techo WHERE fuente_id IS NOT NULL AND tenant_id=101)"""),
                "1|5|1|0.00")
            print("Cinco cronologías verificadas. Una reserva de 20.03 DOP, cinco movimientos, una aprobación auditada.")

    case = Bandejas()
    case.server_config = {"Oidc__Origin": origin}
    case.ejecutar("026_avisos", case.exercise)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("backend", type=Path)
    run(parser.parse_args().backend.resolve())
