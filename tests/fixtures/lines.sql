-- FE-04-02. Solo para una base sintética desechable después de cabeceras.sql.
BEGIN;
SET LOCAL pacc.tenant_id='101';
SET LOCAL pacc.sujeto='presupuesto';
SET LOCAL pacc.correlacion='lineas-demo';
SET LOCAL pacc.ip='127.0.0.1';

INSERT INTO pacc.insumo VALUES
    (101,'PAPEL',1,'Resma blanca',NULL,'14111507','211101','RES',12.50,'ACTIVO','2000-01-01'),
    (101,'CAMBIO',1,'Resma de prueba',NULL,'14111507','211101','RES',10.01,'ACTIVO','2000-01-01');

DO $$
DECLARE
    e bigint;
    p bigint;
    f bigint;
    otro bigint;
BEGIN
    SELECT ejercicio_id INTO STRICT e FROM pacc.ejercicio
    WHERE tenant_id=101 AND anio=extract(year FROM clock_timestamp() AT TIME ZONE 'America/Santo_Domingo');
    SELECT proyecto_id INTO STRICT p FROM pacc.proyecto WHERE tenant_id=101 AND ejercicio_id=e AND codigo='DEMO-P';
    SELECT fuente_id INTO STRICT f FROM pacc.fuente WHERE tenant_id=101 AND ejercicio_id=e AND codigo='DEMO-F';
    INSERT INTO pacc.proyecto(tenant_id,ejercicio_id,codigo,nombre) VALUES (101,e,'DEMO-X','Sin techo') RETURNING proyecto_id INTO otro;
    INSERT INTO pacc.techo(tenant_id,ejercicio_id,moneda,nivel,departamento_id,proyecto_id,fuente_id,monto,sujeto)
    VALUES (101,e,'DOP','INSTITUCIONAL',NULL,NULL,NULL,500,'presupuesto'),
           (101,e,'DOP','DEPARTAMENTAL',11,NULL,NULL,200,'presupuesto'),
           (101,e,'DOP','PROYECTO',NULL,p,NULL,100,'presupuesto'),
           (101,e,'DOP','PARTICIPACION',11,p,NULL,100,'presupuesto'),
           (101,e,'DOP','PROYECTO',NULL,otro,NULL,50,'presupuesto'),
           (101,e,'DOP','PARTICIPACION',11,otro,NULL,50,'presupuesto'),
           (101,e,'DOP','PROYECTO',NULL,p,f,20.03,'presupuesto');
END $$;
COMMIT;
