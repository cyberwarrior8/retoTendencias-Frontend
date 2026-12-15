# FE-01-01 · Navegación y componentes React

Referencia RNF-005 del 15 de diciembre de 2026. [Arquitectura de referencia](https://github.com/Camelliafara/reto-skill/blob/9f7e80a/orchestration/referencia/ARQUITECTURA_CODIGO_FRONTEND.md). El mapa de perfiles adicionales de [la propuesta inicial](README.md) sigue siendo orientativo. Esta versión sustituye al HTML para las nuevas integraciones.

## Recorrer el ejemplo

| Perfil | Rutas | Acciones visibles |
|---|---|---|
| Planificador | #requerimientos, #correcciones, #catalogo, #techos | Editar el comentario de un borrador u observado. Los demás registros se consultan. |
| Aprobador de área | #bandeja, #techos | Revisar el requerimiento en revisión de su área. |

Seleccionar un nombre para consultar origen y revisión. En móvil, abrir Ver trimestres. Probar la búsqueda, la segunda página y un enlace ajeno. El pie permite simular ocho estados. Para probar el descarte, escribir un comentario, cerrar el diálogo y cambiar institución, ejercicio o perfil. Escape conserva el contexto. Confirmar descarta todos sus borradores. Una recarga, denegación o sesión vencida elimina los comentarios en memoria.

## Decisiones de implementación

- main inyecta el adaptador local v1 de tests/fixtures. Las rutas por fragmento en app/routes admiten enlaces directos y navegación del navegador sin dependencia adicional. app/layouts compone el menú y mantiene alcance y borradores por ruta y registro. Las capacidades del ejemplo se resuelven en el adaptador.
- Los módulos exponen sus entradas por index.ts o index.tsx. La tabla y su edición pertenecen a requisitions. Catálogo y presupuesto son vistas de referencia. Los importes de prueba llegan formateados en DOP, sin cálculos de cliente.
- El kit React de shared/ui ofrece Badge, Notice, Dialog, Field, ErrorSummary, Pager, Summary y Timeline. Formularios controlados con estado local, dialog nativo, etiquetas persistentes y devolución del foco. La galería DOM histórica no es una dependencia.
- shared/theme usa tipografía de sistema, superficies opacas, un acento, foco visible y variantes oscuras y de contraste. Se aplicaron las guías de [dickwu](https://github.com/dickwu/apple-design-skill/tree/eb3fb3a0dccdd957c53a48a28c258cd9163d942b) y [KanishkRanjan](https://github.com/KanishkRanjan/apple-design-skill/tree/2758a68abb13766b6e6904c8686a57c8973f3b8e) para producto web. Hasta 760 px se muestran estado e importe anual con desglose desplegable. En escritorio hay tres filas por página, encabezados agrupados y cifras tabulares alineadas a la derecha.
- Propuesta sin API, sesión real, almacenamiento duradero ni escrituras. Los selectores son simuladores. FE-02-01 conectará identidad y autorización efectiva. Las decisiones de permisos y presupuesto permanecen sujetas al contrato. No se consume aún una revisión de OpenAPI.

## Verificación local

Desde la raíz, npm ci y npm run build (TypeScript estricto y Vite) pasaron. npm test pasó 2 casos de rutas y capacidades. Con Chromium instalado (npx playwright install chromium), npm run test:e2e pasó 6 recorridos. Incluyen 16 combinaciones de rol y estado, formulario único, validación y foco, descarte o cancelación, enlace denegado, filtro, paginación, saldo cero, ausencia de techo, historial largo y desglose móvil. Axe no detectó infracciones con wcag2a, wcag2aa, wcag21a y wcag21aa en las vistas analizadas. Pendientes lector de pantalla, zoom real y revisión independiente. No hay script de lint en la base de ensayo.

[320 px](layout-320.png) · [390 px con contraste aumentado](layout-390.png) · [834 px oscuro](layout-834.png) · [1440 px](layout-1440.png)

## Regresiones de teclado de la revisión de 0cb3c4a

Ambos casos de tests/e2e/focus.spec.ts fallaron antes de corregirlos y pasaron después en Chromium.

- Al llegar al extremo con Enter, el foco quedaba en un botón deshabilitado. Ahora pasa al grupo de paginación y Tab alcanza Anterior en la última página o Siguiente en la primera.
- Al activar Limpiar búsqueda con Enter, desaparecía el botón y se perdía el foco. Ahora vuelve al campo vacío y se puede escribir otra consulta sin pulsar Tab.
