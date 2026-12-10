# FE-01-01 · Navegación y componentes comunes

Fecha: 2026-12-08. Autor: Fernando. Revisión independiente pendiente: Engels.
Requisito: RNF-005. Estado: propuesta de diseño verificable, sin autenticación ni API.

Abrir `index.html` en el navegador. Para pruebas automatizadas, ejecutar verify.cjs; inicia su propio servidor temporal.
Los selectores de perfil/estado son herramientas de demostración; no aparecerán como controles de autorización en producción. Todos los datos son sintéticos. El prototipo no guarda operaciones; conserva comentarios demo en memoria por pantalla. Antes de cambiar contexto con un borrador, permite seguir editando o descartarlo explícitamente. La recarga pierde esta memoria.

## Estructura y mapa propuesto

Cabecera → institución autorizada + ejercicio fiscal + unidad/ámbito vigente → navegación → título de pantalla → estado → datos/acciones → pie.
El contexto siempre queda visible, también durante carga y fallo. En móvil los controles se apilan, seguidos del menú y el contenido en el mismo orden del DOM.

| Perfil lógico | Menú / ruta de producto propuesta | Acciones y límites |
|---|---|---|
| Planificador | `/requerimientos`, `/correcciones`, `/catalogo`, `/techos` | Capturar/importar/editar borrador propio; corregir observaciones; enviar solo con periodo abierto y techo validado. Sin aprobar ni administrar. |
| Director / aprobador de área | `/aprobaciones/area`, `/techos` | Consultar detalle y decidir en su departamento y etapa. Fuera de ámbito: sin acción disponible. |
| Presupuesto | `/aprobaciones/presupuesto`, `/techos` | Revisar disponibilidad y decidir en etapa presupuestaria; DEC-04/05 define efecto. |
| Administrador institucional | `/administracion/institucion`, `/administracion/usuarios`, `/administracion/organizacion`, `/periodos`, `/catalogo`, `/consolidaciones`, `/versiones` | Configurar y consolidar dentro de capacidades explícitas. Administración no implica aprobar ni publicar. |
| Compras | `/pacc/publicado`, `/compras`, `/expedientes` | Abrir proceso desde línea elegible; máximo uno activo por línea. DEC-10 define elegibilidad. |
| Máxima autoridad | `/versiones/pendientes` | Consultar y aprobar versión elegible; identidad/delegación/publicación pendientes DEC-05. |
| Auditor / consulta | `/reportes`, `/auditoria` según capacidad | Solo lectura autorizada; campos sensibles, alcance y exportación pendientes de política. |
| Administrador global | `/plataforma/instituciones` | Sin acceso implícito a datos institucionales; matriz pendiente. |

Notificaciones y reportes se añaden solo con capacidades del servidor; nunca revelan conteos de otra institución. Para varios roles, componer capacidades autorizadas por ámbito, sin inferir permisos por nombre del rol. Esta matriz es propuesta funcional, no concesión definitiva.

El prototipo materializa los dos primeros mapas mediante fragmentos `#requerimientos`, `#correcciones`, `#catalogo`, `#techos`, `#bandeja`. Rutas restantes quedan especificadas para las tarjetas sucesoras, sin enlaces que prometan pantallas inexistentes.

## Recorridos prioritarios

1. Planificador: elegir contexto autorizado → Mis requerimientos → Editar → validar campos → detalle → futura acción Enviar. Observado → Correcciones → consultar motivo → corregir → reenviar revisión vigente, según DEC-05.
2. Aprobador: contexto y departamento → Bandeja de área → Revisar → origen, revisión y cuatro trimestres → futura decisión con comentario cuando aplique. Requerimiento ajeno o etapa inválida no presenta decisión.
3. Consolidación: elegibles → agrupación y exclusiones → versión y orígenes → autoridad → publicación confirmada. No confundir versión recuperada con publicada; DEC-09 pendiente.
4. Compras: línea publicada/elegible → modalidad → proceso existente o nuevo → expediente → solicitud → ejecución y documentos. No confirmar un proceso antes de respuesta autoritativa.

## Componentes y contratos de interacción

