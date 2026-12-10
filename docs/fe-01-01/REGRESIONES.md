# FE-01-01 · Defectos y evidencia de ampliación

2026-12-10. Vía local con Playwright/Chromium y axe del ensayo ORQ-02-02. Sin API, sin datos reales. PR anterior #1 ya fusionado; ampliación sobre main en `feature/fe-01-01-componentes-ampliados`.

## DEF-FE-001 · P2 · Formulario duplicado

- Fuente: revisión aportada por el usuario en captura el 2026-12-10.
- Reproducción anterior: pulsar Editar/Revisar dos veces; aparecen IDs repetidos, el segundo botón Volver no cierra su panel y la validación puede alcanzar el primer campo.
- Cambio: reutilizar y enfocar el único formulario abierto, sin insertar otro panel.
- Regresión: para ambos perfiles, abrir dos veces, comprobar un único comentario, validar vacío, corregir, volver y comprobar retorno de foco al disparador.
- Resultado observado: PASS.

## DEF-FE-002 · P3 · Pérdida silenciosa de borrador

- Fuente: misma revisión del usuario.
- Reproducción anterior: escribir comentario y cambiar institución; se borra sin confirmación, distinto del contrato documentado.
- Cambio: diálogo modal nativo con Seguir editando/Escape y Descartar y continuar. Mantener contexto anterior hasta confirmar. La misma protección se aplica a perfil y ejercicio.
- Regresión: escribir, cambiar institución, verificar contexto anterior, cancelar con Escape y comprobar entrada conservada; repetir y confirmar, comprobar nuevo contexto sin el comentario anterior.
- Resultado observado: PASS.

## Correcciones relacionadas

- Borradores en memoria por contexto y pantalla: Correcciones no comparte comentario con Mis requerimientos. Una página en conflicto conserva la entrada al recuperar su vista.
- Recuperar un error/conflicto ya no envía siempre a inicio; denegación y sesión sí vuelven al inicio autorizado de demostración.
- La prueba cierra el servidor aunque falle el lanzamiento del navegador.

## Ejecución reproducible

Desde docs/fe-01-01:

```powershell
node verify.cjs D:\reto-skill\orchestration\entorno\frontend\validacion-orq-02-02\node_modules
```

No instalar dependencias en este repo: se usa el node_modules y lock del ensayo ORQ-02-02. Sustituir el argumento por otra ubicación equivalente si corresponde. El script crea un servidor temporal y cierra navegador/servidor al acabar.

Resultados: PASS salto al contenido; ambos perfiles con teclado/validación/foco; 16 combinaciones perfil/estado con axe sin violaciones; ruta ajena denegada; descarte y cancelación; formulario único; borradores por pantalla; recuperación en ruta; galería con resumen y enlaces de error, diálogo/Escape/foco, paginación y filtros, cero frente a ausencia, cadenas como texto; axe y reflujo a 320/375/1280 px; sin errores JS.

Capturas: preview-*.png para navegación; components-*.png para galería. Inspección visual de 375 y 1280 px: sin solapamientos, tarjetas y campos legibles, estados textuales. La captura de galería muestra datos introducidos por el propio ensayo.

Pendientes: revisión independiente de Engels, lector de pantalla, zoom real y contrato de permisos. Axe no acredita por sí solo WCAG completo. Las pruebas son de presentación/estado local; no demuestran aislamiento del servidor ni persistencia institucional.
