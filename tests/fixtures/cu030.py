"""QA-02-02. CU-030 en el portal con comprobación directa de cronologías y movimientos."""
import os
from pathlib import Path
import socket
import subprocess
import sys
from uuid import UUID

portal = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(sys.argv[1]).resolve() / "tests/Pacc.IntegrationTests"))
from escenario_aprobacion import A, ADMIN, AJENO, B, DIRECTOR, OTRO, PRESUPUESTO, USERS, EscenarioAprobacion
from test_area import NEXT, approve
from test_avisos import NOTICES, wait_for
from test_envio import QUEUE, balances, send
from test_resoluciones import QUEUE as CORRECTIONS, decide

origin = "http://localhost:5199"


class Revision(EscenarioAprobacion):
    def configure(self, realm, passwords):
        super().configure(realm, passwords)
        realm["accessTokenLifespan"] = 420
        self.accounts_ui = {"CU030_AREA": passwords[DIRECTOR], "CU030_FOREIGN": passwords[AJENO],
                            "CU030_PLANNER": passwords["USER_A"], "CU030_BUDGET": passwords[PRESUPUESTO],
                            "CU030_SECOND": passwords[OTRO]}
        client = next(c for c in realm["clients"] if c["clientId"] == "pacc-spa")
        client["redirectUris"].append(origin + "/*")
        client["webOrigins"].append(origin)

    def prepare(self, db, issuer):
        super().prepare(db, issuer)
        self.issuer = issuer
        self.db = db
        self.subjects[A] = self.request(A, 200, "/api/v1/sesion")["sujeto"]
        self.request(ADMIN, 200, f"{USERS}/{self.users[OTRO]}/permisos", "PUT", {
            "rol": "presupuesto", "revisionEsperada": 2, "permisos": self.grants["presupuesto"]})

    def portal(self, step):
        env = os.environ | self.accounts_ui | {
            "CU030_CASE": self.rid, "CU030_REJECT": self.rejected.rsplit("/", 1)[1],
            "CU030_PLANNER_ID": self.subjects[A], "CU030_AREA_ID": self.subjects[DIRECTOR],
            "CU030_BUDGET_ID": self.subjects[PRESUPUESTO], "CU030_STEP": str(step),
            "VITE_OIDC_AUTHORITY": self.issuer, "VITE_OIDC_CLIENT_ID": "pacc-spa",
            "VITE_API_BASE_URL": self.base + "/api/v1", "NO_PROXY": "localhost,127.0.0.1",
        }
        npm = "npm.cmd" if os.name == "nt" else "npm"
        subprocess.run([npm, "run", "test:e2e", "--", "--config", "playwright.cu030.config.ts",
                        "--grep", f"paso {step} "], cwd=portal, env=env, check=True)

    def reconcile(self, version):
        events = self.request(A, 200, self.route + "/cronologia")
        self.assertEqual(len(events), version)
        # El motivo y la autoría de cada acción permanecen en su propia revisión.
        expected = [
            ("Crear", "borrador", A, None),
            ("GuardarLineas", "borrador", A, None),
            ("EnviarRevision", "en_revision", A, None),
            ("Observar", "observado", DIRECTOR, "Revisar precio unitario"),
            ("GuardarLineas", "observado", A, None),
            ("Corregir", "corregido", A, "Precio ajustado a 8.00"),
            ("EnviarRevision", "en_revision", A, "Solicito nueva revisión"),
            ("AprobarArea", "aprobado_area", DIRECTOR, "Conforme al ajuste"),
            ("AprobarPresupuesto", "aprobado_presupuesto", PRESUPUESTO, "Reserva de 16.00"),
        ]
        rows = self.db.sql(f"""SELECT v.revision,v.estado,v.sujeto,coalesce(t.accion,''),coalesce(t.motivo,'')
            FROM pacc.revision_requerimiento v LEFT JOIN pacc.transicion_requerimiento t
            USING (tenant_id,ejercicio_id,requerimiento_id,revision,sujeto)
            WHERE v.tenant_id=101 AND v.requerimiento_id='{self.rid}' ORDER BY v.revision""").splitlines()
        self.assertEqual(len(rows), version)
        amounts = self.db.sql(f"""SELECT revision,importe_t1,importe_t2,importe_t3,importe_t4,importe_anual
            FROM pacc.linea_requerimiento WHERE tenant_id=101 AND requerimiento_id='{self.rid}'
            ORDER BY revision""").splitlines()
        self.assertEqual(amounts, [f"{i}|" + ("5.01|15.02|0.00|0.00|20.03" if i < 5 else
                                "4.00|12.00|0.00|0.00|16.00") for i in range(2, version + 1)])
        previous = None
        for i, (action, state, who, note) in enumerate(expected[:version], 1):
            event = events[i - 1]
            self.assertEqual(event["ubicacion"], "Línea 1" if action == "Observar" else None)
            self.assertEqual((event["revision"], event["estadoAnterior"], event["estado"], event["accion"],
                              event["autor"], event["motivo"]), (i, previous, state, action, self.subjects[who], note))
            transition = "" if action in ("Crear", "GuardarLineas") else action
            self.assertEqual(rows[i - 1], f"{i}|{state}|{self.subjects[who]}|{transition}|{note or ''}")
            previous = state
        for actor, queue, active in [(DIRECTOR, QUEUE, "en_revision"), (A, CORRECTIONS, "observado"),
                                     (PRESUPUESTO, NEXT, "aprobado_area"), (OTRO, NEXT, "aprobado_area")]:
            actual = [(r["revisionActual"], r["estado"]) for r in self.request(actor, 200, queue)
                      if r["requerimientoId"] == self.rid]
            self.assertEqual(actual, [(version, previous)] if previous == active else [])
        if version < 9:
            self.assertEqual(balances(self.db), self.before)
        print(f"CU-030 · revisión {version} · {previous} · historial, autoría y bandejas verificados", flush=True)

    def reservation(self):
        reference = str(UUID(self.db.sql(f"""SELECT referencia FROM pacc.transicion_requerimiento
            WHERE tenant_id=101 AND requerimiento_id='{self.rid}' AND revision=9""")))
        path = self.route + "/acciones"
        receipt = self.request(PRESUPUESTO, 200, path + "/" + reference)
        self.assertEqual((receipt["revisionActual"], receipt["estado"], receipt["montoAnual"]),
                         (9, "aprobado_presupuesto", "16.00"))
        before = balances(self.db)
        repeated = {"referenciaOperacion": reference, "accion": "AprobarPresupuesto",
                    "revisionEsperada": "8", "motivo": "Reserva de 16.00"}
        self.assertEqual(self.request(PRESUPUESTO, 200, path, "POST", repeated), receipt)
        self.assertEqual(self.request(PRESUPUESTO, 409, path, "POST", repeated | {"motivo": "Otro"})["code"],
                         "CONFLICTO_IDEMPOTENCIA")
        self.assertEqual(balances(self.db), before)
        self.assertEqual(self.db.sql(f"""SELECT count(*) FROM pacc.operacion_presupuestaria o
            JOIN pacc.transicion_requerimiento t USING (tenant_id,ejercicio_id,requerimiento_id,sujeto)
            JOIN pacc.evento_auditoria e ON e.tenant_id=t.tenant_id AND e.clave=t.requerimiento_id
                AND e.revision=t.revision AND e.accion=t.accion AND e.sujeto=t.sujeto
            WHERE t.tenant_id=101 AND t.requerimiento_id='{self.rid}' AND t.accion='AprobarPresupuesto'
                AND o.referencia_operacion=t.referencia::text AND t.referencia='{reference}'
                AND t.revision=9 AND o.revision_requerimiento=8 AND o.monto=16 AND t.monto=16 AND o.moneda='DOP'
                AND e.anterior->>'estado'='aprobado_area' AND e.posterior->>'estado'='aprobado_presupuesto'"""), "1")
        self.assertEqual(self.db.sql("""SELECT count(*) FROM pacc.operacion_presupuestaria;
            SELECT count(*) FROM pacc.movimiento_presupuestario;
            SELECT count(DISTINCT m.techo_id) FROM pacc.movimiento_presupuestario m
            JOIN pacc.techo t USING (tenant_id,ejercicio_id,techo_id)
            WHERE t.tenant_id=101 AND m.tipo='RESERVA' AND m.importe=-16 AND m.saldo_resultante=t.disponible
                AND m.revision_techo=t.revision AND t.reservado=16;
            SELECT string_agg(disponible::text,',' ORDER BY monto DESC) FROM pacc.techo WHERE tenant_id=101"""),
            "1\n5\n5\n484.00,184.00,84.00,84.00,4.03")
        print("Una reserva de 16.00 DOP · cinco techos · saldos 484.00, 184.00, 84.00, 84.00, 4.03", flush=True)

    def notification(self):
        # ESC-042. La entrega se agota en un puerto aislado sin servidor SMTP.
        self.db.sql(f"SELECT pacc.publicar_aviso(101,{self.draft['ejercicioId']},'{self.rid}',9)")
        [notice] = [entry for entry in self.request(A, 200, NOTICES)["avisos"]
                    if entry["requerimientoId"] == self.rid and entry["revision"] == 9]
        self.assertEqual(notice["accion"], "AprobarPresupuesto")
        target = NOTICES + "/" + str(notice["id"])
        self.request(AJENO, 404, target)
        self.request(B, 404, target)

        def exhausted():
            result = self.request(A, 200, target)
            return result if result["estadoCorreo"] == "agotado" else None

        final = wait_for(exhausted, timeout=90)
        self.assertEqual(final["intentos"], 3)
        self.assertEqual(self.request(A, 200, final["enlace"])[-1]["estado"], "aprobado_presupuesto")
        self.assertEqual(self.db.sql(f"""SELECT count(*) FROM pacc.aviso
            WHERE tenant_id=101 AND requerimiento_id='{self.rid}' AND revision=9;
            SELECT string_agg(resultado,',' ORDER BY numero) FROM pacc.intento_correo
            WHERE tenant_id=101 AND aviso_id={int(notice["id"])} AND causa='SMTP_NO_DISPONIBLE'"""),
            "1\nfallido,fallido,agotado")
        print("ESC-042 · un aviso interno · correo fallido, fallido, agotado", flush=True)

    def flow(self, db):
        self.before = balances(db)
        self.route = self.enviar()
        self.rid = str(UUID(self.route.rsplit("/", 1)[1]))
        self.rejected = self.enviar()
        path = self.route + "/acciones"
        self.request(AJENO, 404, self.route + "/detalle-revision")
        self.request(AJENO, 404, path, "POST", approve())
        self.request(B, 404, self.route + "/cronologia")
        self.assertEqual(self.request(DIRECTOR, 422, path, "POST", decide("Observar", 3, " "))["code"],
                         "MOTIVO_REQUERIDO")
        self.reconcile(3)

        self.portal("area")
        self.reconcile(3)
        self.portal(1)
        self.assertEqual(self.request(A, 409, path, "POST", send(4))["code"], "TRANSICION_NO_DISPONIBLE")
        self.assertEqual(self.request(A, 422, path, "POST", decide("Corregir", 4))["code"], "MOTIVO_REQUERIDO")
        self.request(A, 409, self.rejected + "/acciones", "POST", send(4))
        self.reconcile(4)

        self.portal(2)
        self.reconcile(8)
        self.portal("presupuesto")
        self.reconcile(8)
        self.portal(3)
        self.notification()
        self.reservation()
        self.reconcile(9)
        events = self.request(A, 200, self.rejected + "/cronologia")
        self.assertEqual((len(events), events[-1]["estado"], events[-1]["autor"], events[-1]["motivo"]),
                         (4, "rechazado", self.subjects[DIRECTOR], "Fuera del programa"))


if __name__ == "__main__":
    case = Revision()
    with socket.socket() as unavailable:
        unavailable.bind(("127.0.0.1", 0))
        case.server_config = {"Oidc__Origin": origin, "Avisos__Instituciones__0": "101",
                              "Avisos__Puerto": str(unavailable.getsockname()[1])}
        case.ejecutar("026_avisos", case.flow)
