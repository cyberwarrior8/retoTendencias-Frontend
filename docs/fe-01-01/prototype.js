'use strict';
// Fixtures de diseño. No representan identidad ni autorización de producción.
const $ = (id) => document.getElementById(id);
const routes = {
  planificador: [['requerimientos', 'Mis requerimientos'], ['correcciones', 'Correcciones'], ['catalogo', 'Catálogo'], ['techos', 'Techos y disponibilidad']],
  aprobador: [['bandeja', 'Bandeja de área'], ['techos', 'Techos y disponibilidad']],
};
let active = '';
// Borradores solo en memoria, separados por contexto y pantalla; no dependen de storage.
const drafts = new Map();
const draftKey = () => [context.perfil, context.institucion, context.ejercicio, active].join('|');
const readDraft = () => drafts.get(draftKey()) || '';
const writeDraft = value => drafts.set(draftKey(), value);
let context = Object.fromEntries(['perfil','institucion','ejercicio'].map(id => [id,$(id).value]));
function render(focus = false) {
  const allowed = routes[$('perfil').value];
  const requested = location.hash.slice(1) || allowed[0][0];
  const route = allowed.find(([id]) => id === requested);
  active = requested;
  $('menu').replaceChildren(...allowed.map(([id, label]) => {
    const a = document.createElement('a'); a.href = '#' + id; a.textContent = label;
    if (id === active) a.setAttribute('aria-current', 'page');
    return a;
  }));
  $('contexto').textContent = `${$('institucion').value} / Ejercicio ${$('ejercicio').value} / Departamento Compras internas (demo)`;
  $('titulo').textContent = route ? route[1] : 'Acceso denegado';
  $('aviso').textContent = '';
  const panel = $('pantalla'); panel.removeAttribute('aria-busy');
  const state = route ? $('estado').value : 'denegado';
  if (state === 'sesion' || state === 'denegado') drafts.clear();
  const states = {
    carga: ['Cargando información', 'El contexto permanece visible. No hay acciones disponibles durante la lectura.'],
    vacio: ['Todavía no hay registros', 'No existen registros en este contexto de demostración.'],
    filtro: ['Sin coincidencias', 'Ningún registro coincide con los filtros. Limpia los filtros para recuperar la lista.'],
    error: ['No se pudo cargar la información', 'Puedes reintentar la lectura. No se ha confirmado ningún cambio.'],
    denegado: ['Acceso denegado', 'Tu perfil no permite consultar esta pantalla en el contexto actual. No se muestran datos ni conteos.'],
    conflicto: ['La revisión ha cambiado', 'Consulta el estado vigente antes de decidir. Las entradas corregibles se conservan; no se reenvía ninguna acción.'],
    sesion: ['La sesión ha vencido', 'En el producto se solicitará autenticación antes de retomar el contexto autorizado. No se confirma ninguna operación.'],
  };
  if (states[state]) {
    const [title, text] = states[state];
    panel.innerHTML = `<section class="panel"><h2>${title}</h2><p>${text}</p></section>`;
    if (state === 'carga') panel.setAttribute('aria-busy', 'true');
    if (['error', 'filtro', 'denegado', 'conflicto', 'sesion'].includes(state)) {
      const b = document.createElement('button');
      b.textContent = state === 'denegado' ? 'Volver a mi inicio' : state === 'filtro' ? 'Limpiar filtros (demo)' : 'Recuperar vista (demo)';
      b.onclick = () => {
        $('estado').value = 'listo';
        if (!route || state === 'denegado' || state === 'sesion') {
          history.replaceState(null, '', '#' + allowed[0][0]);
        }
        render(true);
      };
      panel.firstChild.append(b);
    }
    if (state === 'conflicto') {
      const label = document.createElement('label'); label.textContent = 'Comentario conservado (demo)';
      const input = document.createElement('textarea'); input.value = readDraft();
      input.oninput = () => writeDraft(input.value); label.append(input); panel.firstChild.append(label);
    }
  } else if (['requerimientos', 'correcciones', 'bandeja'].includes(active)) {
    const approving = $('perfil').value === 'aprobador';
    const status = approving ? 'En Revisión' : active === 'correcciones' ? 'Observado' : 'Borrador';
    panel.innerHTML = `<section class="panel"><h2>Requerimiento REQ-DEMO-001</h2><p><span class="badge">${status}</span> · Periodo abierto (demo) · Revisión 1</p><p>Origen: Departamento Compras internas / REQ-DEMO-001. Moneda de prueba: DOP.</p><div class="table-scroll" role="region" aria-label="Detalle trimestral, desplazar horizontalmente" tabindex="0"><table><caption>Detalle trimestral · Ejercicio ${$('ejercicio').value} · importes DOP</caption><thead><tr><th scope="col" rowspan="2">Insumo</th><th scope="colgroup" colspan="4">Importes por trimestre (DOP)</th><th scope="col" rowspan="2" class="num">Anual (DOP)</th></tr><tr>${[1,2,3,4].map(n => `<th scope="col" class="num">T${n}</th>`).join('')}</tr></thead><tbody><tr><th scope="row">Papel · Unidad: paquete</th><td class="num">25,00</td><td class="num">0,00</td><td class="num">37,50</td><td class="num">12,50</td><td class="num">75,00</td></tr></tbody></table></div><div class="actions">${approving ? '<button data-demo="Revisar">Revisar (demo)</button>' : '<button data-demo="Editar">Editar (demo)</button>'}</div><p>Las decisiones de aprobación y envío se diseñan en las tarjetas funcionales con DEC-04/05 confirmadas.</p></section>`;
    panel.querySelector('[data-demo]').onclick = (event) => showForm(event.currentTarget);
  } else {
    panel.innerHTML = `<section class="panel"><h2>${active === 'catalogo' ? 'Referencia de catálogo' : 'Referencia de disponibilidad'}</h2><p>${active === 'catalogo' ? 'Insumo: papel. UNSPSC, auxiliar presupuestario y unidad serán derivados de catálogo y de solo lectura en captura.' : 'Institución, departamento y proyecto se presentan por separado. Un saldo de 0,00 es un valor; un techo ausente se muestra como «Sin configuración». Cálculo definitivo pendiente de DEC-04.'}</p></section>`;
  }
  if (focus) $('titulo').focus();
}
function showForm(trigger) {
  if ($('comentario')) { $('comentario').focus(); return; }
  const section = document.createElement('section'); section.className = 'panel';
  section.innerHTML = '<h2>Referencia de formulario</h2><p>Sin guardado. Simula validación local y recuperación de foco.</p><form novalidate><label for="comentario">Comentario requerido (demo)</label><textarea id="comentario" aria-describedby="ayuda comentario-error" required></textarea><p id="ayuda">La obligatoriedad real depende de la acción y DEC-05.</p><p id="comentario-error" class="error" role="alert"></p><div class="actions"><button class="primary" type="submit">Validar ejemplo</button><button type="button" id="volver">Volver al detalle</button></div></form>';
  $('pantalla').append(section);
  const field = $('comentario'); field.value = readDraft(); field.focus();
  field.oninput = () => writeDraft(field.value);
  section.querySelector('form').onsubmit = (event) => {
    event.preventDefault();
    const invalid = !field.value.trim();
    field.setAttribute('aria-invalid', String(invalid));
    $('comentario-error').textContent = invalid ? 'Introduce un comentario para continuar con el ejemplo.' : '';
    $('aviso').textContent = invalid ? '' : 'Ejemplo validado localmente. Ningún dato se ha guardado ni enviado.';
    if (invalid) field.focus();
  };
  $('volver').onclick = () => { section.remove(); trigger.focus(); };
}
for (const id of ['perfil', 'institucion', 'ejercicio']) $(id).onchange = () => {
  const next = Object.fromEntries(['perfil','institucion','ejercicio'].map(key => [key,$(key).value]));
  // No mostrar un contexto nuevo sobre datos de otro: restaurar hasta confirmar.
  for (const key of Object.keys(context)) $(key).value = context[key];
  const change = () => {
    drafts.clear(); context = next;
    for (const key of Object.keys(context)) $(key).value = context[key];
    $('estado').value = 'listo';
    history.replaceState(null, '', '#' + routes[context.perfil][0][0]); render(true);
  };
  if ([...drafts.values()].some(value => value.trim())) {
    PaccUI.confirmDialog({title:'¿Descartar el borrador y cambiar contexto?',message:'Los comentarios del contexto anterior se descartarán. No se trasladan a otra institución, ejercicio o perfil.',onConfirm:change,onCancel:()=>$(id).focus()}).open();
  } else change();
};
$('estado').onchange = () => render(true);
document.querySelector('.skip').onclick = (event) => { event.preventDefault(); $('contenido').focus(); };
window.onhashchange = () => render(true);
render();
