# GAP-08 · Recorrido y conciliación del ensayo académico

AC-01, AC-02 y AC-06 · [DOC-02-01 y DOC-05-02](https://github.com/Camelliafara/reto-skill/tree/c176ef2/orchestration/ensayo). Ejercicio 2026, moneda DOP. Backend `5e29e1e`, portal sobre `e5379b1` con las pruebas de esta PR, skill `c176ef2`. Los identificadores pertenecen a dos bases efímeras distintas y cambian con cada ejecución.

## Lote A · Piloto v1 de referencia

[Informe generado](evidencia/GAP-08-piloto.json). En la institución 101, los departamentos 11 y 12 aportaron 75.00 y 25.00. El control de 112.50 no obtuvo saldo. El lote `74926646-5742-4906-97b3-ce698499586d` publicó la versión 1 el 27 de diciembre de 2026 a las 01:58:41 UTC. Se conciliaron siete techos, cuatro grupos sin duplicados, cuatro orígenes en el simulador DGCP y ocho archivos de reporte. La factura de 25.00 recibió dos pagos por 6.25 y 3.75. Se comprobaron el corte anterior y el posterior.

## Lote B · Institución nueva GAP08

En la corrida del 27 de diciembre de 2026, institución 304, lote `682361ce-7796-4e19-b7db-c589423f7f00`, versión 1, corte 02:06:17 UTC, control `592e10f3-527e-4dda-9342-6c005a8b2de6`. La línea `ec433d7f-ea29-4e7c-be77-80b96cae56e5` aportó los cuatro orígenes a los grupos 1, 2, 3 y 4 del ensayo.

La plataforma crea la institución, el ejercicio y su primer administrador sin departamento. Tras el cambio obligatorio de contraseña, el administrador registra la dirección, el departamento y la unidad y crea las cinco cuentas con su rol y sus permisos. El portal comprueba que las selecciones aún no conceden acceso. Las claves temporales solo viven en la memoria del ensayo y se comprueba que Mailpit no reciba invitaciones. Tras el cambio personal en Keycloak, la primera sesión de cada cuenta recibe el rol seleccionado. El área queda a cargo del director.

En el portal se registran UNSPSC 14111507, auxiliar 211101, unidad RES e insumo PAPEL. Se dan de alta partida, programa, subprograma, actividad, proyecto, fondo, fuente, financiador y su combinación con el auxiliar. Se crean los cinco techos, incluida la participación departamental, y se registra el periodo del 1 de enero al 31 de diciembre. La captura se habilita automáticamente por fecha.

| Comprobación | Esperado | Observado |
| --- | --- | --- |
| CU-020 · Planificador, control de 9 resmas a 12.50 | 112.50 sin reserva | 409 PRESUPUESTO_INSUFICIENTE, saldos intactos |
| CU-020 y CU-030 · Planificador, director y presupuesto | 8 resmas, 100.00 | Aprobación de área y presupuesto por cuentas distintas |
| CU-040 · Administrador y autoridad | T1 25.00, T2 25.00, T3 37.50, T4 12.50 | Total 100.00, cuatro grupos, control excluido, sin duplicados |
| Techos institucional, departamental, proyecto y proyecto por fuente | 500, 200, 150 y 100 | Disponibles 400, 100, 50 y 0 tras reservar 100 en cada ámbito |
| CU-050 · Compras | Orden y factura por 25.00, pago parcial 10.00 | Recepción completa, deuda 15.00, reintentos sin duplicación |
| Panel de autoridad | Plan 100.00, pagado 10.00, desviación −90.00, deuda 15.00, tres líneas sin iniciar | Coinciden API y portal. Publicación y reserva sin cambios |

La prueba compara la línea guardada (ID, revisión aprobada, proyecto, fuente, cantidades, precio e importes trimestrales) con cada origen y compara los cuatro grupos publicados con las líneas que recibe Compras.

Para esta prueba se invocan automáticamente por API la captura, el envío, ambas aprobaciones, la consolidación, la publicación, el proceso, la solicitud y los documentos de ejecución. Se consulta el panel también en el navegador. El catálogo de modalidades de la institución nueva requiere precarga SQL de CM. Las otras consultas SQL comprueban los saldos. No se requieren llamadas manuales durante la prueba. El piloto v1 usa sus propias cuentas, datos y reglas de preparación.

## Reproducción

Preparar el entorno local de integración del backend con Docker, Python y Playwright. Compilar en Release, instalar las dependencias del portal y dejar libre el puerto 5210. Desde el repositorio del portal con los tres repositorios hermanos y las dependencias de Python del backend disponibles, ejecutar en PowerShell

```powershell
$env:PACC_TEST_RELEASE = '1'
$env:PACC_GATEWAY = '1'
$env:PACC_BROWSER = 'msedge'
$env:NO_PROXY = 'localhost,127.0.0.1'
New-Item -ItemType Directory -Force -Path test-results | Out-Null
python -B ../retoB/infra/dev.py init
if ($LASTEXITCODE) { exit $LASTEXITCODE }
python -B ../reto-skill/orchestration/ensayo/conciliar.py --backend ../retoB --evidencia "test-results/piloto-$([guid]::NewGuid()).json"
python -B tests/fixtures/recorrido.py ../retoB
```

En una copia nueva, `init` prepara `.local/dev.env` para Docker Compose y el directorio de trabajo de los servicios. No publicar ese archivo ni el realm de desarrollo. El piloto requiere la revisión indicada de la skill. El recorrido adicional crea su propio entorno temporal. En otros sistemas elegir un canal de Chromium instalado. Las pruebas son locales y sintéticas. Siguen pendientes UAT con usuarios, interoperabilidad operativa, disponibilidad institucional y la definición de DEC-10. La aceptación académica corresponde a Raimond.