| Referencia | Reglas de implementación |
|---|---|
| ContextHeader | Institución, ejercicio, unidad y periodo visibles; selector solo con opciones autorizadas. Si hay borrador, ofrecer conservar dentro del mismo contexto o descartar explícitamente antes de cambiar. Nunca trasladar campos a otro tenant. |
| RoleNavigation | Enlaces semánticos, `aria-current=page`, sin permisos fuera de ámbito; enlace directo no autorizado produce denegación. API valida cada objeto/acción. |
| ScreenHeading / SkipLink | Un h1; salto al main; al navegar foco en título; al volver de edición foco en disparador. Sin tabindex positivo ni trampas de teclado. |
| ScreenState | Estados descritos debajo; anuncios de carga/éxito con status; errores de acción con alert sin anuncios duplicados. |
| RequirementTable | Caption con ejercicio/moneda; encabezados de fila y columna; T1–T4 bajo encabezado común; importes a la derecha. Origen accesible; 0,00 distinto de ausencia. |
| Field / ErrorSummary | Label persistente, ayuda y error asociados; conservar entradas; enfocar primer campo inválido o resumen enlazado en formularios largos. |
| ActionBar | Una primaria; etiquetas concretas. Deshabilitar por impedimento temporal con explicación; ocultar si no tiene permiso. Mostrar resultado confirmado solo con respuesta de servidor. |

Densidad propuesta: texto 16 px, controles de al menos 44 px de alto, celdas con 12 px de espacio. Tabla de referencia de una línea; tablas largas con paginación y filtros preservados. A 320 px el desplazamiento horizontal se limita a la región de tabla, accesible con teclado. Probar zoom 200% y 400%. Estados siempre con texto, nunca solo color. Paleta inicial azul #173c59, texto #172c40, fondo #f3f6fa; identidad institucional definitiva pendiente.

## Estados y recuperación

| Estado | Mensaje / acción / foco |
|---|---|
| Carga | Contexto visible, aria-busy; no acciones sobre datos previos. Respuestas tardías deben descartarse por contexto en FE-02-01. |
| Sin registros | Explicar ausencia real; ofrecer crear solo con capacidad y periodo válido. |
| Sin coincidencias | Conservar filtros y ofrecer limpiarlos. No presentar como error. |
| Error de lectura | Reintentar lectura conservando contexto/filtros; foco estable y mensaje legible. |
| Validación | Conservar datos, asociar errores, foco en campo/resumen. Nunca mostrar éxito. |
| Escritura pendiente / resultado incierto | Bloquear doble envío; consultar resultado según contrato antes de reintentar. El prototipo no ejecuta escrituras. |
| Acceso denegado / revocado | Retirar datos y acciones; sin conteos ni referencias ajenas; volver a inicio autorizado. Aplicar 403/404 según contrato acordado. |
| Sesión vencida | Retirar datos sensibles; recuperar autenticación, contexto y borrador según política de sesión. Sin afirmar guardado. |
| Conflicto de revisión | Mantener campos corregibles dentro del contexto, recargar estado vigente y comparar; no sobrescribir ni reenviar automáticamente. |
| Periodo cerrado / techo insuficiente | Explicar condición concreta; lectura permitida según capacidad; envío/aprobación no disponibles. Cero no equivale a techo sin configurar. |
| Parcial / archivo pendiente | Mostrar filas o documentos confirmados, pendientes y rechazados por separado; recuperación según contrato. |

## Decisiones técnicas propuestas

FE-02-01 puede usar React Router para rutas anidadas/retorno y un proveedor de contexto de sesión. No se añade dependencia hasta ratificar DEC-02. Estado local de formularios con React; sin almacén global adicional ni kit visual por ahora. Formularios iniciales con HTML semántico y validación accesible; evaluar biblioteca cuando la complejidad lo justifique. Tokens y mecanismo de autenticación se acuerdan con SEC-01-01. El prototipo HTML evita vincular la decisión de UX al stack aún pendiente.

## Revisión y límites

Ejecutar `verify.cjs` usando Playwright y axe del ensayo ORQ-02-02 (ver EVIDENCIA.md). Revisar además teclado manual, lector de pantalla, zoom, densidad con datos largos e identidad institucional antes de aceptar WCAG 2.1 AA. Una prueba axe no certifica cumplimiento completo.
Engels debe revisar los mapas y componentes antes de cerrar FE-01-01. Raimond/equipo confirman capacidades, DEC-02/04/05/09/10 y códigos del contrato. La seguridad de tenant, sesión y solicitudes pendientes se implementa y prueba con backend en FE-02-01; este prototipo solo demuestra presentación y recuperación local.


## Ampliación 2026-12-10

Ver `components.html` para la galería interactiva, `COMPONENTES.md` para la API de las ocho fábricas DOM reutilizables y `REGRESIONES.md` para los dos defectos reportados y la evidencia actual. La evidencia original del primer PR se conserva en EVIDENCIA.md como registro histórico.
