"""QA-02-04. Un ciclo de compras desde la publicación hasta dos versiones documentales."""
from concurrent.futures import ThreadPoolExecutor
from time import monotonic, sleep
from uuid import uuid4

from portal_compras import PortalCompras
from escenario_aprobacion import ADMIN, B, PRESUPUESTO
from escenario_compras import COMPRAS, PROCESOS, SEGUNDO, compra
from escenario_documentos import AlmacenTemporal, EscenarioDocumentos, intencion
from escenario_ejecucion import DosInstituciones, documento
from test_cabeceras import operation
from test_envio import balances
from test_lineas import PAPER


class Cu050(PortalCompras, DosInstituciones):
    origin = "http://localhost:5204"
    register = EscenarioDocumentos.register
    download = EscenarioDocumentos.download
    binary = EscenarioDocumentos.binary

    @property
    def server_config(self):
        return super().server_config | self.storage

    def check(self, db):
        version, _ = self.publicar_dos()
        line = self.oficina(self.lineas())
        self.assertEqual((version["total"], line["importe"], line["origenes"]), ("50.06", "7.51", 2))
        before = balances(db)
        self.assertNotEqual(line["ejercicioId"], line["anio"])
        self.assertEqual(line["anio"], self.draft["anio"])
        self.abrir_en_paralelo(db, line)
        [file] = self.request(COMPRAS, 200, PROCESOS)
        process, request = file["proceso"], file["solicitud"]
        self.assertEqual(self.request(SEGUNDO, 200, PROCESOS), [file])
        self.assertEqual(self.proceso(process), process)
        self.assertEqual(process["estado"], "iniciado")
        self.assertIn(process["modalidad"], ("DEMO-A", "DEMO-B"))
        for key in ("versionId", "grupoId", "ejercicioId", "anio", "periodoId", "moneda", "importe"):
            self.assertEqual(process[key], line[key])
        self.assertEqual(self.oficina(self.lineas())["procesosActivos"], [process["procesoId"]])
        self.documents = f"/api/v1/expedientes/{process['expedienteId']}/documentos"
        cab = self.historial(request)
        self.assertEqual(cab["anio"], line["anio"])
        self.ejecucion(cab, process)
        actual, old = self.request(COMPRAS, 200, self.documents)["documentos"]
        self.adjuntos(actual, old, request)
        self.conciliar(db, file, cab)
        self.assertEqual(balances(db), before)
        print(f"Institución 101 · V{line['versionId']} grupo {line['grupoId']} · {process['modalidad']} · "
              f"{process['numero']} · expediente {process['expedienteId']} · {request['numero']} · "
              f"registros {[r['registroId'] for r in cab['registros']]} · documento {actual['documentoId']}")
        restored = self.republicar(db, line, process)
        other = self.publicar_b(db)
        self.lector()
        before = balances(db)
        self.aislamiento(cab, other, actual, old)
        self.browser("cu050.spec.ts", PACC_CU050="lectura", PACC_VERSION=restored["versionId"],
                     PACC_GROUP=restored["grupoId"], PACC_PREVIOUS=line["versionId"],
                     PACC_FOLDER=process["expedienteId"], PACC_SC=request["numero"],
                     PACC_YEAR=line["anio"], PACC_OTHER_YEAR=other["anio"], PACC_OTHER_FOLDER=other["expedienteId"])
        self.assertEqual(self.request(COMPRAS, 200, PROCESOS), [file])
        self.assertEqual(self.historial(request), cab)
        self.assertEqual(self.request(PRESUPUESTO, 200, self.documents)["documentos"], [actual, old])
        self.conciliar(db, file, cab)
        self.assertEqual(balances(db), before)
        print("101 · 1 proceso, 2 orígenes, 1 expediente, 1 solicitud, 7 registros, 2 versiones en MinIO.")
        print("202 · OC-1 independiente. Sin referencias cruzadas ni alteración de reservas por ejecutar o adjuntar.")

    def abrir_en_paralelo(self, db, line):
        # La secuencia no se revierte con la transacción. Solo la primera auditoría de solicitud falla.
        db.sql("""CREATE SEQUENCE pacc.ensayo_solicitud;
            ALTER TABLE pacc.evento_auditoria ADD CONSTRAINT ensayo_cu050 CHECK (
                CASE WHEN accion='GenerarSolicitud' THEN nextval('pacc.ensayo_solicitud')>1 ELSE true END
            ) NOT VALID""")
        barrier = f"""BEGIN;
            SELECT FROM pacc.periodo WHERE tenant_id=101 AND periodo_id={line['periodoId']} FOR UPDATE;
            SELECT pg_advisory_xact_lock(5002,4);
            DO $$
            DECLARE hasta timestamptz := clock_timestamp()+interval '45 seconds';
            BEGIN
                LOOP
                    PERFORM pg_stat_clear_snapshot();
                    EXIT WHEN (SELECT count(*) FROM pg_stat_activity WHERE datname=current_database()
                        AND usename='pacc_app' AND wait_event_type='Lock'
                        AND query LIKE '%pacc.iniciar_compra(%')=2;
                    IF clock_timestamp()>hasta THEN RAISE EXCEPTION 'Las dos aperturas no coincidieron'; END IF;
                    PERFORM pg_sleep(0.02);
                END LOOP;
            END $$;
            COMMIT;"""
        with ThreadPoolExecutor(1) as pool:
            lock = pool.submit(db.sql, barrier, "postgres")
            deadline = monotonic() + 8
            while db.sql("""SELECT EXISTS (SELECT FROM pg_locks WHERE locktype='advisory'
                            AND classid=5002 AND objid=4 AND granted)""") != "t":
                if lock.done():
                    lock.result()
                self.assertLess(monotonic(), deadline)
                sleep(0.03)
            self.browser("cu050.spec.ts", PACC_CU050="registro", PACC_VERSION=line["versionId"],
                         PACC_GROUP=line["grupoId"], PACC_YEAR=self.draft["anio"])
            lock.result()
        self.assertEqual(db.sql("SELECT last_value FROM pacc.ensayo_solicitud"), "2")
        db.sql("""ALTER TABLE pacc.evento_auditoria DROP CONSTRAINT ensayo_cu050;
                  DROP SEQUENCE pacc.ensayo_solicitud""")

    def ejecucion(self, cab, process):
        for key in ("expedienteId", "procesoId", "versionId", "grupoId", "moneda", "importe"):
            self.assertEqual(cab[key], process[key])
        rows = cab["registros"]
        self.assertEqual([(r["numero"], r["tipo"], r["importe"], r["cantidad"]) for r in rows], [
            ("OC-1", "orden", "7.51", "1.5000"), ("CT-1", "contrato", "7.51", "1.5000"),
            ("REC-1", "recepcion", "4.00", "0.7500"), ("FAC-1", "factura", "3.00", None),
            ("FAC-2", "factura", "1.00", None), ("P-1", "pago", "2.00", None), ("P-2", "pago", "1.00", None)])
        self.assertEqual([r["origenId"] for r in rows], [None] + [rows[i]["registroId"] for i in (0, 1, 2, 2, 3, 3)])
        self.assertEqual(len({r["referenciaOperacion"] for r in rows}), 7)
        self.assertEqual({rows[i]["usuarioId"] for i in (5, 6)}, {self.users[COMPRAS], self.users[SEGUNDO]})
        for row in rows:
            for key in ("solicitudId", "expedienteId", "moneda"):
                self.assertEqual(row[key], cab[key])

    def adjuntos(self, actual, old, request):
        self.assertEqual(actual["documentoId"], old["documentoId"])
        for row, n, state, detail in ((old, 1, "vencida", "P-1"), (actual, 2, "vigente", "P-1 y P-2")):
            self.assertEqual((row["version"], row["vigencia"], row["estadoCarga"], row["descargable"]),
                             (n, state, "confirmada", True))
            expected = f"{request['numero']} / OC-1 / FAC-1 / {detail}\n".encode()
            self.assertEqual(self.download(row["documentoId"], n), expected)
        # Contar también versiones sin fila en PostgreSQL. El almacén nace vacío para este único ensayo.
        self.almacen.mc("""set -eu
            mc alias set local http://127.0.0.1:9000 pacc-local "$S3_PASSWORD" >/dev/null
            listado="$(mc ls --recursive --versions --json local/pacc-expedientes)"
            n=0
            while IFS= read -r fila; do
                [ -z "$fila" ] || n=$((n+1))
            done <<FIN
$listado
FIN
            [ "$n" -eq 2 ]
            """)

    def conciliar(self, db, file, cab):
        p = file["proceso"]
        self.assertEqual(db.sql("""SELECT count(*) FROM pacc.proceso_compra WHERE tenant_id=101;
            SELECT count(*) FROM pacc.origen_compra WHERE tenant_id=101;
            SELECT count(*) FROM pacc.expediente WHERE tenant_id=101;
            SELECT count(*) FROM pacc.solicitud_compra WHERE tenant_id=101;
            SELECT count(*) FROM pacc.registro_ejecucion WHERE tenant_id=101;
            SELECT count(*) FROM pacc.carga_documento WHERE tenant_id=101;
            SELECT count(*) FROM pacc.evento_auditoria WHERE tenant_id=101 AND accion='IniciarCompra';
            SELECT count(*) FROM pacc.evento_auditoria WHERE tenant_id=101 AND accion='GenerarSolicitud';
            SELECT count(*) FROM pacc.evento_auditoria WHERE tenant_id=101 AND entidad='registro_ejecucion';
            SELECT count(*) FROM pacc.evento_auditoria WHERE tenant_id=101 AND accion='AdjuntarDocumento'"""),
            "1\n2\n1\n1\n7\n2\n1\n1\n7\n2")
        self.assertEqual(db.sql(f"""SELECT count(*) FROM pacc.proceso_compra p
            JOIN pacc.origen_compra o USING (tenant_id,proceso_id,version_id,grupo_id,trimestre)
            JOIN pacc.origen_plan g USING (tenant_id,version_id,grupo_id,requerimiento_id,linea_id,trimestre)
            JOIN pacc.expediente e USING (tenant_id,proceso_id)
            JOIN pacc.solicitud_compra s USING (tenant_id,proceso_id,expediente_id)
            WHERE p.tenant_id=101 AND p.estado='iniciado' AND p.proceso_id={p['procesoId']}
              AND p.version_id={p['versionId']} AND p.grupo_id={p['grupoId']} AND p.revision_publicada=3
              AND e.expediente_id={p['expedienteId']} AND s.solicitud_id={cab['solicitudId']};
            SELECT count(DISTINCT version_objeto) FROM pacc.carga_documento
            WHERE tenant_id=101 AND expediente_id={p['expedienteId']} AND estado='confirmada'"""), "2\n2")

    def republicar(self, db, first, process):
        # El nuevo grupo incorpora un tercer origen. Recuperar el original también conserva el proceso.
        self.aprobar_presupuesto(self.aprobar_area(11, PAPER))
        before = balances(db)
        newer = self.consolidar(self.nueva())["version"]
        self.publicar_version(newer["versionId"])
        merged = self.oficina(self.lineas())
        self.assertEqual((merged["origenes"], merged["importe"]), (3, "12.52"))
        self.assertEqual(self.iniciar(compra(merged), 409)["code"], "PROCESO_ACTIVO")
        self.iniciar(compra(merged, estado="cancelado"), 400)
        payload = operation({"versionActualId": newer["versionId"], "revisionEsperada": 3, "revisionPeriodo": 1,
                             "motivo": "Verificar el origen de la compra en el corte recuperado"})
        restored = self.request(ADMIN, 200, self.versions + f"/{first['versionId']}/recuperar", "POST", payload)
        self.publicar_version(restored["versionId"])
        current = self.oficina(self.lineas())
        self.assertEqual((current["origenes"], current["importe"]), (2, "7.51"))
        for candidate in (merged, current):
            self.assertFalse(candidate["elegible"])
            self.assertEqual(candidate["procesosActivos"], [process["procesoId"]])
        replies = self.solapar(db, compra(first), compra(current, "DEMO-B"))
        self.assertEqual([status for status, _ in replies], [409, 409])
        self.assertCountEqual([error["code"] for _, error in replies], ["VERSION_NO_VIGENTE", "PROCESO_ACTIVO"])
        self.assertEqual(balances(db), before)
        print(f"Publicación V{newer['versionId']} con 3 orígenes y recuperación V{current['versionId']} con 2. "
              "La reapertura simultánea de las dos versiones devolvió 409 y 409.")
        return current

    def aislamiento(self, cab, other, actual, old):
        orden = self.registrar(other, documento(other, "orden", "OC-1", "2.50", "1"), actor=B)
        self.assertNotEqual(orden["registroId"], cab["registros"][0]["registroId"])
        self.registrar(cab, documento(cab, "recepcion", "REC-AJENA", "1.00", "0.1", orden["registroId"]), 404)
        self.historial(cab, 404, B)
        self.request(B, 404, self.documents)
        self.download(actual["documentoId"], 2, 404, B)
        self.register(str(uuid4()), intencion(b"Solo lectura"), 403, PRESUPUESTO)
        self.registrar(cab, documento(cab, "orden", "OC-2", "1.00", "0.10"), 403, PRESUPUESTO)
        self.assertEqual(self.download(old["documentoId"], 1, actor=PRESUPUESTO), self.download(old["documentoId"], 1))


if __name__ == "__main__":
    case = Cu050()
    case.almacen = AlmacenTemporal()
    with case.almacen.provision() as case.storage:
        case.ejecutar("034_documentos", case.check)
