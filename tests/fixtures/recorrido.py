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
import tempfile
import time
from urllib.request import Request

from portal_compras import portal
from escenario_aprobacion import A, ADMIN, DIRECTOR, OTRO, PRESUPUESTO
from escenario_compras import COMPRAS, PROCESOS, compra
from escenario_ejecucion import EscenarioEjecucion, documento, ruta
from local_db import database
from test_aprobacion_presupuesto import decision
from test_area import approve
from test_cabeceras import OPTIONS, ROOT, ROUTE, operation
from test_envio import send
from test_lineas import PAPER, save
from test_oidc import dev, keycloak, server, sign_in, sync_playwright
from test_usuarios import change_password, mailpit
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


class Recorrido(EscenarioEjecucion):
    def run_local(self):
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
                    self.setup(db, browser, issuer, mailbox, keys, directory, grants)
                    self.check(db)
                    ui.panel(ui.login(browser, ORIGIN, issuer, "panel", *self.authority))
                browser.close()

    def setup(self, db, browser, issuer, mailbox, keys, directory, grants):
        year = str(datetime.now(timezone(timedelta(hours=-4))).year)
        platform = ui.login(browser, ORIGIN, issuer, "instituciones", "plataforma", keys["PLATFORM"])
        self.tenant = ui.institution(platform, year)
        platform.close()
        self.assertNotIn(self.tenant, (101, 202))
        print("Institución", self.tenant, "ejercicio", year)
        admin = next(m for m in directory["miembros"] if m["rol"] == "administrador")
        admin.update(tenantId=self.tenant, institucion="Institución de ensayo GAP08")
        grants.write_text(json.dumps(directory))
        page = ui.login(browser, ORIGIN, issuer, "organizacion", ADMIN, keys["ADMIN_A"])
        self.tokens = {ADMIN: sign_in(browser, issuer, ADMIN, keys["ADMIN_A"])["access_token"]}
        direction = ui.node(page, "direccion")
        department = ui.node(page, "departamento", direction)
        unit = ui.node(page, "unidad", department)
        print("Estructura", direction, department, unit)
        page.goto(ORIGIN + "/#usuarios")
        self.users = {}
        for index, (actor, role) in enumerate(ROLES.items(), 1):
            email = role + "@example.invalid"
            self.users[actor] = ui.invite(page, role, email, department)
            password = secrets.token_hex(24)
            change_password(browser, issuer, email, mailbox, index, password)
            self.tokens[actor] = sign_in(browser, issuer, email, password)["access_token"]
            self.session(actor, "sin_rol")
            ui.grant(page, role)
            self.session(actor, role)
            if actor == OTRO:
                self.authority = (email, password)
            print("Alta y permisos", role)
        page.goto(ORIGIN + "/#organizacion")
        self.area = ui.node(page, "area", unit, self.users[DIRECTOR])
        self.department = int(department)
        page.goto(ORIGIN + "/#catalogo")
        ui.catalog(page)
        print("Catálogo confirmado")
        page.goto(ORIGIN + "/#techos")
        ui.budget(page, department)
        print("Clasificadores y techos confirmados")
        page.goto(ORIGIN + "/#periodos")
        ui.period(page, year)
        print("Periodo abierto")
        page.close()

    def session(self, account, role):
        req = Request(self.base + "/api/v1/sesion", headers={"Authorization": "Bearer " + self.tokens[account],
                                                            "X-Pacc-Entrada": "institucion.GAP08"})
        with dev.HTTP.open(req, timeout=10) as res:
            session = json.load(res)
        self.assertEqual((session["tenantId"], session["rol"]), (self.tenant, role))

    def check(self, db):
        options = self.request(A, 200, OPTIONS)
        [period] = options["periodos"]
        self.draft = {key: period[key] for key in ("ejercicioId", "periodoId", "anio")}
        self.draft.update(departamentoId=self.department, areaId=int(self.area),
                          responsableId=self.users[DIRECTOR], proyectoId=options["proyectos"][0]["proyectoId"],
                          fuenteId=options["fuentes"][0]["fuenteId"])
        self.periodo = f"/api/v1/periodos/{period['periodoId']}"
        self.lotes = self.periodo + "/consolidaciones"
        self.versions = self.periodo + "/versiones"

        def balances():
            return db.sql(f"""SELECT nivel,fuente_id IS NOT NULL,monto::numeric(18,2),reservado,disponible
                FROM pacc.techo
                WHERE tenant_id={self.tenant} ORDER BY monto""")

        def capture(quantity, total):
            header = self.request(A, 201, ROUTE, "POST", operation(self.draft))
            path = ROUTE + "/" + header["requerimientoId"]
            row = PAPER | {"precioUnitario": "12.50", "cantidadT1": quantity,
                           "cantidadT2": "2", "cantidadT3": "3", "cantidadT4": "1"}
            saved = self.request(A, 200, path + "/lineas", "PUT", save(1, row))
            self.assertEqual(saved["montoAnual"], total)
            [detail] = saved["lineas"]
            return path, detail

        before = balances()
        excluded, rejected_line = capture("3", "112.50")
        denied = self.request(A, 409, excluded + "/acciones", "POST", send(2))
        self.assertEqual(denied["code"], "PRESUPUESTO_INSUFICIENTE")
        self.assertEqual(balances(), before)
        accepted, detail = capture("2", "100.00")
        self.assertNotEqual(detail["lineaId"], rejected_line["lineaId"])
        self.request(A, 200, accepted + "/acciones", "POST", send(2))
        self.request(DIRECTOR, 200, accepted + "/acciones", "POST", approve())
        self.aprobar_presupuesto(accepted.split("/")[-1])
        reserved = balances()
        self.assertEqual(reserved.splitlines(), [
            "PROYECTO|t|100.00|100.00|0.00", "PROYECTO|f|150.00|100.00|50.00",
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
                             (accepted.split("/")[-1], detail["lineaId"], 5, quarter))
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

        # Solo el catálogo sintético de modalidades requiere precarga en esta institución nueva.
        db.sql(f"""INSERT INTO pacc.modalidad_compra(tenant_id,codigo,nombre,desde)
            VALUES ({self.tenant},'CM','Compra Menor',DATE '2000-01-01')""")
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
        for kind, number, qty in [("orden", "OC-1", "2"), ("recepcion", "REC-1", "2"),
                                  ("factura", "FAC-1", None), ("pago", "P-1", None)]:
            data = documento(cab, kind, number, "10.00" if kind == "pago" else "25.00", qty, parent)
            record = self.registrar(cab, data)
            self.assertEqual(self.registrar(cab, data), record)
            parent = record["registroId"]
        self.assertEqual(len(self.historial(cab)["registros"]), 4)
        report = self.request(OTRO, 200, "/api/v1/reportes/panel?periodoId=" + str(period["periodoId"]))
        self.assertEqual(report["versionId"], version["versionId"])
        total = report["total"]
        self.assertEqual([total[k] for k in ("planificado", "ejecutado", "pendientePago", "lineasPendientesInicio")],
                         ["100.00", "10.00", "15.00", 3])
        self.assertEqual(self.publicada(), published)
        self.assertEqual(balances(), reserved)
        print("Panel", report["corte"], total, "saldo institucional 400.00 DOP")


if __name__ == "__main__":
    os.environ["PACC_GATEWAY"] = "1"
    Recorrido().run_local()
