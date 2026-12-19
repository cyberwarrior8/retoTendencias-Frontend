"""FE-06-03. Historial y recuperación en un MinIO de ensayo aislado."""
import os
from pathlib import Path
import subprocess
import sys
from uuid import uuid4

portal = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(sys.argv[1]).resolve() / "tests/Pacc.IntegrationTests"))
from escenario_aprobacion import ADMIN, B, USERS
from escenario_compras import COMPRAS, SEGUNDO
from escenario_documentos import AlmacenTemporal, EscenarioDocumentos, intencion
from test_envio import balances

origin = "http://localhost:5202"


class Documentos(EscenarioDocumentos):
    def configure(self, realm, passwords):
        super().configure(realm, passwords)
        self.keys = {"WRITER": passwords[COMPRAS], "READER": passwords[SEGUNDO], "USER_B": passwords["USER_B"]}
        client = next(c for c in realm["clients"] if c["clientId"] == "pacc-spa")
        client["redirectUris"].append(origin + "/*")
        client["webOrigins"].append(origin)

    def portal(self, step):
        env = os.environ | self.keys | {
            "DOCUMENT_STEP": str(step), "VITE_API_BASE_URL": self.base + "/api/v1",
            "VITE_OIDC_AUTHORITY": self.issuer, "VITE_OIDC_CLIENT_ID": "pacc-spa",
            "NO_PROXY": "localhost,127.0.0.1", "DOCUMENT_FOLDER": str(self.purchase["expedienteId"]),
        }
        npm = "npm.cmd" if os.name == "nt" else "npm"
        subprocess.run([npm, "run", "test:e2e", "--", "--config", "playwright.documents.config.ts",
                        "--grep", f"paso {step} "], cwd=portal, env=env, check=True)

    def check(self, db):
        before = balances(db)
        for name, extra in ((COMPRAS, ["compras.adjuntar"]), (SEGUNDO, [])):
            route = f"{USERS}/{self.users[name]}"
            revision = self.request(ADMIN, 200, route)["revision"]
            self.request(ADMIN, 200, route + "/permisos", "PUT", {
                "rol": "compras", "permisos": ["compras.consultar", *extra], "revisionEsperada": revision})

        # Fallo después del PUT. El navegador debe confirmar el ID almacenado sin otra transferencia.
        content = b"Recibo"
        data = intencion(content, nombre="Recibo.txt")
        document = str(uuid4())
        self.register(document, data, 403, SEGUNDO)
        self.register(document, data)
        db.sql("ALTER TABLE pacc.evento_auditoria ADD CONSTRAINT fallo CHECK (accion<>'AdjuntarDocumento') NOT VALID")
        try:
            self.assertEqual(self.upload(data, content, 503)["code"], "AUDITORIA_NO_DISPONIBLE")
        finally:
            db.sql("ALTER TABLE pacc.evento_auditoria DROP CONSTRAINT fallo")
        self.assertFalse(self.receipt(data)["descargable"])
        query = f"SELECT version_objeto FROM pacc.carga_documento WHERE documento_id='{document}'"
        saved = db.sql(query)
        self.assertTrue(saved)
        self.portal(1)
        self.assertEqual(db.sql(query), saved)
        self.assertEqual(self.download(document, 1), content)
        pdf, txt, receipt = self.request(COMPRAS, 200, self.documents)["documentos"]
        self.assertEqual((pdf["version"], txt["version"], receipt["version"]), (2, 1, 1))
        self.assertEqual((pdf["vigencia"], txt["vigencia"], receipt["vigencia"]), ("vigente", "vencida", "vigente"))
        self.assertEqual(txt["documentoId"], pdf["documentoId"])
        self.request(B, 404, self.documents)
        self.download(txt["documentoId"], 1, 404, B)
        self.assertEqual(self.download(txt["documentoId"], 1, actor=SEGUNDO), b"Primera version\n")

        self.almacen.remove_version(db, txt["referenciaOperacion"])
        self.download(txt["documentoId"], 1, 409)
        self.assertEqual(self.download(pdf["documentoId"], 2), b"%PDF-1.7\n% Ensayo\n%%EOF\n")
        self.portal(2)

        # La interrupción solo afecta al contenedor generado por este ensayo.
        for n in range(4):
            self.register(str(uuid4()), intencion(b"Ensayo", nombre=f"Anexo {n}.txt"))
        self.almacen.stop()
        self.portal(3)
        self.assertEqual(db.sql("""SELECT estado,count(*) FROM pacc.carga_documento GROUP BY estado ORDER BY estado;
            SELECT count(*) FROM pacc.evento_auditoria WHERE accion='AdjuntarDocumento';
            SELECT count(*) FROM pacc.carga_documento WHERE nombre='Sin recibo.txt' AND estado='incompleta'"""),
            "confirmada|3\nincompleta|1\npendiente|4\n3\n1")
        self.assertEqual(balances(db), before)
        print("Tres versiones confirmadas, una transferencia incompleta y cuatro pendientes. Saldos intactos.")


if __name__ == "__main__":
    case = Documentos()
    case.almacen = AlmacenTemporal()
    with case.almacen.provision() as storage:
        case.server_config = storage | {"Oidc__Origin": origin}
        case.ejecutar("034_documentos", case.check)
