# Acceso y diseño del portal PACC

## Entradas

Desde el backend, ejecute `python infra/dev.py up` para aplicar la migración 039 y publicar el gateway en el puerto 15080. Desde el frontend, siga el [arranque local](../README.md). Las cuentas de ejemplo pertenecen al entorno sintético.

| Ruta | Prueba | Resultado |
| --- | --- | --- |
| [Institución](http://localhost:5173/institucion) o `/` | A o Institución A, usuario planificador-a | Marca verde junto a la institución. El botón se habilita cuando se completa el usuario o correo. |
| [Institución](http://localhost:5173/institucion) | Institución inexistente, inactiva o nombre ambiguo | Cruz roja y mensaje de texto. Se bloquean el botón y el envío con Intro. |
| [Plataforma](http://localhost:5173/plataforma) | Usuario plataforma | Acceso al registro de instituciones con la cuenta de administración global. |

El campo de institución acepta la sigla registrada o el nombre completo, sin distinguir mayúsculas y omitiendo espacios exteriores. Al escribir se cancela la consulta anterior y se espera 320 ms. La búsqueda en PostgreSQL devuelve solo el código de una coincidencia activa y única. Un fallo de red conserva el texto, permite reintentar y mantiene deshabilitado el envío. La institución se verifica de nuevo al continuar.

El portal pasa el usuario o correo como sugerencia a Keycloak, donde se introduce la contraseña y, cuando corresponde, el segundo factor. Cada pestaña conserva su selección. En el retorno y al recargar, el servicio de identidad comprueba la entrada y la membresía de la cuenta autenticada. Si la cuenta pertenece a B y se eligió A, o se cruza una cuenta institucional con la entrada de plataforma, se deniega el acceso. La selección de una institución por sí sola no concede permisos.

## Criterios de interfaz

Se aplicaron [apple-design de dickwu](https://github.com/dickwu/apple-design-skill/tree/eb3fb3a0dccdd957c53a48a28c258cd9163d942b) y [apple de KanishkRanjan](https://github.com/KanishkRanjan/apple-design-skill/tree/2758a68abb13766b6e6904c8686a57c8973f3b8e) al portal administrativo en español.

- Las entradas comparten tipografía, espaciado, campos y una acción principal. Las ilustraciones propias distinguen el edificio institucional de las torres de plataforma. En móvil, la escena ocupa una franja superior.
- El estado se comunica con texto, símbolo y color. Los controles conservan el foco visible. La interfaz contempla apariencia oscura, mayor contraste y movimiento reducido.
- La navegación agrupa los módulos por tarea y muestra únicamente las opciones de la sesión. En Mis requerimientos se filtran los borradores recibidos por identificador, año, departamento o periodo. La búsqueda no altera el ámbito de la consulta.
- La vista de referencia en modo demo permite filtrar por estado y conserva las columnas trimestrales. Sus filas son simuladas. Las reglas de importes, aprobaciones, visibilidad y disponibilidad presupuestaria siguen el SRS de PACC.

## Referencias de compras

La búsqueda en GitHub por PACC y Plan Anual de Compras y Contrataciones no identificó una implementación específica con licencia abierta, amplia adopción y mantenimiento sostenido. Se estudiaron los filtros y las acciones de la [bandeja de solicitudes de cotización de Odoo](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/purchase/manage_deals/rfq.html), los estados de la [solicitud de materiales de ERPNext](https://docs.frappe.io/erpnext/material-request) y el flujo de [solicitudes de compra de OCA](https://github.com/OCA/purchase-workflow/tree/18.0/purchase_request). Se conservaron los estados y términos propios del SRS.

## Reproducción

Con las dependencias de [FE-02-01](FE-02-01.md), las de QA-01-02 del backend y los proyectos .NET compilados, ajuste la ruta al backend y ejecute desde el frontend en PowerShell.

```powershell
npm run build
npm test
npm run test:e2e -- --workers 1
$env:PACC_GATEWAY = "1"
python -B tests/fixtures/entradas.py ../retoB
python -B tests/fixtures/aislamiento.py ../retoB
```

Para binarios Release, defina también `$env:PACC_TEST_RELEASE = "1"`. Las pruebas de integración crean datos y cuentas temporales. La [suite de entradas](../tests/oidc/entries.spec.ts) cubre respuestas tardías, fallos y reintento, cruces entre cuentas, teclado, análisis con axe y anchos de 320, 390, 834 y 1440 píxeles. A 320 píxeles amplía el texto al 200 %. La prueba de aislamiento usa dos instituciones y comprueba las exportaciones, los adjuntos y la auditoría.
