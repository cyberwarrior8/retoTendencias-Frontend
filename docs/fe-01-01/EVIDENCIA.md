# Evidencia FE-01-01

2026-12-08 · Prueba local de prototipo sintético. Revisión de Engels pendiente.

## Reproducir

Requiere Node y Chromium compatible con Playwright. Se reutilizan las dependencias bloqueadas del ensayo ORQ-02-02, sin añadir paquetes al frontend. Desde esta carpeta:

```powershell
node verify.cjs D:\reto-skill\orchestration\entorno\frontend\validacion-orq-02-02\node_modules
```

El argumento puede apuntar a otra instalación de las mismas dependencias. El script inicia y cierra su propio servidor en loopback con puerto efímero y escribe tres capturas. Versiones: las de package-lock.json del ensayo. No requiere servicios institucionales.

## Resultado observado

- PASS salto al contenido con Tab y Enter.
- PASS ambos perfiles: navegación mediante teclado, validación de campo requerido, foco en error y retorno al disparador.
- PASS axe WCAG 2.1 A/AA: 2 perfiles × 8 estados, sin violaciones detectadas.
- PASS aprobador visita ruta de planificador: denegación sin tabla ni acciones.
- PASS cambio de institución: retira formulario y descarta comentario del contexto anterior.
- PASS anchos 320, 375 y 1280 px: sin desbordamiento de página, axe sin violaciones; la tabla usa desplazamiento horizontal propio.
- PASS sin errores JavaScript durante los recorridos.
- Inspección visual de la captura móvil de 375 px: controles apilados, contexto legible, estado textual y tabla contenida en su región desplazable.

La prueba descubrió un conflicto entre el fragmento del enlace «Saltar al contenido» y el router de demostración. Corregido: el enlace enfoca main sin cambiar la ruta. La primera aserción conserva esta regresión.

No se afirma certificación WCAG completa ni seguridad de backend. Pendientes de revisión humana: lector de pantalla, zoom real 200/400%, tablas largas y permisos definitivos. No hay escrituras ni integración; ESC-001/005 y concurrencia corresponden a FE-02-01 y tarjetas funcionales.

## Entrega para revisión

Rama frontend: `feature/fe-01-01-navegacion-componentes`. Archivos: index.html, styles.css, prototype.js, README.md, verify.cjs y capturas preview-*.png.
Abrir index.html para recorrer el prototipo. Revisar los dos perfiles y la matriz de rutas/capacidades propuesta antes de cerrar FE-01-01. La revisión independiente de Engels sigue pendiente.
