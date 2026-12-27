"""PACC 14. Ventanas fiscales sin modificar los periodos del entorno de desarrollo."""
import os
from entradas import Entradas


class Calendario(Entradas):
    origin = "http://localhost:5213"
    server_config = {"Oidc__Origin": origin}
    fixtures_iniciales = ()

    def browser_calendar(self, db):
        year = db.sql("SELECT extract(year FROM clock_timestamp() AT TIME ZONE 'America/Santo_Domingo')")
        db.sql(f"""INSERT INTO pacc.ejercicio(tenant_id,anio,moneda)
                   VALUES (101,{year},'DOP') ON CONFLICT DO NOTHING""")
        exercise = db.sql(f"SELECT ejercicio_id FROM pacc.ejercicio WHERE tenant_id=101 AND anio={year}")
        self.browser("periods.spec.ts", PACC_CALENDARIO=1, PACC_YEAR=year, PACC_EXERCISE=exercise)


if __name__ == "__main__":
    os.environ["PACC_GATEWAY"] = "1"
    case = Calendario()
    case.ejecutar("039_acceso", case.browser_calendar)
