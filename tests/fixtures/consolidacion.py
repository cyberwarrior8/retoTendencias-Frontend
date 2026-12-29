"""FE-05-03. Dos aprobaciones, coincidencias legítimas y una repetición en una base desechable."""
import os
from pathlib import Path
import shutil
import subprocess
import sys

FRONT = Path(__file__).resolve().parents[2]
BACK = Path(sys.argv[1]).resolve(strict=True)
sys.path.insert(0, str(BACK / "tests/Pacc.IntegrationTests"))
from escenario_consolidacion import (A, DIRECTOR, PAPER, PRESUPUESTO, ROUTE, EscenarioConsolidacion,
                                    approve, decision, save, send)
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
        if self.anticipado:
            # Ejercicio siguiente con captura en el año corriente, sin modificar el ejercicio vigente.
            db.sql("""DO $$
              DECLARE
                y integer := extract(year FROM now() AT TIME ZONE 'America/Santo_Domingo');
                e bigint;
              BEGIN
                INSERT INTO pacc.ejercicio(tenant_id,anio,moneda) VALUES (101,y+1,'DOP')
                    ON CONFLICT (tenant_id,anio) DO NOTHING;
                SELECT ejercicio_id INTO STRICT e FROM pacc.ejercicio WHERE tenant_id=101 AND anio=y+1;
                INSERT INTO pacc.periodo(tenant_id,ejercicio_id,desde,hasta,estado)
                    VALUES (101,e,make_date(y,1,1),make_date(y,12,31),'abierto');
                INSERT INTO pacc.proyecto(tenant_id,ejercicio_id,codigo,nombre)
                    VALUES (101,e,'DEMO-P','Equipamiento de oficinas');
                INSERT INTO pacc.fuente(tenant_id,ejercicio_id,codigo,nombre)
                    VALUES (101,e,'DEMO-F','Recursos propios');
              END $$;""")
            db.sql((BACK / "tests/Fixtures/reparto.sql").read_text(encoding="utf8"))
        super().prepare(db, issuer)

    def runTest(self):
        self.server_config = {"Oidc__Origin": ORIGIN}
        self.anticipado = "--lectura" in sys.argv
        if self.anticipado:
            self.fixtures_iniciales = ()
            self.distribuir = False
        self.ejecutar("027_consolidacion", self.lectura if self.anticipado else self.probar)

    def lectura(self, db):
        self.assertEqual(str(self.draft["anio"]), db.sql(
            "SELECT extract(year FROM desde)::int+1 FROM pacc.periodo WHERE tenant_id=101"))
        # La misma línea pasa de cuatro a tres resmas antes de las dos aprobaciones.
        line = PAPER | {"cantidadT1": "0", "cantidadT2": "4", "precioUnitario": "12.50"}
        rid = self.request(A, 201, ROUTE, "POST", operation(self.draft))["requerimientoId"]
        route = ROUTE + "/" + rid
        initial = self.request(A, 200, route + "/lineas", "PUT", save(1, line))
        self.assertEqual(initial["montoAnual"], "50.00")
        origin = initial["lineas"][0]["lineaId"]
        revised = line | {"lineaId": origin, "cantidadT2": "3"}
        corrected = self.request(A, 200, route + "/lineas", "PUT", save(2, revised))
        self.assertEqual(corrected["montoAnual"], "37.50")
        self.request(A, 200, route + "/acciones", "POST", send(3))
        self.request(DIRECTOR, 200, route + "/acciones", "POST", approve(4))
        approved = self.request(PRESUPUESTO, 200, route + "/acciones", "POST", decision(5))
        self.assertEqual(approved["montoAnual"], "37.50")
        pending = self.request(A, 201, ROUTE, "POST", operation(self.draft))["requerimientoId"]
        draft = self.request(A, 200, ROUTE + "/" + pending + "/lineas", "PUT", save(1, line | {"cantidadT2": "72"}))
        self.assertEqual(draft["montoAnual"], "900.00")
        self.browser("lectura-plan.spec.ts", PACC_LECTURA_APROBADA=rid, PACC_LECTURA_BORRADOR=pending,
                     PACC_LECTURA_LINEA=origin, PACC_LECTURA_ANIO=str(self.draft["anio"]))
        self.assertEqual(db.sql("SELECT count(*),sum(total) FROM pacc.version_plan"), "1|37.50")

    def probar(self, db):
        first, _ = self.aprobar_dos()
        self.request(A, 201, ROUTE, "POST", operation(self.draft))
        # Misma simulación de ESC-027 que en BE-05-01. Solo en la base efímera del ensayo.
        db.sql(f"""ALTER VIEW pacc.entradas_consolidacion RENAME TO entradas_originales;
          CREATE TABLE pacc.repeticion AS SELECT * FROM pacc.entradas_originales
              WHERE requerimiento_id='{first}' AND trimestre=2;
          CREATE VIEW pacc.entradas_consolidacion WITH (security_invoker=true) AS
            SELECT * FROM pacc.entradas_originales UNION ALL SELECT * FROM pacc.repeticion;""")
        self.browser("consolidation.spec.ts")
        self.assertEqual(db.sql("SELECT count(*),sum(total) FROM pacc.version_plan"), "1|50.06")

    def browser(self, spec, **extra):
        env = dict(os.environ, PACC_CONSOLIDACION_DEMO="1", VITE_API_BASE_URL=self.base + "/api/v1",
                   VITE_OIDC_AUTHORITY=self.issuer, ADMIN_A=self.passwords["ADMIN_A"],
                   USER_A=self.passwords["USER_A"], **extra)
        subprocess.run([shutil.which("node"), "node_modules/@playwright/test/cli.js", "test",
                        "--config", "playwright.oidc.config.ts", spec],
                       check=True, cwd=FRONT, env=env)


if __name__ == "__main__":
    dev.prepare()
    Ensayo().debug()
