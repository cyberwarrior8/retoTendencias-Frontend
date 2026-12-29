"""GAP-08 · Repetir el caso en una institución nueva y servicios efímeros."""
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from decimal import Decimal
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import tempfile
import time
from urllib.request import Request

from portal_compras import portal
from escenario_aprobacion import A, ADMIN, DIRECTOR, OTRO, PRESUPUESTO
from escenario_compras import COMPRAS, MODALIDADES, PROCESOS, compra
from escenario_ejecucion import EscenarioEjecucion, documento, ruta
from local_db import database
from test_aprobacion_presupuesto import decision
from test_area import approve
from test_exportaciones import Exportaciones, TIPOS
from test_operacional import totales
from test_resoluciones import decide
from test_cabeceras import OPTIONS, ROOT, ROUTE, operation
from test_envio import send
from test_lineas import PAPER, save
from test_oidc import dev, keycloak, server, sign_in, sync_playwright
from test_usuarios import mailpit, read
import recorrido_ui as ui

ORIGIN = "http://localhost:5210"
ROLES = {DIRECTOR: "director", A: "planificador", PRESUPUESTO: "presupuesto",
         OTRO: "autoridad", COMPRAS: "compras"}


@contextmanager
def frontend(api, issuer):
    with socket.socket() as probe:
        if probe.connect_ex(("localhost", 5210)) == 0:
            raise RuntimeError("Puerto del ensayo ocupado")
    env = os.environ | {"VITE_API_BASE_URL": api + "/api/v1", "VITE_OIDC_AUTHORITY": issuer,
                        "VITE_OIDC_CLIENT_ID": "pacc-spa"}
    with subprocess.Popen(["node", "node_modules/vite/bin/vite.js", "--bypass-lock", "--host", "localhost",
                           "--strictPort", "--port", "5210"], cwd=portal, env=env) as service:
        try:
            for _ in range(100):
                if service.poll() is not None:
                    raise RuntimeError("No se inició el portal")
                try:
                    with dev.HTTP.open(ORIGIN, timeout=1):
                        break
                except OSError:
                    time.sleep(.2)
            else:
                raise RuntimeError("El portal no responde")
            yield
        finally:
            if service.poll() is None:
                service.terminate()


def configure(realm):
    realm["accessTokenLifespan"] = 600
    client = next(c for c in realm["clients"] if c["clientId"] == "pacc-spa")
    client["redirectUris"].append(ORIGIN + "/*")
    client["webOrigins"].append(ORIGIN)


def other_institutions(db):
    """Comparar todas las particiones de A y B, incluida su vista de institución."""
    return db.sql(r"""SELECT format($query$
            SELECT %L, count(*),
                encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t))::text,
                    '[]'), 'UTF8')), 'hex')
            FROM %I.%I t$query$, n.nspname || '.' || c.relname, n.nspname, c.relname)
        FROM pg_namespace n JOIN pg_class c ON c.relnamespace=n.oid
        WHERE n.nspname IN ('institucion_101','institucion_202') AND c.relkind IN ('r','v')
        ORDER BY n.nspname,c.relname
        \gexec""").splitlines()


