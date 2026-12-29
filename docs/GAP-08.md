# GAP-08 · Recorrido y conciliación del ensayo académico

AC-01, AC-02 y AC-06 · [DOC-02-01 y DOC-05-02](https://github.com/Camelliafara/reto-skill/tree/c176ef2/orchestration/ensayo). Ejercicio 2026, moneda DOP. Backend `5e29e1e`, portal sobre `e5379b1` con las pruebas de esta PR, skill `c176ef2`. Los identificadores pertenecen a dos bases efímeras distintas y cambian con cada ejecución.

## Lote A · Piloto v1 de referencia

[Informe generado](evidencia/GAP-08-piloto.json). En la institución 101, los departamentos 11 y 12 aportaron 75.00 y 25.00. El control de 112.50 no obtuvo saldo. El lote `74926646-5742-4906-97b3-ce698499586d` publicó la versión 1 el 27 de diciembre de 2026 a las 01:58:41 UTC. Se conciliaron siete techos, cuatro grupos sin duplicados, cuatro orígenes en el simulador DGCP y ocho archivos de reporte. La factura de 25.00 recibió dos pagos por 6.25 y 3.75. Se comprobaron el corte anterior y el posterior.

## DOC-02-01 · Muestra para Agregar línea

Usar la institución nueva del lote B. El administrador registra las referencias de la tabla en Catálogo según [el alta de GAP-03](../tests/fixtures/recorrido_ui.py). Crea PAPEL en pantalla y carga las tres filas de [muestra-insumos-gap08.csv](../tests/fixtures/muestra-insumos-gap08.csv) mediante **Importar archivo**. Los nombres de los auxiliares son sintéticos. Las tres filas se tomaron de la [plantilla PACC-CAT-V1](https://github.com/Camelliafara/reto-skill/blob/193212d/orchestration/referencia/PLANTILLA_INSUMOS_PACC_V1_SINTETICA.csv) con las fechas de vigencia de esta tabla. El piloto v1 conserva sus datos y totales de control.

| Código | Categoría de compra | Auxiliar | Unidad | DOP | Vigente desde |
|---|---|---|---|---:|---|
| PAPEL | 14111507 Papel de impresión | 211101 Útiles de oficina | RES Resma | 12.50 | 2000-01-01 |
| INS-0002 | 44103103 Tóner para impresoras | 211102 Consumibles de impresión | UND Unidad | 45.00 | 2000-01-01 |
| INS-0006 | 44121704 Bolígrafos | 211101 Útiles de oficina | CAJ Caja | 3.35 | 2000-01-01 |
| INS-0003 | 43211503 Computadoras portátiles | 261301 Equipo informático | UND Unidad | 950.00 | 2099-01-01 |

Como planificador, abrir **Mis requerimientos**, **Detalle trimestral** y **Agregar línea**. En la fecha del ensayo aparecen tres opciones. Buscar `negro` devuelve el tóner, `INS-0006` devuelve la caja de bolígrafos e `INS-0003` no aparece. El ensayo comprueba que esta última fila existe y se ofrece al llegar su fecha. Seleccionar PAPEL para continuar el recorrido con los techos del lote B. Los artículos adicionales no se incorporan al presupuesto.

El código INS-0001 pertenece a las dos instituciones de control con precios diferentes. A fecha 2027-01-01, la institución nueva no obtiene ese código. Se comparan también las tablas y vistas de ambas instituciones antes y después de la prueba. Para repetir, usar el comando del lote B con o sin `--anticipado` en una base desechable.

## Lote B · Institución nueva GAP08

El [backend 25b9251](https://github.com/cyberwarrior8/retoTendencias-Backend/tree/25b9251c9a3b9774eaa60a439eeb154bf5ee837d) queda como referencia histórica. Las dos modalidades de la muestra ampliada se verificaron con el [backend d6ca063](https://github.com/cyberwarrior8/retoTendencias-Backend/tree/d6ca0632e9e3636c9c667cb5fbef751737b5e995), que incluye la preparación y activación de ejercicios consecutivos.

En la corrida del 27 de diciembre de 2026, institución 304, lote `682361ce-7796-4e19-b7db-c589423f7f00`, versión 1, corte 02:06:17 UTC, control `592e10f3-527e-4dda-9342-6c005a8b2de6`. La línea `ec433d7f-ea29-4e7c-be77-80b96cae56e5` aportó los cuatro orígenes a los grupos 1, 2, 3 y 4 del ensayo.

La plataforma crea la institución, el ejercicio y su primer administrador sin departamento. Tras el cambio obligatorio de contraseña, el administrador registra la dirección, el departamento y la unidad y crea las cinco cuentas con su rol y sus permisos. El portal comprueba que las selecciones aún no conceden acceso. Las claves temporales solo viven en la memoria del ensayo y se comprueba que Mailpit no reciba invitaciones. Tras el cambio personal en Keycloak, la primera sesión de cada cuenta recibe el rol seleccionado. El área queda a cargo del director.

En el portal se registran UNSPSC 14111507, auxiliar 211101, unidad RES e insumo PAPEL. Se dan de alta partida, programa, subprograma, actividad, proyecto, fondo, fuente, financiador y su combinación con el auxiliar. Se crean los cinco techos, incluida la participación departamental, y se registra el periodo del 1 de enero al 31 de diciembre. La captura se habilita automáticamente por fecha.

| Comprobación | Esperado | Observado |
| --- | --- | --- |
| CU-020 · Planificador, control de 9 resmas a 12.50 | 112.50 sin reserva | 409 PRESUPUESTO_INSUFICIENTE, saldos intactos |
| CU-020 y CU-030 · Planificador, director y presupuesto | 7 resmas, 87.50, corregidas a 8 por 100.00 | Observación sobre T1, respuesta, reenvío y dos aprobaciones por cuentas distintas hasta la revisión 9 |
| CU-040 · Administrador y autoridad | T1 25.00, T2 25.00, T3 37.50, T4 12.50 | Total 100.00, cuatro grupos, control excluido, sin duplicados |
| Techos institucional, departamental, proyecto, participación y proyecto por fuente | 500, 200, 150, 120 y 100 | Disponibles 400, 100, 50, 20 y 0 tras reservar 100 en cada ámbito |
| CU-050 · Compras | Orden y factura por 25.00, pago parcial 10.00 | Recepción completa, deuda 15.00, reintentos sin duplicación |
| Panel de autoridad | Plan 100.00, pagado 10.00, desviación −90.00, deuda 15.00, tres líneas sin iniciar por 75.00 | Coinciden API y portal. Publicación y reserva sin cambios |

La prueba compara la línea guardada (ID, revisión aprobada, proyecto, fuente, cantidades, precio e importes trimestrales) con cada origen y compara los cuatro grupos publicados con las líneas que recibe Compras.

### Ampliación para la [incidencia 43](https://github.com/Camelliafara/reto-skill/issues/43)

- El entorno de ensayo prepara el emisor de Keycloak, el cliente y el acceso inicial de Plataforma. No se copian datos, membresías ni permisos de A o B a la institución creada. Se comprueban un ejercicio inicial y cero usuarios, nodos, periodos, insumos, techos o modalidades antes de «Crear primer administrador». El administrador institucional crea las cuentas y cada titular cambia la clave temporal en Keycloak. No se editan manualmente usuarios ni asignaciones en el proveedor.
- Para [GAP-03](https://github.com/Camelliafara/reto-skill/issues/39), tras crear el primer artículo se abre una sesión de planificación. Sobre la cabecera de ensayo ya registrada por API se vuelve a cargar la página, se busca PAPEL en el portal, se selecciona y se guarda el detalle. Tras otra recarga, UNSPSC, auxiliar y unidad se comprueban en el formulario de solo lectura para esos valores y en la respuesta de la API.
- El control por saldo insuficiente, la observación del director, la corrección en la misma línea, el reenvío, las aprobaciones, la consolidación, la publicación y la compra se ejecutan por API. El único paso de datos externos tras el alta es una precarga SQL automatizada de las siete modalidades de ensayo en la institución nueva. Se ejecuta dos veces, se comprueba el catálogo por API y se compra por CM. No establece umbrales normativos.
- El panel se verifica por API y en el portal. Se comparan sus cuatro registros de ejecución con los archivos CSV, DIGECOG de ensayo, XLSX y PDF al mismo corte. Se comprueban seis transiciones con sus autores en auditoría, una reserva con cinco movimientos y siete eventos de publicación y compras. Al terminar se comparan todas las tablas y vistas de los esquemas 101 y 202 con el control inicial. Se usan recuentos y huellas de las filas ordenadas, sin exportar sus datos.

El 28 de diciembre, con Gateway en Release, el lote `ce155ae8-bc8e-4053-90c3-bba5f7db1ec8` produjo la versión 1 con cuatro orígenes y excluyó el requerimiento de 112.50 DOP. Antes de corregir, el portal confirmó la revisión 2 del detalle. La relectura de PAPEL en revisión de insumo 1 dio 12.50 DOP y cantidades de 1, 2, 3 y 1 por trimestre. Al corte 06:59:54 UTC, la factura de 25.00 tenía 10.00 pagados y 15.00 pendientes. Las otras tres líneas sumaron 75.00 DOP sin iniciar. Se conservaron 112 tablas y vistas de control de A y B. Los identificadores de la muestra cambian en cada ejecución.

## Reproducción

Preparar el entorno local de integración del backend con Docker, Python, Playwright y `pypdf==7.2.0` en el entorno de pruebas. Compilar en Release, instalar las dependencias del portal y dejar libre el puerto 5210. Desde el repositorio del portal con el backend en `../retoB` y sus dependencias de Python disponibles, ejecutar solo el lote B en PowerShell

```powershell
$api = (Resolve-Path ../retoB).Path
$env:PYTHONPATH = (@("$api/tests/Pacc.IntegrationTests", "$api/infra", "$api/.local/python", $env:PYTHONPATH) | Where-Object { $_ }) -join [IO.Path]::PathSeparator
$env:PACC_TEST_RELEASE = '1'
$env:PACC_GATEWAY = '1'
$env:PACC_BROWSER = 'msedge'
$env:NO_PROXY = 'localhost,127.0.0.1'
python -B ../retoB/infra/dev.py init
if ($LASTEXITCODE) { exit $LASTEXITCODE }
python -B tests/fixtures/recorrido.py ../retoB
if ($LASTEXITCODE) { exit $LASTEXITCODE }
# Segundo ensayo, opcional. Abre otra base y prepara el año siguiente.
python -B tests/fixtures/recorrido.py ../retoB --anticipado
if ($LASTEXITCODE) { exit $LASTEXITCODE }
```

En una copia nueva, `init` prepara `.local/dev.env` para Docker Compose y el directorio de trabajo de los servicios. No publicar ese archivo ni el realm de desarrollo. El lote B crea su propio entorno temporal. El lote A es una referencia histórica con backend `5e29e1e` y Skill `c176ef2`. Su conciliación de cuatro movimientos por reserva pertenece al reparto anterior. La participación departamental agrega un quinto movimiento en el caso con fuente del lote B. En otros sistemas elegir un canal de Chromium instalado. Las pruebas son locales y sintéticas. Siguen pendientes UAT con usuarios, interoperabilidad operativa, disponibilidad institucional y la definición de DEC-10. La aceptación académica corresponde a Raimond.
