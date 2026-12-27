"""GAP-02. Administración presupuestaria sobre instituciones desechables."""
import sys
from entradas import Entradas
from test_cabeceras import ROOT


class Budget(Entradas):
    origin = "http://localhost:5209"
    server_config = {"Oidc__Origin": origin}


if __name__ == "__main__":
    case = Budget()
    def check(db):
        if "--demo" not in sys.argv:
            case.browser("budget.spec.ts", PACC_GESTION=1)
            return
        for fixture in ("clasificadores", "techos", "reservas_requerimientos"):
            db.sql((ROOT / f"tests/Fixtures/{fixture}.sql").read_text(encoding="utf8"))
        db.sql("""BEGIN;
            SET LOCAL pacc.tenant_id='101';
            INSERT INTO pacc.techo(tenant_id,ejercicio_id,moneda,nivel,departamento_id,proyecto_id,monto,sujeto)
            SELECT tenant_id,ejercicio_id,'DOP','PARTICIPACION',11,proyecto_id,60.00,'presupuesto-a'
            FROM pacc.proyecto WHERE tenant_id=101 AND ejercicio_id=1001 AND codigo='PR-01';
            SELECT pacc.reservar_presupuesto(101,1001,'DOP',11,proyecto_id,NULL,'REQ-1',1,60.00,
                'fe-03-03','presupuesto-a')
            FROM pacc.proyecto WHERE tenant_id=101 AND ejercicio_id=1001 AND codigo='PR-01';
            COMMIT;""")
        case.browser("budget.spec.ts", PACC_GESTION=1, PACC_BUDGET_DEMO=1)
        case.assertEqual(db.sql("SELECT count(*) FROM pacc.movimiento_presupuestario"), "4")

    case.ejecutar("015_auditoria_catalogo", check)
