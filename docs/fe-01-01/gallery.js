'use strict';
const UI = window.PaccUI;
for (const text of ['Borrador', 'Observado', 'Aprobado Área', 'Publicado']) document.getElementById('badges').append(UI.statusBadge(text));
document.getElementById('notice').append(UI.notice({title:'Periodo cerrado (referencia)',message:'La consulta está disponible. El envío requiere un periodo abierto y una capacidad autorizada.'}));
const fields = [UI.field({label:'Nombre del proyecto',hint:'Ejemplo de campo obligatorio.',required:true}), UI.field({label:'Motivo',multiline:true,required:true,hint:'Los requisitos reales dependen de la acción.'})];
document.getElementById('fields').append(...fields.map(f => f.node));
document.getElementById('example-form').onsubmit = event => {
  event.preventDefault();
  const errors = [];
  for (const field of fields) {
    const message = field.input.value.trim() ? '' : `Completa ${field.node.querySelector('label').textContent.toLowerCase()}.`;
    field.setError(message); if(message) errors.push({input:field.input,message});
  }
  const summary = document.getElementById('summary'); summary.replaceChildren();
  document.getElementById('form-result').textContent = errors.length ? '' : 'Validación local completada. Sin guardado.';
  if(errors.length) { const node = UI.errorSummary(errors); summary.append(node); node.focus(); }
};
document.getElementById('open-dialog').onclick = () => UI.confirmDialog({title:'¿Descartar cambios del ejemplo?',message:'Este ejemplo no guarda datos. Puedes volver con Escape o seguir editando.',onConfirm:()=>{document.getElementById('dialog-result').textContent='Descarte confirmado (demo).';},onCancel:()=>{document.getElementById('dialog-result').textContent='Se conserva la edición (demo).';}}).open();
const data = ['REQ-001 · Papel', 'REQ-002 · Mobiliario', 'REQ-003 · Equipo', 'REQ-004 · Archivo', 'REQ-005 · Limpieza'];
let page = 1, query = '';
function list() {
  const matches = data.filter(row => row.toLocaleLowerCase('es').includes(query.toLocaleLowerCase('es')));
  const total = Math.max(1,Math.ceil(matches.length/2)); page = Math.min(page,total);
  document.getElementById('rows').replaceChildren(...matches.slice((page-1)*2,page*2).map(row => UI.el('li',row)));
  document.getElementById('results').textContent = matches.length ? `${matches.length} resultados. Página ${page} de ${total}.` : 'Sin coincidencias. Puedes limpiar los filtros.';
  const holder = document.getElementById('pager'); holder.replaceChildren();
  if(matches.length) holder.append(UI.pager({page,totalPages:total,onChange(next){page=next;list();document.getElementById('results').tabIndex=-1;document.getElementById('results').focus();}}));
}
document.getElementById('filters').onsubmit = event => {event.preventDefault();query=new FormData(event.currentTarget).get('query').trim();page=1;list();};
document.getElementById('filters').onreset = () => {query='';page=1;list();};
list();
document.getElementById('budgets').append(...[
  {label:'Institución',available:'100,00',currency:'DOP'},
  {label:'Departamento',available:'0,00',currency:'DOP'},
  {label:'Proyecto',available:null,currency:'DOP'},
].map(UI.budgetSummary));
document.getElementById('timeline').append(UI.timeline([
  {date:'8 de diciembre de 2026',datetime:'2026-12-08',title:'Borrador creado',detail:'Origen REQ-DEMO-001 · revisión 1 · actor sintético.'},
  {date:'9 de diciembre de 2026',datetime:'2026-12-09',title:'Observación de referencia',detail:'Comentario vinculado a revisión 1. Sin transición real.'},
]));
