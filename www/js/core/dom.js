import { icon } from '../ui/icons.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
export const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Construtor de elementos. Texto é sempre inserido como texto (seguro).
// "html" só deve receber marcação estática ou já escapada.
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (key === 'html') el.innerHTML = value;
    else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'value' && 'value' in el) el.value = value;
    else if (key === 'checked' || key === 'disabled' || key === 'selected' || key === 'hidden' || key === 'required' || key === 'open') el[key] = Boolean(value);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  append(el, children);
  return el;
}
function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}
export const frag = (...children) => { const f = document.createDocumentFragment(); append(f, children); return f; };
export const ico = (name, size, stroke) => h('span', { class: 'ico-wrap', html: icon(name, size, stroke), style: { display: 'contents' } });

export function button(label, opts = {}) {
  const { kind = '', icon: iconName, onClick, type = 'button', title, small, disabled, attrs = {} } = opts;
  const cls = ['btn', kind ? 'btn-' + kind : '', small ? 'btn-sm' : ''].filter(Boolean).join(' ');
  const el = h('button', { class: cls, type, title, disabled, onclick: onClick, ...attrs });
  if (iconName) el.insertAdjacentHTML('beforeend', icon(iconName, 18, 2));
  if (label) el.append(document.createTextNode(label));
  return el;
}
export function iconButton(name, label, onClick, extra = {}) {
  return h('button', { class: 'btn btn-icon', type: 'button', 'aria-label': label, title: label, onclick: onClick, html: icon(name, 22, 1.9), ...extra });
}
export function options(select, items, selected) {
  select.replaceChildren(...items.map(([value, label, disabled]) => {
    const o = new Option(label, value);
    if (disabled) o.disabled = true;
    return o;
  }));
  if (selected !== undefined) select.value = selected;
  return select;
}
export function field(label, control, cls = '') {
  const id = control.id || 'f-' + Math.random().toString(36).slice(2, 9);
  control.id = id;
  return h('div', { class: 'field ' + cls }, h('label', { for: id, text: label }), control);
}

// Torna contentores clicáveis (linhas de tabela / itens de lista) operáveis por teclado (Enter e Espaço).
const nestedInteractive = e => e.target !== e.currentTarget && Boolean(e.target.closest('button, a, input, select, textarea'));
export function activatable(onActivate, extra = {}) {
  return {
    tabindex: '0',
    ...extra,
    onclick: e => { if (!nestedInteractive(e)) onActivate(e); },
    onkeydown: e => {
      if (nestedInteractive(e)) return;
      if (e.key === 'Enter') { e.preventDefault(); onActivate(e); }
      else if (e.key === ' ') e.preventDefault();
    },
    onkeyup: e => {
      if (nestedInteractive(e)) return;
      if (e.key === ' ') onActivate(e);
    }
  };
}

