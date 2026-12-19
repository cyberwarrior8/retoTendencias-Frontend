"""FE-07-04. Dos instituciones y coincidencias de instante en un entorno desechable."""
import os
from pathlib import Path
import subprocess
import sys

portal = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(sys.argv[1]).resolve() / "tests" / "Pacc.IntegrationTests"))
from escenario_aprobacion import ADMIN, B, DIRECTOR, OTRO, USERS, EscenarioAprobacion
from test_cabeceras import operation
from test_envio import CONTEXT

origin = "http://localhost:5197"


class Auditoria(EscenarioAprobacion):
    server_config = {"Oidc__Origin": origin}

    def configure(self, realm, passwords):
        super().configure(realm, passwords)
        self.accounts_ui = {"AUDITOR_A": passwords[OTRO], "AUDITOR_B": passwords["USER_B"],
                            "ADMIN_A": passwords["ADMIN_A"]}
        client = next(c for c in realm["clients"] if c["clientId"] == "pacc-spa")
        client["redirectUris"].append(origin + "/*")
        client["webOrigins"].append(origin)

    def prepare(self, db, issuer):
        super().prepare(db, issuer)
        self.issuer = issuer
        self.request(ADMIN, 200, f"{USERS}/{self.users[OTRO]}/permisos", "PUT", {
            "revisionEsperada": 2, "rol": "auditor", "permisos": ["auditoria.consultar"]})
        db.sql(CONTEXT.replace("'101'", "'202'") + """
            SELECT pacc.asignar_permisos(202,usuario_id,'admin-b',revision,'auditor',ARRAY['auditoria.consultar'])
            FROM pacc.usuario WHERE tenant_id=202 AND cuenta='planificador-b'""")
        route = self.enviar()
        receipt = self.request(DIRECTOR, 200, route + "/acciones", "POST", operation({
            "accion": "AprobarArea", "revisionEsperada": 3, "motivo": "Texto reservado"}))
        self.request(ADMIN, 403, "/api/v1/auditoria?accion=AprobarArea")
        self.assertEqual(self.request(B, 200, "/api/v1/auditoria?accion=AprobarArea")["eventos"], [])
        self.accounts_ui.update(AUDIT_TARGET=receipt["requerimientoId"], AUDIT_ACTOR=self.subjects[DIRECTOR])
        db.sql("""
            INSERT INTO pacc.evento_auditoria(tenant_id,sujeto,instante,ip,correlacion,accion,entidad,
                clave,revision,anterior,posterior)
            SELECT 101,'ensayo','2026-03-31 23:59:59.123456-04','127.0.0.1','traza','Empate','prueba',
                'clave-'||g,9007199254740992+g,NULL,'{"revision":1,"fuenteId":null,"correo":"privado@example.invalid",
                 "montoAnual":{"interno":"valor-oculto"}}'::jsonb FROM generate_series(1,5) g;
            INSERT INTO pacc.evento_auditoria(tenant_id,sujeto,instante,ip,correlacion,accion,entidad,
                clave,revision,anterior,posterior) VALUES
            (101,'oculto@example.invalid','2026-04-01 03:59:59.123457Z','127.0.0.1','traza','Privado','prueba',
             'Texto reservado',1,NULL,'{"rol":{"nombre":"reservado"}}'),
            (101,'ensayo','2026-04-01 03:59:59.123457Z','127.0.0.1','traza','Empate','prueba','fin',6,NULL,'{}'),
            (202,'ensayo','2026-04-01 03:59:59.123456Z','127.0.0.1','traza','Empate','prueba','ajeno',7,NULL,
             '{"parametros":"reservado"}')""")

    def run_portal(self, db):
        env = os.environ | self.accounts_ui | {
            "PACC_AUDITORIA_DEMO": "1", "VITE_API_BASE_URL": self.base + "/api/v1",
            "VITE_OIDC_AUTHORITY": self.issuer, "VITE_OIDC_CLIENT_ID": "pacc-spa", "NO_PROXY": "localhost,127.0.0.1",
        }
        npm = "npm.cmd" if os.name == "nt" else "npm"
        subprocess.run([npm, "run", "test:oidc", "--", "audit.spec.ts"], cwd=portal, env=env, check=True)


if __name__ == "__main__":
    case = Auditoria()
    case.ejecutar("028_consulta_auditoria", case.run_portal)
