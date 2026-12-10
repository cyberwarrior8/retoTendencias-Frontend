# Componentes comunes · FE-01-01

2026-12-10. Catálogo ejecutable: `components.html`. Código reutilizable: `components.js`; ejemplos consumidores: `gallery.js` y el diálogo de `prototype.js`.

Las fábricas DOM se exponen en `window.PaccUI`; no requieren un framework ni una compilación. Incluir styles.css y components.js antes del consumidor. La adaptación al stack definitivo queda en FE-02-01. El consumidor conserva la responsabilidad de permisos, contexto, datos autoritativos y eventos; los componentes no autorizan operaciones ni llaman a la API.

| Fábrica / retorno | Entradas | Uso posterior |
|---|---|---|
| `statusBadge(text)` → nodo | Estado legible; siempre texto | Requerimientos, versiones, expedientes |
| `notice({title,message,urgent})` → nodo | Mensaje; urgent activa alert, en otro caso status | Carga, bloqueo, incidencia; evitar anuncios duplicados |
| `field({label,hint,value,multiline,required})` → `{node,input,setError}` | Label persistente, ayuda, valor y requisito; IDs únicos | Cabeceras, usuarios, comentarios y correcciones |
| `errorSummary(errors)` → nodo enfocable | Lista `{input,message}` de campos ya montados | Formularios largos; montar y enfocar después de validar |
| `confirmDialog({title,message,onConfirm,onCancel})` → `{open}` | Abrir una nueva instancia por interacción | Descarte explícito; Cancelar/Escape conserva entradas y devuelve foco |
| `pager({page,totalPages,onChange})` → nodo | Enteros 1 ≤ page ≤ totalPages, callback | Catálogo, bandejas, auditoría; volver a montar al cambiar página |
| `budgetSummary({label,available,currency})` → nodo | Importe ya formateado como texto o null para ausencia | Techos de institución/departamento/proyecto; no hace aritmética monetaria |
| `timeline(events)` → lista ordenada | `{date,datetime,title,detail}` por evento | Historial, revisión y procedencia; eventos ya autorizados |

`el` y `button` son utilidades de composición. Las cadenas externas se asignan con textContent. No pasar HTML como entrada. `notice` utiliza h2 y budgetSummary h3: insertarlos en una jerarquía equivalente al catálogo o adaptar la jerarquía al integrarlos.

## Ejemplo de consumo

```js
const project = PaccUI.field({label:'Proyecto', required:true});
document.querySelector('form').append(project.node);
project.setError('Selecciona un proyecto autorizado.');
project.input.focus();
```

La galería demuestra filtros locales que reinician la página al aplicar o limpiar, límites anterior/siguiente, resumen enfocable y enlaces a campos inválidos. En producto la consulta y los totales se resuelven con API; no confundir datos locales con registros persistidos.

## Borradores y contexto

En el prototipo, los comentarios viven solo en memoria por perfil/institución/ejercicio/pantalla. Al cambiar contexto con una entrada no vacía se restaura visualmente el contexto anterior y se pide descartar o seguir editando. Escape/cancelar conserva campo, menú y contexto. Confirmar descarta y cambia de contexto. Una recarga descarta la memoria; no es almacenamiento duradero. No se usan cookies ni sessionStorage. La denegación/sesión vencida limpia borradores. Un conflicto conserva el comentario y recuperar la vista mantiene la pantalla actual.

## Fuera de esta referencia

Permisos y estado de periodo definitivos; importación/adjuntos con progreso real; sincronización de filtros con URL de producto; librería React/TypeScript; autenticación; calendario fiscal y cálculo monetario. Las decisiones abiertas se mantienen en DEC-02/04/05/09/10 del plan.