// ─── Toast ────────────────────────────────────────────────────────────────
let toastTimer;
export function toast(message) {
  let el = $('#toast');
  if (!el) { el = h('div', { id: 'toast', class: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.append(el); }
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

// ─── Folhas (diálogos) ────────────────────────────────────────────────────
export function sheet({ title, subtitle = '', wide = false, content = [], actions = [], onClose, form = false }) {
  const dialog = h('dialog', { class: 'sheet' + (wide ? ' wide' : ''), 'aria-label': title });
  const body = h(form ? 'form' : 'div', { class: 'sheet-body', novalidate: form ? true : undefined });
  const feedback = h('p', { class: 'form-feedback', role: 'alert', hidden: true });
  const contentBox = h('div', { class: 'sheet-content' }, content, feedback);
  const foot = h('div', { class: 'sheet-foot' });
  const close = () => { if (dialog.open) dialog.close(); };
  const head = h('div', { class: 'sheet-head' },
    h('div', {}, h('h2', { text: title }), subtitle ? h('p', { text: subtitle }) : null),
    iconButton('close', 'Fechar', close));
  body.append(h('div', { class: 'sheet-grip', 'aria-hidden': 'true' }), head, contentBox, foot);
  for (const action of actions) {
    if (action === 'spacer') { foot.append(h('span', { class: 'spacer' })); continue; }
    const btn = button(action.label, { kind: action.kind, icon: action.icon, type: action.submit ? 'submit' : 'button' });
    if (action.hidden) btn.hidden = true;
    if (action.onClick) btn.addEventListener('click', e => action.onClick(e, api));
    if (action.close) btn.addEventListener('click', close);
    action.el = btn;
    foot.append(btn);
  }
  if (!actions.length) foot.hidden = true;
  dialog.append(body);
  dialog.addEventListener('click', e => { if (e.target === dialog) close(); });
  dialog.addEventListener('close', () => { onClose?.(); setTimeout(() => dialog.remove(), 50); });
  document.body.append(dialog);
  dialog.showModal();
  // Foco no primeiro campo (no telemóvel não abre o teclado sem o utilizador tocar).
  const first = contentBox.querySelector('input:not([type=checkbox]), select, textarea');
  if (first && !window.matchMedia('(pointer: coarse)').matches) first.focus();
  const api = {
    dialog, body, content: contentBox, foot, close,
    feedback(message, kind = 'error') { feedback.textContent = message || ''; feedback.dataset.kind = kind; feedback.hidden = !message; },
    busy(state) { for (const b of foot.querySelectorAll('button')) b.disabled = state; }
  };
  return api;
}

export function confirmSheet({ title, message, confirm = 'Confirmar', danger = false, cancel = 'Cancelar' }) {
  return new Promise(resolve => {
    let result = false;
    sheet({
      title, content: [h('p', { class: 'muted', style: { margin: 0 }, text: message })],
      actions: [
        { label: cancel, close: true },
        { label: confirm, kind: danger ? 'danger' : 'primary', onClick: (_, s) => { result = true; s.close(); } }
      ],
      onClose: () => resolve(result)
    });
  });
}

// ─── Popover ──────────────────────────────────────────────────────────────
let openPopover = null;
export function popover(anchor, content) {
  closePopover();
  const el = h('div', { class: 'popover', role: 'menu' }, content);
  document.body.append(el);
  const rect = anchor.getBoundingClientRect();
  const width = Math.max(270, el.offsetWidth);
  el.style.top = Math.min(window.innerHeight - el.offsetHeight - 12, rect.bottom + 8) + 'px';
  el.style.left = Math.max(12, Math.min(window.innerWidth - width - 12, rect.right - width)) + 'px';
  const onDoc = e => { if (!el.contains(e.target) && !anchor.contains(e.target)) closePopover(); };
  const onKey = e => { if (e.key === 'Escape') closePopover(); };
  setTimeout(() => document.addEventListener('pointerdown', onDoc), 0);
  document.addEventListener('keydown', onKey);
  el.addEventListener('click', e => { if (e.target.closest('button,a')) closePopover(); });
  openPopover = { el, cleanup() { document.removeEventListener('pointerdown', onDoc); document.removeEventListener('keydown', onKey); } };
  anchor.setAttribute('aria-expanded', 'true');
  openPopover.anchor = anchor;
  return el;
}
export function closePopover() {
  if (!openPopover) return;
  openPopover.cleanup();
  openPopover.anchor?.setAttribute('aria-expanded', 'false');
  openPopover.el.remove();
  openPopover = null;
}

export function emptyState(iconName, title, text, action) {
  return h('div', { class: 'empty' },
    h('span', { class: 'icon-tile lg tone-blue', html: icon(iconName) }),
    h('strong', { text: title }), text ? h('span', { text }) : null, action || null);
}
export function notice(text, kind = '', iconName = 'info') {
  return h('div', { class: 'notice ' + kind }, h('span', { html: icon(iconName, 20, 2), style: { display: 'contents' } }), h('span', { text }));
}
