"""GAP-02. Administración presupuestaria sobre instituciones desechables."""
import sys
from entradas import Entradas


class Budget(Entradas):
    origin = "http://localhost:5209"
    server_config = {"Oidc__Origin": origin}


if __name__ == "__main__":
    case = Budget()
    int64 = "--int64" in sys.argv
    demo = "--demo" in sys.argv or int64
    if demo:
        # La muestra define sus propios ejercicios y no depende del año actual.
        case.fixtures_iniciales = ("clasificadores", "techos", "reservas_requerimientos")

    def check(db):
        if not demo:
            case.browser("budget.spec.ts", PACC_GESTION=1, PACC_BUDGET_DEMO=0, PACC_BUDGET_INT64=0)
            return
        db.sql("""BEGIN;
            SET LOCAL pacc.tenant_id='101';
            INSERT INTO pacc.techo(tenant_id,ejercicio_id,moneda,nivel,departamento_id,proyecto_id,monto,sujeto)
            SELECT tenant_id,ejercicio_id,'DOP','PARTICIPACION',11,proyecto_id,60.00,'presupuesto-a'
            FROM pacc.proyecto WHERE tenant_id=101 AND ejercicio_id=1001 AND codigo='PR-01';
            SELECT pacc.reservar_presupuesto(101,1001,'DOP',11,proyecto_id,NULL,'REQ-1',1,60.00,
                'fe-03-03','presupuesto-a')
            FROM pacc.proyecto WHERE tenant_id=101 AND ejercicio_id=1001 AND codigo='PR-01';
            COMMIT;""")
        if int64:
            db.sql("""BEGIN;
                SELECT set_config('pacc.tenant_id','101',true), set_config('pacc.ip','127.0.0.1',true),
                       set_config('pacc.correlacion','prueba-fe-03-03',true);
                INSERT INTO pacc.organizacion (tenant_id,nodo_id,tipo,codigo,nombre,padre_id)
                VALUES (101,9223372036854775807,'departamento','D9','Departamento Int64',10);
                UPDATE pacc.usuario SET departamento_id=9223372036854775807, revision=revision+1
                WHERE tenant_id=101 AND cuenta='planificador-a';
                COMMIT;""")
        case.browser("budget.spec.ts", PACC_GESTION=1, PACC_BUDGET_DEMO=1, PACC_BUDGET_INT64=int(int64))
        case.assertEqual(db.sql("SELECT count(*) FROM pacc.movimiento_presupuestario"), "4")

    case.ejecutar("015_auditoria_catalogo", check)
