// Utilitários partilhados pelas vistas.
import { h } from '../core/dom.js';
import { icon } from '../ui/icons.js';
import { CONFIG } from '../config.js';
import { MONTHS } from '../core/format.js';

export function backLink(href, label) {
  return h('a', { class: 'back-link', href, html: icon('back', 18, 2.2) + '<span></span>' }, label);
}

// Ano/mês válidos a partir da rota (ou null).
export function parsePeriod(y, m) {
  const year = Number(y), month = Number(m);
  if (!CONFIG.years.includes(year) || !Number.isInteger(month) || month < 1 || month > 12) return null;
  return { year, month };
}
export const periodLabel = (y, m) => MONTHS[m - 1] + ' ' + y;

export function defaultPeriod() {
  const now = new Date();
  const year = CONFIG.years.includes(now.getFullYear()) ? now.getFullYear() : CONFIG.years[0];
  return { year, month: year === now.getFullYear() ? now.getMonth() + 1 : 1 };
}

export function loading(text = 'A carregar…') {
  return h('div', { class: 'card' }, h('div', { class: 'empty' }, h('span', { class: 'spinner' }), h('span', { text })));
}

export function segmented(items, value, onChange, label = '') {
  const seg = h('div', { class: 'segmented', role: 'group', 'aria-label': label });
  for (const [id, text] of items) {
    seg.append(h('button', { type: 'button', 'aria-pressed': String(id === value), text, onclick: () => onChange(id) }));
  }
  return seg;
}

export function cardHead(title, text, ...actions) {
  return h('div', { class: 'card-head' },
    h('div', {}, h('h3', { text: title }), text ? h('p', { text }) : null),
    actions.length ? h('div', { class: 'toolbar' }, actions) : null);
}

// Exportação CSV segura (proteção contra injeção de fórmulas).
export function downloadCSV(rows, fileName) {
  const cell = v => {
    let t = String(v ?? '');
    if (/^[=+@\t\r]/.test(t) || /^-(?!\d+(?:[.,]\d+)?$)/.test(t)) t = "'" + t;
    return '"' + t.replace(/"/g, '""') + '"';
  };
  downloadBlob('﻿' + rows.map(r => r.map(cell).join(';')).join('\r\n'), fileName, 'text/csv;charset=utf-8');
}
export function downloadBlob(content, fileName, mime) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = h('a', { href: url, download: fileName });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
