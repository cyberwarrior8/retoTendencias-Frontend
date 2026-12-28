# Continuar un formulario

«Guardar para después» conserva lo escrito en la pestaña actual, incluso si faltan campos obligatorios. El botón no ejecuta la operación del portal. Para continuar se vuelve a abrir la misma acción sobre el mismo registro. La papelera elimina la copia temporal y deja el formulario abierto. Al confirmar la operación se retira la copia correspondiente.

Las copias de esta pestaña sobreviven a una recarga durante la misma sesión. Se descartan al salir, caducar el acceso, cambiar de cuenta o iniciar una sesión nueva. Se restringen al usuario, la institución, el departamento, el perfil y los permisos verificados. Una revisión diferente impide aplicar la copia. La selección vigente y las restricciones del servidor se vuelven a comprobar. No se conservan contraseñas, confirmaciones, tokens, archivos ni sus contenidos. Es necesario elegir el archivo de nuevo.

## Cobertura

| Módulo | Acciones |
| --- | --- |
| Instituciones | Alta, edición, primer administrador y moneda del próximo ejercicio |
| Usuarios y roles | Alta con acceso inicial, perfil y permisos de cuentas activas o pendientes |
| Organización | Creación y edición por nivel y superior |
| Periodos | Fechas por ejercicio y motivo de suspensión o reanudación |
| Catálogo | Alta y modificación del insumo y de sus referencias vigentes |
| Techos | Importe por ejercicio, moneda y ámbito, clasificadores y combinaciones |

## Comprobación

Las pruebas unitarias de `forms.test.ts` cubren aislamiento, revisión, datos dañados, falta de espacio y borrado. Los recorridos de `entries`, `institutions`, `users`, `organization` y `periods` comprueban formularios incompletos, recuperación al abrir, recarga, rechazo, confirmación y cierre. Las pruebas de catálogo, clasificadores y techos verifican que cada formulario recupera sus propias opciones e importes. Se emplean cuentas sintéticas y datos desechables.
