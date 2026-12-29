# Acceso y diseño del portal PACC

## Identidad visual PACC 09 v2

El portal y el tema de identidad incluyen recursos locales derivados del mismo PNG transparente. En el backend se conserva el [original aprobado](https://github.com/cyberwarrior8/retoTendencias-Backend/blob/main/infra/brand/PACC-09-v2.png). Ambas entradas usan la misma imagen y conservan sus ilustraciones y controles propios.

| Superficie | Más de 800 px | Hasta 800 px |
|---|---|---|
| Acceso, espera y errores | 64 × 64 px | 48 × 48 px |
| Portal y demostración | 44 × 44 px | 40 × 40 px |

La marca se reconoce por su nombre accesible PACC y por la abertura entre la A y la segunda C. Conserva el fondo transparente sobre superficies claras. En ilustraciones, modo oscuro y contraste alto se apoya sobre blanco. Si no carga la imagen se muestra el nombre del producto. Los iconos de pestaña (16, 32 y 48 px) y de marcador móvil (180 px) están en `public/brand/`.

Al cambiar de versión, publicar primero el tema de identidad y después los recursos del portal. Confirmar la vista en una pestaña nueva y al recargar una anterior. Conservar los logotipos que cada institución sube en Instituciones y el icono funcional de capas del menú. Para revertir, restaurar las dos versiones de los recursos y sus plantillas.

## Tema del portal

El engranaje de la cabecera abre Configuración. En Apariencia, el selector «Tema» ofrece «Claro», «Oscuro» y «Seguir al sistema». Una cuenta nueva comienza en claro incluso si el equipo usa el modo oscuro. Solo la tercera opción reacciona a cambios del sistema. El cambio se aplica al instante. Si hay un borrador al abrir Configuración, se puede seguir editando o confirmar que se descarte.

La selección se guarda en este navegador para la cuenta y la institución. La clave local usa una huella del emisor, la institución y el sujeto. Los valores almacenados se limitan a `light`, `dark` y `system`. Las pestañas de la misma cuenta se sincronizan. Si el navegador no permite guardar la elección, se informa en pantalla. Al borrar los datos del sitio se vuelve al modo claro.

Antes de identificar la cuenta, ambas entradas usan la última elección del navegador. Al abrir Keycloak se transmite solo la preferencia visual en `pacc_tema`. Después del acceso se recupera la selección propia. No hay sincronización entre dispositivos.

Se comprueba con `npm test`, `npm run test:e2e` y `python tests/fixtures/entradas.py ../retoB`. Esta última prueba usa el tema PACC actualizado en Keycloak. Para revertir, restaure el portal y los archivos del tema anterior. No hay cambios en los datos de la institución.

## Entradas

Desde el backend, ejecute `python infra/dev.py up` para aplicar las migraciones vigentes y publicar el gateway en el puerto 15080. Desde el frontend, siga el [arranque local](../README.md). Las cuentas de ejemplo pertenecen al entorno sintético.

| Ruta | Prueba | Resultado |
| --- | --- | --- |
| [Institución](http://localhost:5173/institucion) o `/` | A o Institución A, usuario planificador-a | Marca verde junto a la institución. El botón se habilita al completar también el usuario y la contraseña. |
| [Institución](http://localhost:5173/institucion) | Institución inexistente, inactiva o nombre ambiguo | Cruz roja en el campo. Se bloquean el botón y el envío con Intro. |
| [Plataforma](http://localhost:5173/plataforma) | Usuario plataforma | Acceso al registro de instituciones con la cuenta de administración global. |

El campo de institución acepta la sigla registrada o el nombre completo, sin distinguir mayúsculas y omitiendo espacios exteriores. Al escribir se cancela la consulta anterior y se espera 320 ms. La búsqueda en PostgreSQL devuelve solo el código de una coincidencia activa y única. Un fallo de red conserva el texto, permite reintentar y mantiene deshabilitado el envío. La institución se verifica de nuevo al continuar.

Cada entrada abre el tema PACC de Keycloak por su propia URL, también con barra final. Los formularios y las páginas de error conservan el ámbito elegido y no ofrecen enlaces al otro portal. «Usar otra cuenta» pertenece al acceso institucional. El usuario o correo y la contraseña se introducen una sola vez en el mismo formulario. Keycloak recibe las credenciales y solicita el segundo factor cuando corresponde.

Cada pestaña conserva su selección. Si se interrumpe el retorno, una referencia temporal de la pestaña identifica la entrada para el reintento. Se descarta al volver y no otorga permisos. En el retorno y al recargar, el servicio de identidad comprueba la entrada y la membresía de la cuenta autenticada. Si la cuenta pertenece a B y se eligió A, o se cruza una cuenta institucional con la entrada de plataforma, se deniega el acceso.

Cada identificación abre **Mi acceso**. En Configuración, solo las cuentas institucionales ofrecen «Cambiar cuenta». Esta acción pide identificarse en esa pestaña y abre Mi acceso, aunque el nuevo perfil también pueda abrir el módulo previo. Recargar una sesión vigente conserva el módulo autorizado. «Cerrar sesión» se aplica a todas las pestañas que comparten esa sesión. [Pruebas y alcance de ambas acciones](FE-02-01.md#configuración).

## Criterios de interfaz

Se aplicaron [apple-design de dickwu](https://github.com/dickwu/apple-design-skill/tree/eb3fb3a0dccdd957c53a48a28c258cd9163d942b) y [apple de KanishkRanjan](https://github.com/KanishkRanjan/apple-design-skill/tree/2758a68abb13766b6e6904c8686a57c8973f3b8e) al portal administrativo en español.

- Las entradas comparten tipografía, espaciado, campos y una acción principal. Las ilustraciones propias distinguen el edificio institucional de las torres de plataforma. En móvil, la escena ocupa una franja superior.
- La verificación institucional se muestra dentro del campo, sin una línea de texto debajo. Los iconos distinguen búsqueda, coincidencia, ausencia y reintento. El lector de pantalla anuncia el resultado. Los controles conservan el foco visible. La interfaz contempla apariencia oscura, mayor contraste y movimiento reducido.
- La navegación agrupa los módulos por tarea y muestra únicamente las opciones de la sesión. En Mis requerimientos se filtran los borradores recibidos por identificador, año, departamento o periodo. La búsqueda no altera el ámbito de la consulta.
- La vista de referencia en modo demo permite filtrar por estado y conserva las columnas trimestrales. Sus filas son simuladas. Las reglas de importes, aprobaciones, visibilidad y disponibilidad presupuestaria siguen el SRS de PACC.

## Portal después de iniciar sesión

El portal genera el menú y el acceso principal a partir de las secciones autorizadas. En **Mi acceso** se ven la institución, el perfil, el alcance y, si se eligió, el ejercicio fiscal. La entrada y el panel de cada perfil comparten su ilustración. La institución muestra un edificio bajo de oficinas con plaza y escalinata. La plataforma mantiene sus torres. Cuando el formulario de acceso está disponible, quedan visibles el título y las etiquetas sin repetirlos en instrucciones. La pista «Sigla o nombre» indica las dos formas de buscar la institución. Las vistas de trabajo reservan el espacio para los datos.

- En pantallas estrechas, **Mostrar todos los módulos** despliega los grupos. Escape contrae el menú y devuelve el foco al botón. La sección activa sigue visible al cambiar el ancho de la ventana.
- La lista de borradores separa la referencia, el total anual con moneda y las acciones de cada fila. **Detalle trimestral** conserva el desglose T1–T4. El buscador opera sobre los borradores del ámbito actual.
- En Organización, **Nuevo nivel** es la acción principal. **Editar** actúa sobre la selección. La inactivación pide confirmación y permite cancelar. En el historial del plan la versión actual indica **Seleccionada** tanto en pantalla como en su nombre accesible.
- La [hoja compartida](../src/shared/theme/styles.css) define texto base de 17 px en el área de trabajo, subtítulos de 15 px y campos de 16 px a escala normal. Los tamaños de texto se expresan en rem. Los controles de uso frecuente tienen al menos 44 px de alto. Los filtros y las listas se adaptan al espacio del módulo. Las superficies de datos son opacas.

### Comprobación del portal

La [prueba de navegación](../tests/oidc/portal.spec.ts) usa cuentas de ensayo con Keycloak y datos desechables detrás del gateway. Recorre los enlaces de cada perfil con el teclado y comprueba la página activa, el número de acciones principales y el ancho del documento. El conjunto actual abarca 17 secciones en 33 combinaciones de perfil y sección.

| Entorno | Perfiles | Cobertura adicional |
| --- | --- | --- |
| [Entradas](../tests/fixtures/entradas.py) | Plataforma, administrador y planificador | Instituciones, usuarios, organigrama, calendario, catálogo, techos, planes y requerimientos |
| [Interfaz](../tests/fixtures/interfaz.py) | Director, compras y auditor | Aprobaciones, expedientes, versiones publicadas, ejecución, reportes y auditoría. Comprueba los saldos antes y después |

Se prueban anchos de 1440 y 390 px en claro, 834 px en oscuro y 320 px con más contraste y texto al 200 %. Se solicita movimiento reducido. Las tres primeras variantes incluyen un análisis automático de axe con reglas WCAG 2.0 y 2.1 A y AA. La misma suite abre con el teclado los formularios de institución, usuario, nivel organizativo, insumo y requerimiento. Comprueba el reflujo y ejecuta axe a 834 y 320 px. No se simula el uso de un lector de pantalla.

La comprobación de colores sobre los valores de la hoja compartida dio un mínimo de 5,40 a 1 para 69 combinaciones de texto y fondo, y de 3,56 a 1 para 18 combinaciones de contornos de campo y fondo. Se incluyeron el modo oscuro, el contraste aumentado y los estados de éxito, advertencia y error. Son mediciones de la paleta y no certifican por sí solas la accesibilidad de una página.

## Referencias de compras

La búsqueda en GitHub por PACC y Plan Anual de Compras y Contrataciones no identificó una implementación específica con licencia abierta, amplia adopción y mantenimiento sostenido. Se estudiaron los filtros y las acciones de la [bandeja de solicitudes de cotización de Odoo](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/purchase/manage_deals/rfq.html), los estados de la [solicitud de materiales de ERPNext](https://docs.frappe.io/erpnext/material-request) y el flujo de [solicitudes de compra de OCA](https://github.com/OCA/purchase-workflow/tree/18.0/purchase_request). Se conservaron los estados y términos propios del SRS.

## Reproducción

Con las dependencias de [FE-02-01](FE-02-01.md), las de QA-01-02 del backend y los proyectos .NET compilados, ajuste la ruta al backend y ejecute desde el frontend en PowerShell.

```powershell
npm run build
npm test
npm run test:e2e -- --workers 1
$env:PACC_GATEWAY = "1"
# Opcional. Guardar capturas en test-results/portal y test-results/formularios
$env:PACC_CAPTURAS = "1"
python -B tests/fixtures/entradas.py ../retoB
python -B tests/fixtures/interfaz.py ../retoB
python -B tests/fixtures/cu030.py ../retoB
python -B tests/fixtures/cu040.py ../retoB
python -B tests/fixtures/cu050.py ../retoB
python -B tests/fixtures/panel.py ../retoB
python -B tests/fixtures/aislamiento.py ../retoB
```

Para binarios Release, defina también `$env:PACC_TEST_RELEASE = "1"`. Las pruebas de integración crean datos y cuentas temporales. La [suite de entradas](../tests/oidc/entries.spec.ts) cubre respuestas tardías, fallos y reintento, cruces entre cuentas, teclado, análisis con axe y anchos de 320, 390, 834 y 1440 píxeles. A 320 píxeles amplía el texto al 200 %. La prueba de aislamiento usa dos instituciones y comprueba las exportaciones, los adjuntos y la auditoría.
