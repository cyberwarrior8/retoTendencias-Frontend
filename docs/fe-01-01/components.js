'use strict';
// Fábricas DOM sin dependencias. Todo contenido recibido se inserta como texto.
window.PaccUI = (() => {
  let sequence = 0;
  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function button(text, action, type = 'button') {
    const node = el('button', text); node.type = type;
    node.addEventListener('click', action); return node;
  }
  function statusBadge(text) { return el('span', text, 'badge'); }
  function notice({title, message, urgent = false}) {
    const node = el('section', undefined, 'panel');
    node.setAttribute('role', urgent ? 'alert' : 'status');
    node.append(el('h2', title), el('p', message)); return node;
  }
  function field({label, hint = '', value = '', multiline = false, required = false}) {
    const id = `pacc-field-${++sequence}`;
    const node = el('div', undefined, 'field');
    const caption = el('label', label); caption.htmlFor = id;
    const input = el(multiline ? 'textarea' : 'input'); input.id = id;
    input.value = value; input.required = required;
    const help = el('p', hint); help.id = id + '-hint';
    const error = el('p', '', 'error'); error.id = id + '-error';
    input.setAttribute('aria-describedby', `${help.id} ${error.id}`);
    node.append(caption, input, help, error);
    return {node, input, setError(message) {
      error.textContent = message;
      input.setAttribute('aria-invalid', String(Boolean(message)));
    }};
  }
  function errorSummary(errors) {
    const node = el('section', undefined, 'panel error'); node.tabIndex = -1;
    node.setAttribute('aria-label', 'Revisa los campos indicados');
    node.append(el('h2', 'Revisa los campos indicados'));
    const list = el('ul');
    for (const {input, message} of errors) {
      const item = el('li'); const link = el('a', message); link.href = '#' + input.id;
      link.onclick = event => { event.preventDefault(); input.focus(); };
      item.append(link); list.append(item);
    }
    node.append(list); return node;
  }
  function confirmDialog({title, message, onConfirm, onCancel = () => {}}) {
    const node = el('dialog'); const id = `pacc-dialog-${++sequence}`;
    const heading = el('h2', title); heading.id = id;
    node.setAttribute('aria-labelledby', id);
    const description = el('p', message); description.id = id + '-message';
    node.setAttribute('aria-describedby', description.id);
    const actions = el('div', undefined, 'actions');
    const cancel = button('Seguir editando', () => node.close('cancel'));
    actions.append(cancel, button('Descartar y continuar', () => node.close('confirm')));
    node.append(heading, description, actions);
    let trigger;
    node.addEventListener('close', () => {
      const confirmed = node.returnValue === 'confirm';
      node.remove();
      if (trigger?.isConnected) trigger.focus();
      if (confirmed) onConfirm(); else onCancel();
    }, {once:true});
    return {open() {
      trigger = document.activeElement; document.body.append(node);
      node.showModal(); cancel.focus();
    }};
  }
  function pager({page, totalPages, onChange}) {
    if (!Number.isInteger(page) || !Number.isInteger(totalPages) || page < 1 || totalPages < page) throw new RangeError('Paginación inválida');
    const node = el('nav'); node.setAttribute('aria-label', 'Paginación');
    const prev = button('Anterior', () => onChange(page - 1)); prev.disabled = page === 1;
    const next = button('Siguiente', () => onChange(page + 1)); next.disabled = page === totalPages;
    node.append(prev, el('span', ` Página ${page} de ${totalPages} `), next);
    return node;
  }
  function budgetSummary({label, available, currency}) {
    const node = el('section', undefined, 'panel');
    node.append(el('h3', label), el('p', available === null ? 'Sin configuración' : `${available} ${currency}`));
    return node;
  }
  function timeline(events) {
    const list = el('ol', undefined, 'timeline');
    for (const event of events) {
      const item = el('li'); const time = el('time', event.date); time.dateTime = event.datetime;
      item.append(time, el('p', event.title), el('p', event.detail)); list.append(item);
    }
    return list;
  }
  return {el, button, statusBadge, notice, field, errorSummary, confirmDialog, pager, budgetSummary, timeline};
})();
