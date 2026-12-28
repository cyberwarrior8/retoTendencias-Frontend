# Cómo reconocer un trámite y recuperar su referencia

## Criterio de lectura

El encabezado muestra el dato con que una persona reconoce la operación. Al abrir **Referencias** se puede seleccionar y copiar cada clave completa con el teclado. Si el navegador deniega el portapapeles, queda seleccionada para la copia manual. La interfaz conserva las claves de 64 bits como texto. Un número abreviado nunca se convierte en el destino de una operación.

### Inventario de pantallas

| Pantalla | Para decidir | Para localizar o verificar |
| --- | --- | --- |
| Organización | Tipo, código, nombre y responsable. El cierre identifica el nivel por código y nombre. | Búsqueda por código, parte del nombre o ID con historial. La ficha y el cierre conservan el ID. Los homónimos en el mismo ámbito se distinguen al elegir. |
| Periodos | Ejercicio, vigencia y fechas de captura. La confirmación identifica el intervalo y la revisión. | Referencia del periodo en su fila. |
| Mi acceso | Perfil, institución y departamento con su código según el alcance de la sesión. | Clave del departamento si hay restricción de unidad. |
| Usuarios | Persona, correo, rol y unidad. | Ficha con las claves de usuario y departamento. La selección continúa usando la clave de la opción. |
| Requerimientos | Ejercicio, fechas, departamento, datos de cabecera, revisión y monto. | Búsqueda por clave íntegra, abreviatura, fecha o unidad. Referencias de cabecera y líneas. Las discrepancias muestran la propuesta y el dato vigente. |
| Correcciones | Unidad, intervalo, estado, revisión y observación. | Filtro por estado, consulta de la referencia completa y apertura por requerimiento. El historial conserva la identidad del autor de cada acción. |
| Avisos | Acción, revisión, fecha, unidad, estado de entrega y lectura. | Número abreviado de solicitud y claves completas de aviso y solicitud. |
| Aprobaciones | Unidad, fechas, importe y revisión. | Claves de la solicitud y de su contexto en cola y detalle. Las decisiones conservan la revisión esperada. |
| Consolidación | Departamento, criterios, códigos de insumo y montos en vista previa y grupos. | Solicitudes y líneas completas en el origen, con proyecto y fuente si constan. |
| Versiones | Número de versión, estado, fecha de corte, importe, revisiones y decisiones. | Referencias de creación, publicación y decisión. La comparación identifica los grupos y aportes originales. Una recuperación admite cambios en las etiquetas de departamento, proyecto y fuente y verifica los valores y claves del contenido. |
| Compras | Rubro, unidad solicitante, trimestre, fechas, expediente, proceso PC y solicitud SC. | Búsqueda por datos de línea y número de trámite. Operaciones confirmadas en la ficha. Registros de ejecución y carga en su detalle. |
| Reportes | Año, moneda, fechas, departamentos y totales del corte seleccionado. | Referencias de los filtros aplicados y del origen de cada registro. Se conserva el formato de exportación. |

Las claves de operaciones sin confirmar permanecen visibles para su conciliación. Los números de trámite, versiones, revisiones, códigos oficiales y autores de la cronología siguen identificando hechos de negocio. Las etiquetas de directorio son orientativas al consultar, incluso en periodos pasados. Si faltan, la interfaz utiliza las claves originales sin inventar nombres. Cuando dos opciones tienen el mismo nombre se mantiene una referencia para distinguirlas. Esto incluye los niveles históricos, las diferencias entre versiones y las propuestas en conflicto al editar cabeceras o líneas.

## Verificación

- Con ambos repositorios preparados, ejecutar `npm run build` y `npm test`. Los casos unitarios comprueban la recuperación de claves extensas, homónimos, fechas entre años y respuestas sin contexto.
- En el backend, ejecutar `python -B tests/Pacc.IntegrationTests/qa_roles_web.py ../retoF` para perfiles de consulta y gestión. En el portal, ejecutar `python -B tests/fixtures/requerimientos.py ../retoB cabecera` y `python -B tests/run_approvals.py ../retoB`.
- Ejecutar `python -B tests/fixtures/organizacion.py ../retoB` para probar las coincidencias de códigos y nombres en una base nueva. Cada ejecución genera sus propios niveles y el código 11. Reservar el puerto 5211 en un turno distinto al de `qa_roles_web.py`.
- Para las demás suites se usa `python -B tests/fixtures/<nombre>.py ../retoB`. Comprobar `calendario`, `corrections`, `notificaciones`, `consolidacion`, `versiones`, `cu040`, `compras`, `ejecucion`, `panel` y `reportes`. Usar copias locales de los repositorios y datos sintéticos.
- Verificar que al cambiar de institución desaparecen los textos y las claves de la sesión anterior. Abrir una referencia con Intro, usar Copiar mediante el teclado y comprobar que el valor corresponde al elemento elegido. En móvil, comprobar etiquetas largas, focos y desbordamiento horizontal.

El portal usa el [contrato de la API](../src/shared/api/contract/openapi.d.ts). El contexto solo se consume para presentar los resultados y filtrar las filas ya recibidas.
