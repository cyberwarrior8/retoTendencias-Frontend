# Continuar un formulario

«Guardar para después» conserva lo escrito en la pestaña actual, incluso si faltan campos obligatorios. El botón no ejecuta la operación del portal. Para continuar se vuelve a abrir la misma acción sobre el mismo registro. La papelera elimina la copia temporal y deja el formulario abierto. Al confirmar la operación se retira la copia correspondiente.

Las copias de esta pestaña sobreviven a una recarga durante la misma sesión. Se descartan al salir, caducar el acceso, cambiar de cuenta o iniciar una sesión nueva. Se restringen al usuario, la institución, el departamento, el perfil y los permisos verificados. Una revisión diferente impide aplicar la copia. La selección vigente y las restricciones del servidor se vuelven a comprobar. No se conservan contraseñas, confirmaciones, tokens, archivos ni sus contenidos. Al reabrir una copia se elige el archivo de nuevo.

Si se interrumpe una importación y se sigue en la misma operación, el archivo seleccionado permanece en memoria mientras se verifica el resultado. Si el servidor exige otra prevalidación, el selector muestra el archivo conservado. Cambiar de formato borra la selección. Este reintento no necesita una copia guardada.

Cuando dos periodos están abiertos en paralelo, cada copia nueva se vincula al periodo de la solicitud, incluso al entrar desde el calendario. La fecha de captura y el ejercicio vigente no cambian la asignación. Si hay otras copias de una misma revisión, se puede volver para editarlas. Para continuar sin aplicarlas hay que aceptar su descarte. Solo se retiran al confirmar el cambio.

En una orden, el primer contrato o la primera recepción directa fija la ruta de ejecución. Si existe una copia de la ruta alternativa, hay que autorizar su descarte antes de registrar. Una respuesta interrumpida requiere comprobar el historial. Al subir un documento, la vigencia pasa al historial al confirmar el registro de la carga, aunque todavía falte transferir el archivo.

## Cobertura

| Módulo | Acciones |
| --- | --- |
| Instituciones | Alta, edición, primer administrador y moneda del próximo ejercicio |
| Usuarios y roles | Alta con acceso inicial, perfil y permisos de cuentas activas o pendientes |
| Organización | Creación y edición por nivel y superior |
| Periodos | Fechas por ejercicio y motivo de suspensión o reanudación |
| Catálogo | Alta y modificación del insumo y de sus referencias vigentes |
| Techos | Importe por ejercicio, moneda y ámbito, clasificadores y combinaciones |
| Requerimientos | Cabecera, líneas trimestrales, motivo de envío, formato de importación y consulta de un lote |
| Correcciones y aprobaciones | Respuesta, reenvío y decisión con su ubicación |
| Versiones | Motivo de aprobación, publicación o recuperación de un corte |
| Compras | Modalidad por línea publicada y revisión vigente |
| Ejecución | Orden, contrato, recepción, factura y pago, separados por origen y saldo |
| Documentos | Vigencia del adjunto o de su nueva versión. Se vuelve a elegir el archivo |
| Búsquedas | Organigrama, insumos y referencias, clasificadores, techos, borradores, correcciones y aprobaciones |
| Consultas | Selecciones de consolidación, periodos del plan, origen de comparación, líneas publicadas, expedientes, panel, reporte de compras y auditoría |

En búsquedas y filtros se usa el marcador junto al control. La papelera aparece cuando los criterios coinciden con la copia. Guarda únicamente campos de consulta, sin resultados ni descargas. El panel y el reporte permiten completar un corte parcial antes de aplicar los filtros. Una consulta confirmada del reporte mantiene su propia selección de navegación.

Las búsquedas del catálogo y del selector de insumos quitan los espacios exteriores y validan el texto antes de consultar. Un criterio inválido sigue disponible para corregirlo, sin resultados seleccionables. Si el departamento guardado deja de estar disponible, se debe elegir otro antes de consultar sus saldos. Tras un error de calendario, el reintento conserva el periodo solicitado.

## Comprobación

Las pruebas unitarias de `forms.test.ts` cubren aislamiento, revisión, datos dañados, falta de espacio y borrado. Los recorridos de `entries`, `institutions`, `users`, `organization` y `periods` comprueban formularios incompletos, recuperación al abrir, recarga, rechazo, confirmación y cierre. Las pruebas de catálogo, clasificadores y techos verifican que cada formulario recupera sus propias opciones e importes. En requerimientos se restaura incluso una cifra sin terminar y se vuelven a calcular los totales. Ninguna decisión ni confirmación se emite al abrir el formulario. En Compras se comprueba la modalidad y se retoman importes, cantidades y fechas. Se excluyen archivos y operaciones pendientes de conciliación. Se emplean cuentas sintéticas y datos desechables.