class Recorrido(EscenarioEjecucion):
    def run_local(self, anticipado=False):
        self.anticipado = anticipado
        keys = {k: secrets.token_hex(24) for k in ("USER_A", "USER_B", "ADMIN_A", "PLATFORM", "OIDC_USERS")}
        with tempfile.TemporaryDirectory(dir=dev.LOCAL) as tmp, database() as db, mailpit() as (network, mailbox):
            folder = Path(tmp)
            with keycloak(folder, keys, configure, network) as issuer, sync_playwright() as pw:
                browser = pw.chromium.launch(channel=os.getenv("PACC_BROWSER") or None)
                directory = json.loads((ROOT / "tests/Fixtures/membresias.json").read_text(encoding="utf-8"))
                directory["emisor"] = issuer
                grants = folder / "membresias.json"
                grants.write_text(json.dumps(directory))
                config = {"Oidc__Issuer": issuer, "Oidc__Audience": "pacc-api", "Oidc__ClientId": "pacc-spa",
                          "Oidc__Origin": ORIGIN, "Oidc__UsersSecret": keys["OIDC_USERS"],
                          "ConnectionStrings__Pacc": db.connection_string, "Oidc__MembershipsPath": str(grants),
                          "Planes__PublicacionInterna": "true", "NO_PROXY": "localhost,127.0.0.1"}
                with server("Development", config) as self.base, frontend(self.base, issuer):
                    original = other_institutions(db)
                    for tenant in (101, 202):
                        self.assertTrue(any(line.startswith(f"institucion_{tenant}.institucion|1|")
                                            for line in original))
                    self.setup(browser, issuer, mailbox, keys, db)
                    self.check(db, browser, issuer)
                    if not self.anticipado:
                        ui.panel(ui.login(browser, ORIGIN, issuer, "panel", *self.authority))
                    self.assertEqual(other_institutions(db), original)
                    print("Instituciones 101 y 202 sin cambios en", len(original), "tablas y vistas")
                browser.close()

    def setup(self, browser, issuer, mailbox, keys, db):
        today = datetime.now(timezone(timedelta(hours=-4))).date()
        year = str(today.year)
        platform = ui.login(browser, ORIGIN, issuer, "instituciones", "plataforma", keys["PLATFORM"])
        self.tenant = ui.institution(platform, year)
        self.assertNotIn(self.tenant, (101, 202))
        self.assertEqual(db.sql(f"SELECT count(*) FROM pacc.ejercicio WHERE tenant_id={self.tenant}"), "1")
        for table in ("usuario", "organizacion", "periodo", "insumo", "techo", "modalidad_compra"):
            self.assertEqual(db.sql(f"SELECT count(*) FROM pacc.{table} WHERE tenant_id={self.tenant}"), "0", table)
        address = "administracion-gap08@example.invalid"
        temporary = ui.first_admin(platform, address)
        platform.close()
        self.subjects = {}
        print("Institución", self.tenant, "ejercicio", year)
        personal = secrets.token_hex(24)
        self.tokens = {ADMIN: sign_in(browser, issuer, address, temporary, new_password=personal)["access_token"]}
        self.session(ADMIN, "administrador")
        page = ui.login(browser, ORIGIN, issuer, "organizacion", address, personal)
        direction = ui.node(page, "direccion")
        department = ui.node(page, "departamento", direction)
        unit = ui.node(page, "unidad", department)
        print("Estructura", direction, department, unit)
        page.goto(ORIGIN + "/#usuarios")
        self.users = {}
        for actor, role in ROLES.items():
            email = role + "@example.invalid"
            self.users[actor], temporary = ui.create_user(page, role, email, department)
            password = secrets.token_hex(24)
            self.tokens[actor] = sign_in(browser, issuer, email, temporary, new_password=password)["access_token"]
            self.session(actor, role)
            if actor == A:
                self.planner = (email, password)
            if actor == OTRO:
                self.authority = (email, password)
            print("Alta y permisos", role)
        self.assertEqual(read(mailbox + "/api/v1/messages")["total"], 0)
        page.goto(ORIGIN + "/#organizacion")
        self.area = ui.node(page, "area", unit, self.users[DIRECTOR])
        self.department = int(department)
        page.goto(ORIGIN + "/#catalogo")
        ui.catalog(page)
        print("Catálogo confirmado")
        if self.anticipado:
            page.goto(ORIGIN + "/#instituciones")
            self.next_id = ui.prepare(page, today.year)
        page.goto(ORIGIN + "/#techos")
        if self.anticipado:
            ui.combo(page, "Ejercicio fiscal").select_option(str(self.next_id))
        ui.budget(page, department)
        print("Clasificadores y techos confirmados")
        page.goto(ORIGIN + "/#periodos")
        if self.anticipado:
            ui.combo(page, "Ejercicio fiscal").select_option(label=year + " DOP")
        ui.period(page, year)
        if self.anticipado:
            ui.advance_window(page, self.next_id, today)
        print("Periodo abierto")
        page.close()

    def session(self, account, role):
        req = Request(self.base + "/api/v1/sesion", headers={"Authorization": "Bearer " + self.tokens[account],
                                                            "X-Pacc-Entrada": "institucion.GAP08"})
        with dev.HTTP.open(req, timeout=10) as res:
            session = json.load(res)
        self.assertEqual((session["tenantId"], session["rol"]), (self.tenant, role))
        self.subjects[account] = session["sujeto"]

    def check(self, db, browser, issuer):
        # Los dos catálogos de control ya contienen INS-0001 con precios distintos.
        # Buscar en la misma fecha evita confundir la separación institucional con la vigencia.
        self.assertEqual(db.sql("""SELECT tenant_id,precio_referencia::numeric(18,2) FROM pacc.insumo
            WHERE tenant_id IN (101,202) AND codigo_insumo='INS-0001' AND vigente_desde<='2027-01-01'
            ORDER BY tenant_id"""), "101|12.50\n202|30.00")
        catalog = "/api/v1/catalogo/insumos"
        foreign = self.request(A, 200, catalog + "?fecha=2027-01-01&codigo=INS-0001")
        self.assertEqual(foreign["items"], [])
        current = self.request(A, 200, catalog)
        self.assertEqual({i["codigo"]: (i["codigoUnspsc"], i["codigoAuxiliar"], i["codigoUnidad"], i["precioReferencia"])
                          for i in current["items"]}, {
            "PAPEL": ("14111507", "211101", "RES", "12.50"),
            "INS-0002": ("44103103", "211102", "UND", "45.00"),
            "INS-0006": ("44121704", "211101", "CAJ", "3.35"),
        })
        [future_item] = self.request(A, 200, catalog + "?fecha=2099-01-01&codigo=INS-0003")["items"]
        self.assertEqual((future_item["nombre"], future_item["precioReferencia"]),
                         ("Computadora portátil corporativa 16GB", "950.00"))
        options = self.request(A, 200, OPTIONS)
        if self.anticipado:
            current, period = sorted(options["periodos"], key=lambda row: row["anio"])
            self.assertEqual(current["anio"] + 1, period["anio"])
            page = ui.login(browser, ORIGIN, issuer, "periodos", *self.planner)
            try:
                ui.parallel_drafts(page, current, period, self.area)
            finally:
                page.close()
            self.assertEqual(db.sql(f"SELECT count(*) FROM pacc.requerimiento WHERE tenant_id={self.tenant}"), "0")
            print("Copias independientes sin escrituras en", current["anio"], "y", period["anio"])
        else:
            [period] = options["periodos"]
        self.draft = {key: period[key] for key in ("ejercicioId", "periodoId", "anio")}
        self.draft.update(departamentoId=self.department, areaId=int(self.area),
                          responsableId=self.users[DIRECTOR], proyectoId=options["proyectos"][0]["proyectoId"],
                          fuenteId=options["fuentes"][0]["fuenteId"])
        if self.anticipado:
            self.assertEqual(period["ejercicioId"], self.next_id)
            self.assertEqual(period["anio"], int(db.sql(
                f"SELECT anio FROM pacc.contexto WHERE tenant_id={self.tenant}")) + 1)
            self.assertEqual((period["desde"][:4], period["hasta"][:4]),
                             (str(period["anio"] - 1), str(period["anio"])))
            y = period["anio"] - 1
            # Siempre hay una ventana aún no iniciada fuera del intervalo abierto.
            scheduled = self.request(ADMIN, 201, "/api/v1/periodos", "POST", {
                "ejercicioId": self.next_id, "desde": f"{y+1}-01-16", "hasta": f"{y+1}-01-20"})
            self.assertEqual(scheduled["estado"], "programado")
            future = operation(self.draft | {"periodoId": scheduled["periodoId"]})
            self.assertEqual(self.request(A, 409, ROUTE, "POST", future)["code"], "PERIODO_NO_DISPONIBLE")
            print("Ventana 16/01 al 20/01 programada, captura rechazada")
            # Cuando ya venció el ejemplo del 15/11 al 10/12, también se prueba su cierre.
            if period["desde"] > f"{y}-12-10":
                past = self.request(ADMIN, 201, "/api/v1/periodos", "POST", {
                    "ejercicioId": self.next_id, "desde": f"{y}-11-15", "hasta": f"{y}-12-10"})
                self.assertEqual(past["estado"], "cerrado")
                failed = self.request(A, 409, ROUTE, "POST", operation(self.draft | {"periodoId": past["periodoId"]}))
                self.assertEqual(failed["code"], "PERIODO_NO_DISPONIBLE")
                print("Ventana 15/11 al 10/12 cerrada, captura rechazada")
        self.periodo = f"/api/v1/periodos/{period['periodoId']}"
        self.lotes = self.periodo + "/consolidaciones"
        self.versions = self.periodo + "/versiones"

        def balances():
            return db.sql(f"""SELECT nivel,fuente_id IS NOT NULL,monto::numeric(18,2),reservado,disponible
                FROM pacc.techo
                WHERE tenant_id={self.tenant} ORDER BY monto""")

        def paper(quantity):
            return PAPER | {"precioUnitario": "12.50", "cantidadT1": quantity,
                            "cantidadT2": "2", "cantidadT3": "3", "cantidadT4": "1"}

        def capture(quantity, total, via_portal=False):
            header = self.request(A, 201, ROUTE, "POST", operation(self.draft))
            path = ROUTE + "/" + header["requerimientoId"]
            if via_portal:
                page = ui.login(browser, ORIGIN, issuer, "requerimientos", *self.planner)
                try:
                    ui.first_item(page, path, paper(quantity))
                finally:
                    page.close()
                saved = self.request(A, 200, path + "/lineas")
            else:
                saved = self.request(A, 200, path + "/lineas", "PUT", save(1, paper(quantity)))
            self.assertEqual(saved["montoAnual"], total)
            [detail] = saved["lineas"]
            return path, detail

        before = balances()
        accepted, initial = capture("1", "87.50", via_portal=True)
        self.assertEqual([initial[key] for key in ("codigoInsumo", "codigoUnspsc", "codigoAuxiliar", "codigoUnidad")],
                         ["PAPEL", "14111507", "211101", "RES"])
        self.assertEqual(str(initial["revisionInsumo"]), "1")
        self.assertEqual(Decimal(initial["precioUnitario"]), Decimal("12.50"))
        self.assertEqual([Decimal(initial[f"cantidadT{q}"]) for q in range(1, 5)], [1, 2, 3, 1])
        excluded, rejected_line = capture("3", "112.50")
        denied = self.request(A, 409, excluded + "/acciones", "POST", send(2))
        self.assertEqual(denied["code"], "PRESUPUESTO_INSUFICIENTE")
        self.assertEqual(balances(), before)
        self.assertNotEqual(initial["lineaId"], rejected_line["lineaId"])
        path = accepted + "/acciones"
        self.request(A, 200, path, "POST", send(2))
        note = "Ajustar la cantidad del primer trimestre a dos resmas"
        location = {"seccion": "cantidad", "linea": 1, "trimestre": 1}
        self.request(DIRECTOR, 200, path, "POST", decide("Observar", 3, note) | {"ubicacion": location})
        row = paper("2") | {"lineaId": initial["lineaId"]}
        corrected = self.request(A, 200, accepted + "/lineas", "PUT", save(4, row))
        [detail] = corrected["lineas"]
        self.assertEqual((detail["lineaId"], corrected["montoAnual"]), (initial["lineaId"], "100.00"))
        response = "Dos resmas en el primer trimestre"
        self.request(A, 200, path, "POST", decide("Corregir", 5, response))
        self.request(A, 200, path, "POST", send(6))
        self.request(DIRECTOR, 200, path, "POST", approve(7))
        self.assertEqual(balances(), before)
        self.request(PRESUPUESTO, 200, path, "POST", decision(8))
        events = self.request(A, 200, accepted + "/cronologia")
        expected = [("Crear", A), ("GuardarLineas", A), ("EnviarRevision", A), ("Observar", DIRECTOR),
                    ("GuardarLineas", A), ("Corregir", A), ("EnviarRevision", A),
                    ("AprobarArea", DIRECTOR), ("AprobarPresupuesto", PRESUPUESTO)]
        self.assertEqual([(e["revision"], e["accion"], e["autor"]) for e in events],
                         [(i, action, self.subjects[user]) for i, (action, user) in enumerate(expected, 1)])
        self.assertEqual((events[3]["motivo"], events[5]["motivo"], events[-1]["estado"]),
                         (note, response, "aprobado_presupuesto"))
        print("CU-030 · observación, corrección y reenvío · revisión 9 · 87.50 a 100.00 DOP")
        reserved = balances()
        self.assertEqual(reserved.splitlines(), [
            "PROYECTO|t|100.00|100.00|0.00", "PARTICIPACION|f|120.00|100.00|20.00",
            "PROYECTO|f|150.00|100.00|50.00",
            "DEPARTAMENTAL|f|200.00|100.00|100.00", "INSTITUCIONAL|f|500.00|100.00|400.00"])
        revision = self.request(ADMIN, 200, self.lotes + "/elegibilidad")["revisionPeriodo"]
        batch = self.consolidar(self.nueva(revision))
        version = batch["version"]
        self.assertEqual(version["duplicados"], [])
        [control] = version["exclusiones"]
        self.assertEqual((control["requerimiento"], control["estado"]), (excluded.split("/")[-1], "borrador"))
        self.assertEqual(sorted((g["trimestre"], g["importe"]) for g in version["grupos"]),
                         [(1, "25.00"), (2, "25.00"), (3, "37.50"), (4, "12.50")])
        self.assertEqual(sum(Decimal(g["importe"]) for g in version["grupos"]), Decimal(version["total"]))
        for group in version["grupos"]:
            [origin] = group["origenes"]
            quarter = group["trimestre"]
            self.assertEqual((origin["requerimientoId"], origin["lineaId"], origin["revision"], origin["trimestre"]),
                             (accepted.split("/")[-1], detail["lineaId"], 9, quarter))
            self.assertEqual((origin["codigoInsumo"], origin["proyectoId"], origin["fuenteId"]),
                             ("PAPEL", self.draft["proyectoId"], self.draft["fuenteId"]))
            self.assertEqual(Decimal(origin["cantidad"]), Decimal(detail[f"cantidadT{quarter}"]))
            self.assertEqual(Decimal(origin["precioUnitario"]), Decimal(detail["precioUnitario"]))
            self.assertEqual(origin["importe"], detail[f"importeT{quarter}"])
            self.assertEqual(group["importe"], origin["importe"])
        published = self.publicar_version(version["versionId"])
        self.assertEqual(published["total"], "100.00")
        print("Lote", batch["referenciaOperacion"], "versión", version["versionId"], "100.00 DOP",
              "exclusión", control["requerimiento"], "112.50 DOP")

        if self.anticipado:
            path = "/api/v1/instituciones/" + str(self.tenant)
            current = self.request(ADMIN, 200, path)
            self.assertEqual((current["anio"], current["revision"]), (period["anio"] - 1, 1))
            for table, count in (("requerimiento", 2), ("techo", 5), ("operacion_presupuestaria", 1),
                                 ("movimiento_presupuestario", 5), ("version_plan", 1)):
                self.assertEqual(db.sql(f"""SELECT count(*),count(*) FILTER (WHERE ejercicio_id={self.next_id})
                    FROM pacc.{table} WHERE tenant_id={self.tenant}"""), f"{count}|{count}", table)
            chosen = self.request(ADMIN, 200, path + "/ejercicio-vigente", "PUT",
                                  {"revisionEsperada": 1, "ejercicioId": self.next_id})
            self.assertEqual((chosen["anio"], chosen["revision"]), (period["anio"], 2))
            self.assertEqual(self.publicada(), published)
            self.assertEqual(db.sql(f"SELECT count(*) FROM pacc.configuracion WHERE tenant_id={self.tenant} "
                                    f"AND revision=1 AND NOT vigente AND anio_ejercicio={period['anio']-1}"), "1")
            print("Captura, cinco techos, reserva y publicación en", period["anio"],
                  "antes de la activación. Se conservan la versión y el historial.")
            return

        # Único paso de configuración fuera del portal, solo en el entorno desechable.
        sql = f"""INSERT INTO pacc.modalidad_compra(tenant_id,codigo,nombre,desde)
            SELECT {self.tenant},codigo,nombre,DATE '2000-01-01' FROM (VALUES
                ('CD','Contratación Directa'), ('CM','Compra Menor'), ('CP','Comparación de Precios'),
                ('EX','Procesos por Excepción'), ('LPI','Licitación Pública Internacional'),
                ('LPN','Licitación Pública Nacional'), ('SO','Sorteo de Obras')
            ) m(codigo,nombre) ON CONFLICT DO NOTHING"""
        db.sql(sql)
        db.sql(sql)
        self.assertCountEqual([m["codigo"] for m in self.request(COMPRAS, 200, MODALIDADES)],
                              ["CD", "CM", "CP", "EX", "LPI", "LPN", "SO"])
        rows = self.lineas()
        fields = ("grupoId", "departamentoId", "trimestre", "codigoUnspsc", "rubro",
                  "codigoUnidad", "codigoAuxiliar", "moneda", "importe")
        self.assertCountEqual([tuple(row[key] for key in fields) for row in rows],
                              [tuple(group[key] for key in fields) for group in version["grupos"]])
        for row in rows:
            self.assertEqual((row["versionId"], row["periodoId"], row["origenes"], row["elegible"]),
                             (version["versionId"], period["periodoId"], 1, True))
        line = self.oficina(rows, departamento=self.department)
        p = self.iniciar(compra(line, "CM"))
        print("Línea", detail["lineaId"], "grupos de compras", sorted(r["grupoId"] for r in rows))
        receipt = self.request(COMPRAS, 200, f"{PROCESOS}/{p['procesoId']}/solicitud",
                               "POST", operation({"revisionEsperada": p["revision"]}))
        cab = self.request(COMPRAS, 200, ruta(receipt["solicitud"]["solicitudId"]))
        parent = None
        registered = []
        for kind, number, qty in [("orden", "OC-1", "2"), ("recepcion", "REC-1", "2"),
                                  ("factura", "FAC-1", None), ("pago", "P-1", None)]:
            data = documento(cab, kind, number, "10.00" if kind == "pago" else "25.00", qty, parent)
            record = self.registrar(cab, data)
            self.assertEqual(self.registrar(cab, data), record)
            parent = record["registroId"]
            registered.append(parent)
        history = self.historial(cab)["registros"]
        self.assertEqual(len(set(registered)), 4)
        self.assertCountEqual([r["registroId"] for r in history], registered)
        report = self.request(OTRO, 200, "/api/v1/reportes/panel?periodoId=" + str(period["periodoId"]))
        self.assertEqual(report["versionId"], version["versionId"])
        total = report["total"]
        self.assertEqual([total[k] for k in ("planificado", "ejecutado", "pendientePago",
                                             "lineasPendientesInicio", "importePendienteInicio")],
                         ["100.00", "10.00", "15.00", 3, "75.00"])
        self.exports(period["periodoId"], report, history)
        print("Cuatro filas conciliadas en CSV, DIGECOG de ensayo, XLSX y PDF al corte del panel")
        self.audit(db, accepted.split("/")[-1])
        self.assertEqual(self.publicada(), published)
        self.assertEqual(balances(), reserved)
        print("Panel", report["corte"], total, "saldo institucional 400.00 DOP")

    def exports(self, period, panel, history):
        exports = Exportaciones()
        exports.base, exports.tokens, exports.periodo_a = self.base, self.tokens, period
        filters = {"periodoId": period, "corte": panel["corte"]}
        purchases = exports.compras(OTRO, **filters)
        self.assertEqual(purchases["corte"], panel["corte"])
        self.assertEqual(purchases["versionId"], panel["versionId"])
        self.assertEqual(purchases["totalFilas"], 4)
        self.assertEqual(purchases["totales"],
                         totales(orden="25.00", recepcion="25.00", factura="25.00", pago="10.00"))
        fields = ("registroId", "origenId", "solicitudId", "expedienteId", "tipo", "numero", "fecha", "importe")
        self.assertCountEqual([tuple(r[k] for k in fields) for r in purchases["filas"]],
                              [tuple(r[k] for k in fields) for r in history])
        for fmt in TIPOS:
            content = exports.descargar(OTRO, fmt, filters)
            if fmt == "pdf":
                exports.pdf(content, purchases)
            else:
                exports.tabla(fmt, content, purchases)

    def audit(self, db, rid):
        self.assertEqual(db.sql(f"""SELECT count(*),count(DISTINCT t.revision)
            FROM pacc.transicion_requerimiento t JOIN pacc.evento_auditoria e
              ON e.tenant_id=t.tenant_id AND e.entidad='requerimiento' AND e.clave=t.requerimiento_id
              AND e.revision=t.revision AND e.accion=t.accion AND e.sujeto=t.sujeto
            WHERE t.tenant_id={self.tenant} AND t.requerimiento_id='{rid}'"""), "6|6")
        self.assertEqual(db.sql(f"""SELECT count(*) FROM pacc.operacion_presupuestaria
            WHERE tenant_id={self.tenant} AND requerimiento_id='{rid}' AND monto=100 AND moneda='DOP';
            SELECT count(*) FROM pacc.movimiento_presupuestario
            WHERE tenant_id={self.tenant} AND tipo='RESERVA' AND importe=-100"""), "1\n5")
        actions = ["Publicar", "IniciarCompra", "GenerarSolicitud", "RegistrarOrden",
                   "RegistrarRecepcion", "RegistrarFactura", "RegistrarPago"]
        recorded = db.sql(f"""SELECT accion FROM pacc.evento_auditoria
            WHERE tenant_id={self.tenant} AND accion IN {tuple(actions)}""").splitlines()
        self.assertCountEqual(recorded, actions)
        print("Seis transiciones auditadas, una reserva, cinco movimientos y siete eventos de plan y compras")


if __name__ == "__main__":
    os.environ["PACC_GATEWAY"] = "1"
    Recorrido().run_local("--anticipado" in sys.argv[2:])
