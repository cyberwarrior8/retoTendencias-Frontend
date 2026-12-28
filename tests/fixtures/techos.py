"""GAP-01. Altas por el portal y reserva sintética entre las dos fases."""
from presupuesto import Budget
from test_cabeceras import ADMIN, ROOT


class Limits(Budget):
    def check(self, db):
        base = "/api/v1/presupuesto/1001"
        project, source = [self.request(ADMIN, 201, base + "/clasificadores/" + kind,
                                        "POST", {"codigo": "G1", "nombre": kind})["id"]
                           for kind in ("proyecto", "fuente")]
        self.browser("limits.spec.ts", PACC_GESTION=1, PACC_TECHOS="crear",
                     PACC_PROJECT=project, PACC_SOURCE=source)
        self.assertEqual(len(self.request(ADMIN, 200, base + "/techos")), 5)
        db.sql((ROOT / "tests/Fixtures/reservas_requerimientos.sql").read_text(encoding="utf8"))
        db.sql("""BEGIN;
            SET LOCAL pacc.tenant_id='101';
            SELECT pacc.reservar_presupuesto(101,1001,'DOP',11,NULL,NULL,'REQ-1',1,60.00,'gap-01','presupuesto-a');
            COMMIT;""")
        self.browser("limits.spec.ts", PACC_GESTION=1, PACC_TECHOS="ajustar")
        inst = next(t for t in self.request(ADMIN, 200, base + "/techos") if t["nivel"] == "INSTITUCIONAL")
        self.assertEqual((inst["monto"], inst["disponible"], inst["revision"]), ("120.00", "60.00", 2))
        self.assertEqual(db.sql("""SELECT anterior->>'monto',posterior->>'monto' FROM pacc.evento_auditoria
            WHERE entidad='techo' AND tenant_id=101 AND revision>1 ORDER BY revision"""), "100.00|120.00")


if __name__ == "__main__":
    case = Limits()
    case.ejecutar("015_auditoria_catalogo", case.check)
