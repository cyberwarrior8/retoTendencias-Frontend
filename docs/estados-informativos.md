# Estados informativos en PACC

## Decisión previa al cambio

El 28 de diciembre de 2026 se comparó la cápsula de 12ba961 con una línea de color junto al texto y con un símbolo junto al texto. La primera se parecía a una acción. La línea ocupaba poco espacio pero no distinguía los estados por su forma. Se eligió el símbolo con el texto completo. En la muestra a 320 y 720 px, la altura de una línea pasó de 29 a 20 px. El menor contraste medido para Activo, Pendiente de activación y Bloqueado pasó de 5,99 a 6,86 en claro y de 6,55 a 7,91 en oscuro.

## Aplicación

El [componente compartido](../src/shared/ui/index.tsx) recibe una categoría explícita. El símbolo es decorativo y el texto explica el estado sin depender del color. No admite foco ni interacción y usa los colores del tema. Los botones de acción conservan su forma y su nombre.

| Pantalla | Lectura |
| --- | --- |
| Usuarios | Activo lleva una marca de verificación. Invitación y activación pendiente llevan un reloj. Bloqueado y desactivado llevan una cruz. |
| Instituciones y Organización | Marca para activa o vigente y cruz para inactiva. |
| Periodos | Reloj para programado, marca para abierto, advertencia para suspendido y cruz para cerrado. |
| Techos | Se identifican el ejercicio vigente y los límites con saldo. El texto distingue cero, agotamiento y falta de configuración. |
| Compras | El expediente distingue la solicitud pendiente de la generada. El historial de documentos separa disponibilidad, carga pendiente y fallo con independencia de la vigencia. |
| Ejecución | El reloj acompaña importes pendientes. Al saldar una factura aparece la marca. Sin facturas se presenta el importe cero con signo neutro. |
| Requerimientos de demostración | El borrador usa un signo neutro. El reloj identifica la revisión, la advertencia indica una observación y la marca indica la aprobación de área. |

## Comprobación

Ejecutar `npm run build`, `npm test` y `npm run test:e2e -- --workers=1`. La [prueba visual](../tests/e2e/status.spec.ts) usa el componente real, comprueba que sus cinco símbolos sean distintos y adjunta mediciones y capturas. En la superficie de la prueba, los seis textos superaron 4,5 a 1 en ambos temas. A 320 px el importe largo y su moneda siguen dentro del contenedor.

Para repetir con datos sintéticos, iniciar cada caso en un turno distinto. Desde el portal usar `python -B tests/fixtures/<nombre>.py ../retoB` con `instituciones`, `organizacion`, `calendario`, `techos`, `compras`, `documentos` y `ejecucion`. Desde el backend usar `python -B tests/Pacc.IntegrationTests/qa_roles_web.py ../retoF` para cuentas y permisos. La prueba de techos se divide en alta y ajuste. La de documentos comprueba además la retirada del objeto y la caída del almacén.
