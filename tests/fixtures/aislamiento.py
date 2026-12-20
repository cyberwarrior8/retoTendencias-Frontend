"""QA-01-02. Dos sesiones, API, MinIO y auditoría en una sola base desechable."""
from urllib.parse import urlencode
from uuid import uuid4

from portal_compras import PortalCompras, portal
from escenario_aprobacion import A, ADMIN, B, DIRECTOR
from escenario_compras import COMPRAS
from escenario_documentos import AlmacenTemporal, EscenarioDocumentos, intencion
from escenario_ejecucion import CONTEXTO_B, documento
from escenario_operacional import EscenarioOperacional, NORTE, SOLO_B, SUR, TALLER
from escenario_reportes import AUDITOR
from test_area import approve
from test_auditoria import AUDIT
from test_cabeceras import ROUTE, operation
from test_envio import balances, send
from test_exportaciones import Exportaciones, RUTA, TIPOS
from test_lineas import save
from test_operacional import TOTAL, totales

LECTOR_B = "captura-b"


class Aislamiento(PortalCompras, EscenarioOperacional):
    origin = "http://localhost:5206"
    register = EscenarioDocumentos.register
    upload = EscenarioDocumentos.upload
    download = EscenarioDocumentos.download

    def verificar_respuesta(self, status, body):
        if status in (403, 404):
            code, title = {
                403: ("PERMISO_INSUFICIENTE", "La acción requiere otro permiso."),
                404: ("NO_ENCONTRADO", "No se encontró el recurso."),
            }[status]
            self.assertRegex(body["correlationId"], r"\A[0-9a-f]{32}\Z")
            self.assertEqual(body, {"status": status, "code": code, "title": title,
                                    "correlationId": body["correlationId"], "errors": None})
        return body

    def request(self, account, expected, *args, **kwargs):
        body = super().request(account, expected, *args, **kwargs)
        return self.verificar_respuesta(expected, body)

    def binary(self, actor, path, expected, content=None):
        body = EscenarioDocumentos.binary(self, actor, path, expected, content)
        return self.verificar_respuesta(expected, body)

    @property
    def server_config(self):
        return super().server_config | self.storage

    def configure(self, realm, passwords):
        super().configure(realm, passwords)
        self.keys.update({k: passwords[k] for k in (AUDITOR, LECTOR_B)})

    def aprobar_area(self, dept, *lineas):
        if dept != 11:
            return super().aprobar_area(dept, *lineas)
        self.destino = self.request(A, 201, ROUTE, "POST", operation(self.draft))["requerimientoId"]
        ruta = ROUTE + "/" + self.destino
        self.request(A, 200, ruta + "/lineas", "PUT", save(1, *lineas))
        self.request(A, 200, ruta + "/acciones", "POST", send(2))
        orden = approve(motivo="Motivo privado de A")
        self.consulta = AUDIT + "?" + urlencode({"accion": "AprobarArea", "actor": self.subjects[DIRECTOR]})
        self.db.sql("""ALTER TABLE pacc.evento_auditoria ADD CONSTRAINT ensayo_auditoria
                       CHECK (accion <> 'AprobarArea') NOT VALID""")
        try:
            error = self.request(DIRECTOR, 503, ruta + "/acciones", "POST", orden)
            self.assertEqual(error["code"], "AUDITORIA_NO_DISPONIBLE")
            self.assertEqual(self.request(A, 200, ruta + "/cronologia")[-1]["estado"], "en_revision")
            self.assertEqual(self.request(AUDITOR, 200, self.consulta), {"eventos": [], "siguiente": None})
        finally:
            self.db.sql("ALTER TABLE pacc.evento_auditoria DROP CONSTRAINT ensayo_auditoria")
        recibo = self.request(DIRECTOR, 200, ruta + "/acciones", "POST", orden)
        self.assertEqual(self.request(DIRECTOR, 200, ruta + "/acciones", "POST", orden), recibo)
        self.referencia = orden["referenciaOperacion"]
        return self.destino

    def publicar_b(self, db):
        self.cab_b = super().publicar_b(db)
        return self.cab_b

    def adjunto(self, cab, propio, ajeno, contenido):
        self.folder = f"/api/v1/expedientes/{cab['expedienteId']}"
        self.documents = self.folder + "/documentos"
        clave, datos = str(uuid4()), intencion(contenido)
        self.register(clave, datos, 404, ajeno)
        self.register(clave, datos, actor=propio)
        self.upload(datos, contenido, actor=propio)
        self.assertEqual(self.download(clave, 1, actor=propio), contenido)
        self.assertEqual(len(self.request(propio, 200, self.documents)["documentos"]), 1)
        self.request(ajeno, 404, self.documents)
        self.download(clave, 1, 404, ajeno)
        self.historial(cab, 404, ajeno)
        self.registrar(cab, documento(cab, "orden", "OC-CRUZADA", "0.01", "0.01"), 404, ajeno)

    def comparar(self, actor, otro, periodo, cantidad, importes, archivo):
        filtros = {"periodoId": periodo, "corte": archivo.with_suffix(".txt").read_text(encoding="utf-8")}
        informe = self.compras(actor, limite=100, **filtros)
        self.assertEqual((informe["totalFilas"], informe["totales"]), (cantidad, importes))
        self.assertEqual(len(informe["filas"]), cantidad)
        proveedores = {NORTE, SUR, TALLER, None} if actor == AUDITOR else {SOLO_B}
        self.assertEqual({f["proveedor"] for f in informe["filas"]}, proveedores)
        departamentos = {11, 12} if actor == AUDITOR else {22}
        self.assertEqual({f["departamentoId"] for f in informe["filas"]}, departamentos)
        self.compras(otro, 404, **filtros)
        for formato in TIPOS:
            self.request(otro, 404, RUTA + "?" + urlencode(filtros | {"formato": formato}))
            datos = archivo.read_bytes() if formato == "csv" else Exportaciones.descargar(self, actor, formato, filtros)
            if formato == "pdf":
                Exportaciones.pdf(self, datos, informe)
            else:
                Exportaciones.tabla(self, formato, datos, informe)

    def comprobar(self, db):
        self.db = db
        self.muestra(db)
        saldo = balances(db)
        db.sql(CONTEXTO_B + """
            SELECT pacc.asignar_permisos(202,usuario_id,'admin-b',revision,'compras',
                ARRAY['compras.consultar','compras.iniciar','compras.adjuntar'])
                FROM pacc.usuario WHERE tenant_id=202 AND cuenta='planificador-b';
            SELECT pacc.asignar_permisos(202,usuario_id,'admin-b',revision,'auditor',
                ARRAY['auditoria.consultar','reportes.consultar'])
                FROM pacc.usuario WHERE tenant_id=202 AND cuenta='captura-b'""")
        nodo = "/api/v1/organizacion/11"
        antes = self.request(ADMIN, 200, nodo)
        cierre = {"activa": False, "revisionEsperada": antes["revision"]}
        for _ in range(2):
            rechazo = self.request(ADMIN, 409, nodo + "/estado", "PUT", cierre)
            self.assertEqual(rechazo["code"], "NODO_REFERENCIADO")
        self.assertEqual(self.request(ADMIN, 200, nodo), antes)
        self.request(ADMIN, 404, "/api/v1/organizacion/23/estado", "PUT", cierre)
        self.adjunto(self.cabecera_11, COMPRAS, B, b"Acta de A")
        self.adjunto(self.cab_b, B, COMPRAS, b"Acta de B")
        self.request(ADMIN, 403, self.consulta)
        self.assertEqual(self.request(LECTOR_B, 200, self.consulta), {"eventos": [], "siguiente": None})
        [evento] = self.request(AUDITOR, 200, self.consulta)["eventos"]
        self.assertEqual((evento["actor"], evento["clave"], evento["revision"]),
                         (self.subjects[DIRECTOR], self.destino, 4))
        self.assertEqual(evento["anterior"]["valores"]["estado"], "en_revision")
        self.assertEqual(evento["posterior"]["valores"]["estado"], "aprobado_area")
        self.assertNotIn("Motivo privado de A", str(evento))
        self.assertNotIn("ip", evento)
        self.assertTrue(evento["correlacion"])
        registro = db.sql(f"""SELECT a.correlacion FROM pacc.transicion_requerimiento t
            JOIN pacc.evento_auditoria a ON a.tenant_id=t.tenant_id AND a.clave=t.requerimiento_id
                AND a.revision=t.revision AND a.accion=t.accion AND a.sujeto=t.sujeto
            WHERE t.tenant_id=101 AND t.revision=4 AND t.accion='AprobarArea'
                AND t.referencia='{self.referencia}' AND a.ip IS NOT NULL AND a.instante IS NOT NULL""")
        self.assertEqual(registro, evento["correlacion"])
        salida = portal / "test-results" / ("aislamiento-" + uuid4().hex)
        salida.mkdir(parents=True)
        self.browser("isolation.spec.ts", PACC_AISLAMIENTO=1, PACC_FILES=salida, PACC_TARGET=self.destino,
                     PACC_ACTOR=self.subjects[DIRECTOR], PACC_TRACE=evento["correlacion"])
        self.comparar(AUDITOR, LECTOR_B, self.periodo_a, 18, TOTAL, salida / "a.csv")
        self.comparar(LECTOR_B, AUDITOR, self.periodo_b, 4, totales("2.50", "0.00", "2.50", "2.50", "2.50"),
                      salida / "b.csv")
        self.assertEqual(saldo, balances(db))
        print("A y B conciliados. Ocho archivos, dos actas, un evento tras reintentar. Saldos intactos.")


if __name__ == "__main__":
    caso = Aislamiento()
    with AlmacenTemporal().provision() as caso.storage:
        caso.ejecutar("038_operacional", caso.comprobar)
