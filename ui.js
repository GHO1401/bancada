// Peças de interface reutilizáveis. Texto do usuário entra sempre como texto, nunca como HTML.

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

export function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

export function button(label, onClick, className = 'btn') {
  return el('button', { type: 'button', class: className, text: label, onclick: onClick });
}

export function iconButton(name, label, onClick) {
  return el('button', { type: 'button', class: 'icon-btn', title: label, 'aria-label': label, onclick: onClick }, icon(name));
}

export function toast(message, { type = 'info', action, duration = 4500 } = {}) {
  const node = el('div', { class: `toast toast--${type}` }, el('span', { text: message }));
  if (action) node.append(button(action.label, () => { node.remove(); action.run(); }, ''));
  const host = document.querySelector('#toasts');
  host.append(node);
  while (host.children.length > 3) host.firstElementChild.remove();
  setTimeout(() => node.remove(), action ? Math.max(duration, 9000) : duration);
}

export function notice(id, message, action) {
  removeNotice(id);
  const node = el('div', { class: 'notice', id: `notice-${id}`, role: 'alert' }, el('p', { text: message }));
  if (action) node.append(button(action.label, action.run));
  node.append(iconButton('close', 'Fechar aviso', () => node.remove()));
  document.querySelector('#notices').append(node);
}

export function removeNotice(id) {
  document.querySelector(`#notice-${id}`)?.remove();
}

/* Diálogo modal. `actions` devolvem o valor do diálogo; Esc e fechar devolvem null. */
export function openDialog({ title, content, actions = [], wide = false }) {
  const dialog = el('dialog', { class: wide ? 'dialog dialog--wide' : 'dialog', 'aria-label': title });
  let settle;
  const result = new Promise((resolve) => { settle = resolve; });
  // Responde no próprio clique: o evento `close` pode demorar em abas em segundo plano.
  const close = (value = null) => {
    if (!dialog.isConnected) return;
    if (dialog.open) dialog.close();
    dialog.remove();
    settle(value);
  };
  dialog.append(
    el('header', {}, el('h2', { text: title }), iconButton('close', 'Fechar', () => close())),
    el('div', { class: 'dialog-body' }, content),
  );
  if (actions.length) {
    dialog.append(el('footer', {}, actions.map((action) => button(
      action.label,
      () => close(typeof action.value === 'function' ? action.value() : action.value),
      `btn ${action.kind ? `btn--${action.kind}` : ''}`,
    ))));
  }
  dialog.addEventListener('close', () => close()); // Esc
  document.body.append(dialog);
  dialog.showModal();
  return { dialog, close, result };
}

export function confirmDialog({ title, message, confirmLabel, danger = false, extra = [] }) {
  return openDialog({
    title,
    content: el('p', { text: message }),
    actions: [
      { label: 'Cancelar', value: null },
      ...extra,
      { label: confirmLabel, value: 'ok', kind: danger ? 'danger' : 'primary' },
    ],
  }).result;
}

export function promptDialog({ title, label, value = '', confirmLabel }) {
  const input = el('input', { type: 'text', maxlength: '80', value, autocomplete: 'off' });
  const handle = openDialog({
    title,
    content: el('label', { class: 'field' }, el('span', { text: label }), input),
    actions: [
      { label: 'Cancelar', value: null },
      { label: confirmLabel, value: () => input.value.trim() || null, kind: 'primary' },
    ],
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); handle.close(input.value.trim() || null); }
  });
  input.select();
  return handle.result;
}

export function createMenu(anchor, getItems) {
  let menu = null;

  function close(restoreFocus = false) {
    menu?.remove();
    menu = null;
    anchor.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', keys, true);
    if (restoreFocus) anchor.focus();
  }

  function outside(event) {
    if (!menu.contains(event.target) && !anchor.contains(event.target)) close();
  }

  function keys(event) {
    const items = [...menu.querySelectorAll('button')];
    const index = items.indexOf(document.activeElement);
    if (event.key === 'Escape') { event.preventDefault(); close(true); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); items[(index + 1) % items.length].focus(); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); items.at(index <= 0 ? -1 : index - 1).focus(); }
    else if (event.key === 'Tab') close();
  }

  anchor.addEventListener('click', () => {
    if (menu) { close(); return; }
    menu = el('div', { class: 'menu', role: 'menu' }, getItems().map((item) => {
      if (item === '-') return el('hr');
      return el('button', { type: 'button', role: 'menuitem', onclick: () => { close(); item.run(); } },
        icon(item.icon),
        el('span', {}, item.label, item.hint && el('small', { text: item.hint })));
    }));
    document.body.append(menu);
    const box = anchor.getBoundingClientRect();
    menu.style.top = `${box.bottom + 6}px`;
    menu.style.right = `${Math.max(8, window.innerWidth - box.right)}px`;
    anchor.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', keys, true);
    menu.querySelector('button').focus();
  });
}

const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
export const formatDate = (timestamp) => dateFormat.format(timestamp);

export function formatBytes(bytes) {
  const units = ['B', 'KB', 'MB', 'GB'];
  const power = Math.min(units.length - 1, Math.floor(Math.log(Math.max(bytes, 1)) / Math.log(1024)));
  return `${(bytes / 1024 ** power).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${units[power]}`;
}
