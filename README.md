# PACC · Frontend

La aplicación usa Node 24.11.1 y npm 11.6.2. Ejecute `npm ci` desde la raíz. Inicie el gateway, los cuatro servicios y Keycloak con `python infra/dev.py up` en el backend. Use `npm run dev -- --host localhost --strictPort --port 5173` y elija [acceso institucional](http://localhost:5173/institucion) o [administración de plataforma](http://localhost:5173/plataforma). Vea el [recorrido, criterios de diseño y pruebas](docs/ACCESOS-Y-DISENO.md). Consulte las guías de [acceso institucional](docs/FE-02-01.md), [gestión de instituciones](docs/FE-02-02.md), [usuarios y roles](docs/FE-02-03.md), [organización](docs/FE-02-04.md), [periodos](docs/FE-02-05.md) y [cabeceras de borrador](docs/FE-04-01.md).

La [referencia visual FE-01-01](docs/fe-01-01/REACT.md) sigue disponible en desarrollo con `npm run dev -- --mode demo`. Las cuentas, los permisos y las filas de esa demostración son simulados. El HTML independiente en docs/fe-01-01 conserva la primera iteración. Los componentes compartidos se importan desde src/shared/ui.

La [consulta de presupuesto](docs/FE-03-03.md) permite revisar los clasificadores, techos y saldos del ejercicio por departamento, proyecto y fuente.

En Mis requerimientos, el [detalle trimestral y envío a revisión](docs/FE-04-02.md) permite seleccionar insumos vigentes, guardar cantidades e importes y consultar el resultado del envío. Desde el borrador guardado se pueden [importar líneas de CSV y XLSX](docs/FE-04-03.md), prevalidar el lote y confirmar el reemplazo.

La [bandeja de correcciones](docs/FE-05-01.md) permite al planificador consultar el historial de su departamento, responder a observaciones y reenviar una solicitud corregida. Las solicitudes rechazadas se conservan para consulta.

Las [bandejas de aprobación](docs/FE-05-02.md) muestran los envíos de las áreas asignadas al director y las solicitudes pendientes de Presupuesto. El detalle incluye la cronología y el estado actual ante un conflicto.

La [consulta de auditoría](docs/FE-07-04.md) permite al auditor institucional filtrar eventos por actor, acción e intervalo y comparar los valores visibles de cada revisión.
