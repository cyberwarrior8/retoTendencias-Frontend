"""QA-02-01. Reconciliar el portal con la API y PostgreSQL en una base desechable."""
import argparse
import csv
from decimal import Decimal
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
from uuid import UUID

portal = Path(__file__).resolve().parents[1]
fixtures = portal / "tests/fixtures"
amounts = ["5.01", "15.02", "0.00", "0.00", "20.03"]


def browser(db, folder, env):
    npm = "npm.cmd" if os.name == "nt" else "npm"
    command = [npm, "run", "test:oidc", "--", "capture.spec.ts"]
    with subprocess.Popen(command, env=env, cwd=portal) as process:
        # El segundo navegador inicia el cierre. Avisar al primero cuando la fila
        # esté bloqueada y el trigger espere al guardado, sin asumir latencias.
        while process.poll() is None:
            if (folder / "cerrar").exists() and db.sql("""SELECT count(*) FROM pg_locks
                    WHERE locktype='advisory' AND classid=202 AND objid=201 AND granted""") == "1":
                (folder / "bloqueado").touch()
                break
            time.sleep(0.1)
        if process.wait():
            raise subprocess.CalledProcessError(process.returncode, command)


def run(backend):
    sys.path.insert(0, str(backend / "tests/Pacc.IntegrationTests"))
    from plantilla_lineas import HEADER, ROW, excel
    from test_cabeceras import A, ADMIN, B, ROUTE, OPTIONS, EscenarioBorrador, operation
    from test_catalogo import COLUMNS, ROW as catalog_row, Catalogo
    from test_envio import balances
    from test_importaciones import Importaciones
    from test_lineas import DERIVED, PAPER, save
    origin = "http://localhost:5214"

    class Captura(EscenarioBorrador):
        upload = Importaciones.upload
        bad_files = Importaciones.bad_files

        def configure(self, realm, passwords):
            realm["accessTokenLifespan"] = 600
            client = next(c for c in realm["clients"] if c["clientId"] == "pacc-spa")
            client["redirectUris"].append(origin + "/*")
            client["webOrigins"].append(origin)
            self.keys = {key: passwords[key] for key in ("USER_A", "ADMIN_A")}

        def prepare(self, db, issuer):
            self.issuer = issuer
            for name in ["lines.sql", "overlap.sql"]:
                db.sql((fixtures / name).read_text(encoding="utf-8"))
            [self.period] = self.request(A, 200, OPTIONS)["periodos"]
            self.initial = balances(db)

        def samples(self, db, folder):
            catalog = (COLUMNS + catalog_row + catalog_row.replace("RES", "UND")).encode()
            (folder / "catalogo.csv").write_bytes(catalog)
            report = Catalogo.upload(self, catalog, 422, user=ADMIN)
            self.assertIn((3, "codigo_insumo", "CODIGO_INSUMO_DUPLICADO", "INS-0003"),
                [(e["fila"], e["campo"], e["codigo"], e["valor"]) for e in report["errores"]])
            self.assertEqual(db.sql("SELECT count(*) FROM pacc.insumo WHERE codigo_insumo='INS-0003'"), "0")
            print("catalogo.csv", report["errores"], flush=True)
            mixed = HEADER + ROW + ROW.replace("PAPEL", "DESCONOCIDO") + ROW.replace("1.5", '"1,5"')
            (folder / "mixta.csv").write_bytes(mixed.encode())
            (folder / "doble.csv").write_bytes((HEADER + ROW * 2).encode())
            for address, kind, value in [("G2", "e", "#REF!"), ("E2", "e", "#VALUE!"), ("H2", "f", "1+2")]:
                (folder / (address + ".xlsx")).write_bytes(excel(changes={address: (kind, value)}))

            draft = operation({k: self.period[k] for k in ("ejercicioId", "periodoId", "anio")}, departamentoId=11)
            control = ROUTE + "/" + self.request(A, 201, ROUTE, "POST", draft)["requerimientoId"]
            self.path = control + "/importaciones"
            self.bad_files()
            incomplete = (HEADER.removesuffix(",cantidad_t4\n") + "\n" + ROW).encode()
            self.assertEqual(self.upload(422, incomplete)["code"], "CABECERA_INVALIDA")
            near = ("\ufeff" + HEADER + ROW.replace("Resma", "A" * 940) * 5000).encode()
            self.assertTrue(4_900_000 <= len(near) <= 5_000_000)
            preview = self.upload(content=near)
            self.assertEqual((preview["validadas"], preview["confirmadas"]), (5000, 0))
            print("Prevalidación", len(near), "bytes", preview["validadas"], "filas", flush=True)
            for key in DERIVED:
                rejected = self.request(A, 422, control + "/lineas", "PUT", save(1, PAPER | {key: "OTRO"}))
                self.assertEqual(rejected["code"], "DERIVADO_DISCREPANTE")
                self.assertIn("lineas[0]." + key, rejected["errors"])
            self.assertEqual(self.request(A, 200, control)["revision"], 1)
            self.assertEqual(db.sql("SELECT count(*) FROM pacc.operacion_lineas"), "0")
            self.assertEqual(balances(db), self.initial)

        def compare(self, db, folder):
            snapshots = json.loads((folder / "capturas.json").read_text(encoding="utf-8"))
            self.assertEqual(set(snapshots), {"manual", "csv", "xlsx", "doble"})
            ids = {name: str(UUID(row["requerimientoId"])) for name, row in snapshots.items()}
            self.assertEqual(len(set(ids.values())), 4)
            expected = []
            lines = set()
            baseline = None
            for name, rid in ids.items():
                snapshot = snapshots[name]
                n = 2 if name == "doble" else 1
                self.assertEqual((snapshot["revision"], snapshot["estado"], len(snapshot["lineas"])),
                                 (2, "borrador", n))
                for line in snapshot["lineas"]:
                    line_id = str(UUID(line["lineaId"]))
                    lines.add(line_id)
                    values = {k: v for k, v in line.items() if k != "lineaId"}
                    baseline = baseline or values
                    self.assertEqual(values, baseline)
                    self.assertEqual([line[k] for k in DERIVED], list(DERIVED.values()))
                    self.assertEqual([line[f"importeT{i}"] for i in range(1, 5)] + [line["importeAnual"]], amounts)
                    db_row = db.sql(f"""SELECT codigo_insumo,revision_insumo,rubro,descripcion_tecnica,
                        codigo_unspsc,codigo_auxiliar,codigo_unidad,precio_unitario,cantidad_t1,cantidad_t2,
                        cantidad_t3,cantidad_t4,importe_t1,importe_t2,importe_t3,importe_t4,importe_anual
                        FROM pacc.detalle_requerimiento WHERE tenant_id=101 AND revision=2
                        AND requerimiento_id='{rid}' AND linea_id='{line_id}'""").split("|")
                    self.assertEqual(db_row[:7], ["PAPEL", "1", "Oficina", "Resma", "14111507", "211101", "RES"])
                    self.assertEqual(list(map(Decimal, db_row[7:12])), list(map(Decimal, ["10.01", "0.5", "1.5", "0", "0"])))
                    self.assertEqual(db_row[12:], amounts)
                    expected.append([name, line_id, *db_row[12:]])

                state = "en_revision" if name == "manual" else "borrador"
                rev = 3 if name in ("manual", "csv") else 2
                total = {"csv": "20.04", "doble": "40.06"}.get(name, "20.03")
                self.assertEqual(db.sql(f"""SELECT r.estado,r.revision,r.numero_lineas,sum(l.importe_anual)
                    FROM pacc.requerimiento_actual r JOIN pacc.linea_requerimiento l
                    USING(tenant_id,ejercicio_id,requerimiento_id,revision)
                    WHERE r.tenant_id=101 AND r.departamento_id=11 AND r.periodo_id={self.period['periodoId']}
                    AND r.requerimiento_id='{rid}' GROUP BY r.estado,r.revision,r.numero_lineas"""),
                    f"{state}|{rev}|{n}|{total}")
                endpoint = ROUTE + "/" + rid + ("/detalle-revision" if name == "manual" else "/lineas")
                self.request(B, 404, endpoint)
                current = self.request(A, 200, endpoint)
                self.assertEqual((current["estado"], current["revision"], current["montoAnual"]), (state, rev, total))
                print(name, state, rev, n, total, "DOP")
            self.assertEqual(len(lines), 5)
            # Archivo de contraste de QA generado a partir de la lectura SQL.
            export = folder / "trimestres.csv"
            with export.open("w", encoding="utf-8", newline="") as stream:
                csv.writer(stream).writerows([["origen", "linea", "t1", "t2", "t3", "t4", "anual"], *expected])
            with export.open(encoding="utf-8", newline="") as stream:
                self.assertEqual(list(csv.reader(stream))[1:], expected)
            self.assertEqual(db.sql("""SELECT formato,filas FROM pacc.importacion_lineas ORDER BY formato,filas"""),
                             "csv|{2}\ncsv|{2,3}\nxlsx|{2}")
            self.assertEqual(db.sql(f"""SELECT (SELECT count(*) FROM pacc.operacion_lineas),
                (SELECT count(*) FROM pacc.evento_auditoria WHERE accion='importar_lineas'),
                (SELECT count(*) FROM pacc.transicion_requerimiento WHERE accion='EnviarRevision'),
                (SELECT count(*) FROM pacc.qa_cierre WHERE espera_confirmada),
                (SELECT estado FROM pacc.periodo WHERE tenant_id=101 AND periodo_id={self.period["periodoId"]})"""), "5|3|1|1|suspendido")
            self.assertEqual(balances(db), self.initial)
            print("Tres lotes auditados, un envío, una suspensión concurrente. Saldos sin cambios.\n" + self.initial)

        def exercise(self, db):
            results = portal / "test-results"
            results.mkdir(exist_ok=True)
            folder = Path(tempfile.mkdtemp(prefix="captura-", dir=results))
            print("Evidencia local", folder, flush=True)
            self.samples(db, folder)
            browser(db, folder, os.environ | self.keys | {
                "VITE_OIDC_AUTHORITY": self.issuer, "VITE_OIDC_CLIENT_ID": "pacc-spa",
                "VITE_API_BASE_URL": self.base + "/api/v1", "NO_PROXY": "localhost,127.0.0.1",
                "PACC_CAPTURA": "1", "PACC_CAPTURE_DIR": str(folder), "PACC_CAPTURE_YEAR": str(self.period["anio"]),
                "PACC_CAPTURE_PERIOD": str(self.period["periodoId"])})
            self.compare(db, folder)

    case = Captura()
    case.server_config = {"Oidc__Origin": origin}
    case.ejecutar("028_consulta_auditoria", case.exercise)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("backend", type=Path)
    run(parser.parse_args().backend.resolve())
