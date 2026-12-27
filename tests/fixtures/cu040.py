"""QA-02-03 · CU-040 con API, portal y base efímera, incluidas las compras de 031 y 033."""
from decimal import Decimal, ROUND_HALF_UP
import os
from pathlib import Path
import subprocess
import sys
from uuid import UUID

portal = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(sys.argv[1]).resolve() / "tests/Pacc.IntegrationTests"))

from escenario_aprobacion import A, ADMIN, B, DIRECTOR, OTRO, PRESUPUESTO
from escenario_compras import COMPRAS, PROCESOS, EscenarioCompras, compra
from escenario_publicacion import aprobar, publicar
from test_cabeceras import ROUTE, operation
from test_consolidacion import Consolidacion
from test_envio import balances
from test_lineas import PAPER
from test_procesos import Procesos

origin = "http://localhost:5199"


class Corte(EscenarioCompras):
    server_config = {"Oidc__Origin": origin, "Planes__PublicacionInterna": "true"}

    def configure(self, realm, passwords):
        super().configure(realm, passwords)
        self.accounts_ui = {"CU040_ADMIN": passwords["ADMIN_A"], "CU040_AUTHORITY": passwords[OTRO]}
        client = next(c for c in realm["clients"] if c["clientId"] == "pacc-spa")
        client["redirectUris"].append(origin + "/*")
        client["webOrigins"].append(origin)

    def prepare(self, db, issuer):
        super().prepare(db, issuer)
        self.issuer = issuer
        self.db = db

    def browser(self, step, recovered=None):
        env = os.environ | self.accounts_ui | {
            "VITE_API_BASE_URL": self.base + "/api/v1", "VITE_OIDC_AUTHORITY": self.issuer,
            "VITE_OIDC_CLIENT_ID": "pacc-spa", "NO_PROXY": "localhost,127.0.0.1",
            "CU040_STEP": str(step), "CU040_LATE": self.late, "CU040_DRAFT": self.draft_id,
            "CU040_FIRST": str(self.first["versionId"]), "CU040_SECOND": str(self.second["versionId"]),
            "CU040_PUBLICATION": self.publication["referenciaOperacion"], "CU040_RECOVERED": str(recovered or ""),
            "CU040_LINES": ",".join(o["lineaId"] for o in self.oficina(self.first["grupos"])["origenes"]),
        }
        npm = "npm.cmd" if os.name == "nt" else "npm"
        subprocess.run([npm, "run", "test:e2e", "--", "--config", "playwright.cu040.config.ts",
                        "--grep", f"paso {step} "], cwd=portal, env=env, check=True)

    def version(self, vid):
        return self.request(ADMIN, 200, f"{self.versions}/{vid}")

    def history(self):
        return self.request(ADMIN, 200, self.versions)["versiones"]

    def first_cut(self):
        self.early, self.other = self.aprobar_dos()
        self.late = self.aprobar_area(11, PAPER)
        self.draft_id = self.request(A, 201, ROUTE, "POST", operation(self.draft))["requerimientoId"]
        # Inyectar únicamente la repetición de entrada. No se modifica ningún detalle aprobado.
        self.db.sql(f"""ALTER VIEW pacc.entradas_consolidacion RENAME TO originales;
            CREATE TABLE pacc.repetida AS SELECT * FROM pacc.originales
                WHERE tenant_id=101 AND requerimiento_id='{UUID(self.early)}' AND trimestre=2;
            CREATE VIEW pacc.entradas_consolidacion WITH (security_invoker=true) AS
                SELECT * FROM pacc.originales UNION ALL SELECT * FROM pacc.repetida;
            UPDATE pacc.repetida SET importe=0.01""")
        data = self.nueva(motivo="Corte base")
        Consolidacion.fallo(self, data, 409, "ORIGEN_CONTRADICTORIO")
        self.assertEqual(self.history(), [])
        self.assertEqual(self.db.sql("""SELECT count(*) FROM pacc.version_plan;
            SELECT count(*) FROM pacc.grupo_plan; SELECT count(*) FROM pacc.origen_plan;
            SELECT count(*) FROM pacc.evento_auditoria WHERE accion='Consolidar'"""), "0\n0\n0\n0")
        self.db.sql("UPDATE pacc.repetida SET importe=15.02")
        # La barrera SQL del backend comprueba con pg_blocking_pids que la tercera aprobación
        # de Presupuesto espera a nuestra consolidación y verifica el estado en_proceso.
        result = Consolidacion.solapar(self, self.db, data, self.late)
        self.db.sql("""DROP TRIGGER pausa ON pacc.version_plan; DROP FUNCTION pacc.pausar_corte();
            DROP VIEW pacc.entradas_consolidacion;
            ALTER VIEW pacc.originales RENAME TO entradas_consolidacion; DROP TABLE pacc.repetida""")
        self.assertEqual(result["estado"], "consolidado")
        self.assertEqual(self.consultar(data), result)
        self.assertEqual(self.consolidar(data), result)
        self.assertEqual(self.consolidar(data | {"motivo": "Otro"}, 409)["code"], "CONFLICTO_IDEMPOTENCIA")
        self.assertEqual(len(self.history()), 1)
        self.first = result["version"]
        self.before = balances(self.db)
        self.assertCountEqual(self.db.sql("""SELECT nivel,coalesce(departamento_id::text,'-'),
                fuente_id IS NOT NULL,disponible,reservado FROM pacc.techo WHERE tenant_id=101""").splitlines(), [
            "INSTITUCIONAL|-|f|429.91|70.09", "DEPARTAMENTAL|11|f|149.94|50.06", "DEPARTAMENTAL|12|f|179.97|20.03",
            "PARTICIPACION|11|f|19.94|50.06", "PARTICIPACION|12|f|9.97|20.03",
            "PROYECTO|-|f|29.91|70.09", "PROYECTO|-|t|29.91|70.09"])
        self.reconcile(self.first, expanded=False)

    def reconcile(self, plan, expanded):
        # Reconstruir desde las revisiones al corte y el catálogo de esa revisión, sin las
        # vistas de consolidación. Contrastar identidad, dimensiones y cada producto trimestral.
        vid = plan["versionId"]
        self.assertEqual((plan["tenantId"], plan["periodoId"], plan["ejercicioId"], plan["criterios"], plan["moneda"]),
                         (101, self.draft["periodoId"], self.draft["ejercicioId"], "DEC-09/v1", "DOP"))
        rows = self.db.sql(f"""SELECT r.departamento_id,i.codigo_unspsc,l.rubro,q.t,i.codigo_unidad,
                i.codigo_auxiliar,e.moneda,r.requerimiento_id,l.linea_id,v.revision,l.codigo_insumo,
                l.revision_insumo,v.proyecto_id,v.fuente_id,q.cantidad,l.precio_unitario,q.importe
            FROM pacc.version_plan p JOIN pacc.ejercicio e USING (tenant_id,ejercicio_id)
            JOIN pacc.requerimiento r USING (tenant_id,ejercicio_id,periodo_id)
            CROSS JOIN LATERAL (SELECT * FROM pacc.revision_requerimiento h
                WHERE (h.tenant_id,h.ejercicio_id,h.requerimiento_id)=(r.tenant_id,r.ejercicio_id,r.requerimiento_id)
                    AND h.instante<=p.corte ORDER BY h.revision DESC LIMIT 1) v
            JOIN pacc.linea_requerimiento l ON (l.tenant_id,l.ejercicio_id,l.requerimiento_id,l.revision)
                =(v.tenant_id,v.ejercicio_id,v.requerimiento_id,v.revision)
            JOIN pacc.insumo i ON (i.tenant_id,i.codigo_insumo,i.revision)=(l.tenant_id,l.codigo_insumo,l.revision_insumo)
            CROSS JOIN LATERAL (VALUES (1,l.cantidad_t1,l.importe_t1),(2,l.cantidad_t2,l.importe_t2),
                (3,l.cantidad_t3,l.importe_t3),(4,l.cantidad_t4,l.importe_t4)) q(t,cantidad,importe)
            WHERE p.tenant_id=101 AND p.version_id={vid} AND v.estado='aprobado_presupuesto' AND q.cantidad>0""")
        eligible = {self.early, self.other}
        excluded = {(self.draft_id, 1, "borrador", 0)}
        if expanded:
            eligible.add(self.late)
            self.assertEqual(plan["duplicados"], [])
        else:
            excluded.add((self.late, 4, "aprobado_area", 1))
            [single] = self.oficina(plan["grupos"], trimestre=2)["origenes"]
            self.assertEqual(plan["duplicados"], [{"requerimientoId": self.early, "lineaId": single["lineaId"],
                                                   "revision": 5, "trimestre": 2, "repeticiones": 1}])
        self.assertCountEqual([(r["requerimiento"], r["revision"], r["estado"], r["lineas"])
                               for r in plan["exclusiones"]], excluded)
        Consolidacion.conciliar(self, plan, eligible, 10 if expanded else 8)
        actual = []
        saved = []
        for group in plan["grupos"]:
            keys = [group[k] for k in ("departamentoId", "codigoUnspsc", "rubro", "trimestre",
                                       "codigoUnidad", "codigoAuxiliar", "moneda")]
            for item in group["origenes"]:
                detail = [item[k] for k in ("requerimientoId", "lineaId", "revision", "codigoInsumo",
                                             "revisionInsumo", "proyectoId", "fuenteId", "cantidad",
                                             "precioUnitario", "importe")]
                amount = Decimal(item["cantidad"]) * Decimal(item["precioUnitario"])
                self.assertEqual(str(amount.quantize(Decimal("0.01"), ROUND_HALF_UP)), item["importe"])
                actual.append("|".join(map(str, keys + detail)))
                saved.append("|".join(map(str, [group["grupoId"], group["importe"], item["requerimientoId"],
                                               item["lineaId"], item["revision"], item["trimestre"], item["importe"]])))
        self.assertCountEqual(actual, rows.splitlines())
        stored = self.db.sql(f"""SELECT g.grupo_id,g.importe,o.requerimiento_id,o.linea_id,o.revision,o.trimestre,o.importe
            FROM pacc.grupo_plan g JOIN pacc.origen_plan o USING (tenant_id,version_id,grupo_id)
            WHERE g.tenant_id=101 AND g.version_id={vid}""")
        self.assertCountEqual(saved, stored.splitlines())
        groups = {(g["departamentoId"], g["rubro"], g["trimestre"], g["codigoUnidad"], g["codigoAuxiliar"]):
                  (g["importe"], len(g["origenes"])) for g in plan["grupos"]}
        self.assertEqual(len(plan["grupos"]), 7)
        self.assertEqual(groups, {
            (11, "Oficina", 1, "RES", "211101"): ("12.52", 3) if expanded else ("7.51", 2),
            (11, "Oficina", 2, "RES", "211101"): ("30.04", 2) if expanded else ("15.02", 1),
            (11, "Oficina", 1, "UND", "211101"): ("2.50", 1),
            (11, "Oficina", 1, "RES", "211102"): ("2.50", 1),
            (11, "Taller", 1, "RES", "211101"): ("2.50", 1),
            (12, "Oficina", 1, "RES", "211101"): ("5.01", 1),
            (12, "Oficina", 2, "RES", "211101"): ("15.02", 1)})
        self.assertEqual(plan["total"], "70.09" if expanded else "50.06")
        print(f"CU-040 · versión {vid} · {plan['corte']} · 7 grupos · {len(actual)} orígenes · {plan['total']} DOP",
              flush=True)

    def publish_first(self):
        vid = self.first["versionId"]
        self.perfil(OTRO, "autoridad")
        self.perfil(DIRECTOR, "auditor")
        self.publicada(404)
        self.assertEqual(self.lineas(), [])
        self.decidir(vid, aprobar(), 403, ADMIN)
        self.decidir(vid, aprobar())
        self.assertEqual(self.lineas(), [])
        # El auxiliar comprueba que las dos decisiones esperan la misma fila antes de soltarla.
        left, right = publicar("Corte de compras"), publicar("Publicación en paralelo")
        (ok, winner), (status, error) = self.compete(self.db, self.acciones(vid), left, right, OTRO)
        self.assertEqual((ok, status, error["code"]), (200, 409, "REVISION_OBSOLETA"))
        won, lost = (left, right) if winner["referenciaOperacion"] == left["referenciaOperacion"] else (right, left)
        self.assertEqual(self.decidir(vid, won), winner)
        self.request(OTRO, 404, self.acciones(vid) + "/" + lost["referenciaOperacion"])
        self.publication = self.publicada()
        self.assertEqual(self.publication["referenciaOperacion"], won["referenciaOperacion"])
        self.assertEqual(self.publication["corte"], self.first["corte"])
        print("ESC-030 · Dos publicaciones solapadas · 200 y 409 · un recibo", flush=True)

    def buy(self):
        line = self.oficina(self.lineas())
        self.assertEqual((line["versionId"], line["corte"], line["importe"], line["origenes"], line["elegible"]),
                         (self.first["versionId"], self.first["corte"], "7.51", 2, True))
        self.process = self.iniciar(compra(line))
        self.assertEqual(self.iniciar(compra(line), 409)["code"], "PROCESO_ACTIVO")
        uid = self.process["procesoId"]
        self.purchase = self.request(COMPRAS, 200, f"{PROCESOS}/{uid}/solicitud", "POST",
                                     operation({"revisionEsperada": self.process["revision"]}))
        self.links_before = Procesos.vinculo(self.db, self.process)
        self.assertEqual(len(self.links_before.splitlines()), 2)
        self.assertEqual(self.lineas(B), [])
        self.request(B, 404, f"{PROCESOS}/{uid}")
        self.check_purchase(self.first)

    def check_purchase(self, current):
        self.assertEqual(Procesos.vinculo(self.db, self.process), self.links_before)
        self.assertEqual(self.request(COMPRAS, 200, PROCESOS), [self.purchase])
        self.assertEqual(self.purchase["proceso"], self.process)
        self.assertTrue(self.purchase["solicitud"]["solicitudId"])
        self.assertEqual(self.process["versionId"], self.first["versionId"])
        rows = self.lineas()
        self.assertEqual(len(rows), 7)
        self.assertEqual({(r["versionId"], r["revisionPublicada"], r["corte"]) for r in rows},
                         {(current["versionId"], 3, current["corte"])})
        line = self.oficina(rows)
        self.assertEqual((line["elegible"], line["bloqueo"], line["procesosActivos"]),
                         (False, "PROCESO_ACTIVO", [self.process["procesoId"]]))
        self.assertEqual(balances(self.db), self.before)

    def flow(self, db):
        self.first_cut()
        self.publish_first()
        self.buy()
        self.second = self.consolidar(self.nueva())["version"]
        self.reconcile(self.second, expanded=True)
        self.assertEqual(self.publicada(), self.publication)
        self.browser(1)

        restored, repeat, second, original = self.history()
        self.assertEqual((original["versionId"], original["publicadaVigente"], original["actual"]),
                         (self.first["versionId"], True, False))
        self.assertEqual(second["versionId"], self.second["versionId"])
        self.assertEqual((restored["recuperadaDe"], restored["estado"], restored["actual"],
                          restored["publicadaVigente"]), (original["versionId"], "consolidado", True, False))
        again = self.version(repeat["versionId"])
        self.reconcile(again, expanded=True)
        self.assertNotEqual(again["referenciaOperacion"], self.second["referenciaOperacion"])
        self.assertEqual(again["grupos"], self.second["grupos"])
        vid = restored["versionId"]
        recovered = self.version(vid)
        self.reconcile(recovered, expanded=False)
        for key in ("corte", "criterios", "grupos", "duplicados", "exclusiones", "total"):
            self.assertEqual(recovered[key], self.first[key])
        self.assertEqual(self.publicada(), self.publication)
        self.check_purchase(self.first)
        self.decidir(vid, publicar(), 403, DIRECTOR)
        self.decidir(vid, publicar(), 403, ADMIN)
        self.assertEqual(self.decidir(vid, publicar(), 409)["code"], "REVISION_OBSOLETA")
        self.assertEqual(self.request(OTRO, 200, self.acciones(vid)), [])
        self.browser(2, vid)

        latest = self.publicada()
        self.assertEqual((latest["versionId"], latest["revision"], latest["total"], latest["corte"]),
                         (vid, 3, "50.06", self.first["corte"]))
        self.assertNotEqual(latest["referenciaOperacion"], self.publication["referenciaOperacion"])
        self.assertEqual(self.decidir(vid, publicar(), 409)["code"], "REVISION_OBSOLETA")
        events = self.request(OTRO, 200, self.acciones(vid))
        self.assertEqual([(e["sujeto"], e["accion"], e["revision"], e["motivo"]) for e in events],
                         [(self.subjects[OTRO], "AprobarVersion", 2, "Procedencia verificada"),
                          (self.subjects[OTRO], "Publicar", 3, "Publicación de ensayo")])
        self.assertEqual(events[-1]["referenciaOperacion"], latest["referenciaOperacion"])
        self.assertEqual(self.request(OTRO, 200, self.acciones(vid) + "/" + latest["referenciaOperacion"]), events[-1])
        self.assertEqual([(v["versionId"], v["revision"], v["actual"], v["publicadaVigente"])
                          for v in self.history()], [(vid, 3, True, True), (repeat["versionId"], 1, False, False),
                                                    (second["versionId"], 1, False, False),
                                                    (original["versionId"], 3, False, False)])
        self.check_purchase(recovered)
        self.assertEqual(self.iniciar(compra(self.oficina(self.lineas())), 409)["code"], "PROCESO_ACTIVO")
        for version in (self.first, self.second, again, recovered):
            self.assertEqual(self.version(version["versionId"]), version)
        self.assertEqual(db.sql("""SELECT count(*) FROM pacc.version_plan;
            SELECT count(*) FROM pacc.grupo_plan; SELECT count(*) FROM pacc.origen_plan;
            SELECT count(*) FROM pacc.recuperacion_plan; SELECT count(*) FROM pacc.decision_plan;
            SELECT count(*) FROM pacc.proceso_compra; SELECT count(*) FROM pacc.expediente;
            SELECT count(*) FROM pacc.solicitud_compra; SELECT count(*) FROM pacc.origen_compra"""),
            "4\n28\n36\n1\n4\n1\n1\n1\n2")
        self.assertEqual(db.sql("""SELECT accion,count(*) FROM pacc.evento_auditoria
            WHERE tenant_id=101 AND entidad='version_plan' GROUP BY accion ORDER BY accion"""),
            "AprobarVersion|2\nConsolidar|3\nPublicar|2\nRecuperar|1")
        self.assertEqual(db.sql("""SET pacc.tenant_id='202';
            SELECT count(*) FROM pacc.version_plan; SELECT count(*) FROM pacc.origen_plan;
            SELECT count(*) FROM pacc.version_publicada; SELECT count(*) FROM pacc.expediente;
            SELECT count(*) FROM pacc.solicitud_compra""", "pacc_app"), "0\n0\n0\n0\n0")
        print(f"Publicaciones {self.publication['referenciaOperacion']} y {latest['referenciaOperacion']} · "
              f"{self.process['numero']} · expediente {self.process['expedienteId']} · {self.purchase['solicitud']['numero']}",
              flush=True)
        print("ESC-029 · Cuatro versiones, ocho eventos, una compra de 7.51 y dos orígenes conservados. Saldos intactos.")


if __name__ == "__main__":
    case = Corte()
    case.ejecutar("027_consolidacion", case.flow)
