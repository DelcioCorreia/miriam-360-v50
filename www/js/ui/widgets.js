import { h, $, sheet, toast } from '../core/dom.js';
import { icon, LOCATION_ART } from './icons.js';
import { MONTHS, MONTHS_SHORT, normalize } from '../core/format.js';
import { locationType, orderedCities, storesInCity } from '../domain/stores.js';
import { storesView } from '../core/store.js';
import { CONFIG } from '../config.js';

export function locIcon(store, mode) {
  const type = locationType(store);
  const el = h('span', { class: 'loc-icon loc-' + type, html: LOCATION_ART[type] || icon('store', 26) });
  if (mode) el.append(h('span', { class: 'fn-badge ' + (mode === 'revenue' ? 'fn-revenue' : 'fn-hours'), html: icon(mode === 'revenue' ? 'euro' : 'clock', 13, 2.6) }));
  return el;
}

export function storeCard(store, href, subtitle, mode) {
  return h('a', { class: 'store-card', href },
    locIcon(store, mode),
    h('span', { class: 'li-text' }, h('strong', { text: store.name }), h('span', { text: subtitle })),
    h('span', { class: 'muted', html: icon('chevron', 18, 2) }));
}

// Lista de lojas agrupada por localidade, com pesquisa.
export function storeDirectory({ hrefFor, subtitleFor, mode, query = '' }) {
  const q = normalize(query);
  const stores = storesView();
  const wrap = h('div', { class: 'store-groups' });
  let visible = 0;
  for (const city of orderedCities(stores)) {
    const items = storesInCity(stores, city).filter(s => !q || normalize(s.name + ' ' + s.city).includes(q));
    if (!items.length) continue;
    visible += items.length;
    wrap.append(h('section', {},
      h('div', { class: 'section-title' }, h('h2', { text: city }), h('span', { text: items.length + ' ' + (city === 'Eventos' ? 'eventos' : items.length === 1 ? 'loja' : 'lojas') })),
      h('div', { class: 'store-grid', style: { marginTop: '10px' } }, items.map(s => storeCard(s, hrefFor(s), subtitleFor(s), mode)))));
  }
  if (!visible) wrap.append(h('div', { class: 'card empty' }, h('strong', { text: 'Nenhuma loja encontrada' }), h('span', { text: 'Experimenta pesquisar por outro nome.' })));
  return wrap;
}

export function searchBox(placeholder, value, onInput) {
  const input = h('input', { class: 'input', type: 'search', placeholder, value, autocomplete: 'off', 'aria-label': placeholder });
  input.addEventListener('input', () => onInput(input.value));
  return h('label', { class: 'search' }, h('span', { html: icon('search', 19), style: { display: 'contents' } }), input);
}

export function summaryChips(items) {
  return h('div', { class: 'kpis' }, items.map(([label, value, accent]) => h('div', { class: 'kpi' + (accent ? ' accent' : '') }, h('span', { text: label }), h('strong', { text: String(value) }))));
}

// Seletor de ano + 12 meses (igual em Horários e Faturação).
export function periodPicker({ year, month, hrefFor }) {
  const now = new Date();
  const years = CONFIG.years;
  let shown = year || (years.includes(now.getFullYear()) ? now.getFullYear() : years[0]);
  const seg = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Ano' });
  const grid = h('div', { class: 'months' });
  const draw = () => {
    for (const b of seg.children) b.setAttribute('aria-pressed', String(Number(b.dataset.year) === shown));
    grid.replaceChildren(...MONTHS.map((name, i) => {
      const a = h('a', { class: 'month-btn', href: hrefFor(shown, i + 1), title: name + ' de ' + shown }, window.innerWidth < 640 ? MONTHS_SHORT[i] : name);
      if (now.getFullYear() === shown && now.getMonth() === i) a.classList.add('current');
      if (shown === year && month === i + 1) a.setAttribute('aria-current', 'page');
      return a;
    }));
  };
  for (const y of years) seg.append(h('button', { type: 'button', dataset: { year: y }, text: String(y), onclick: () => { shown = y; draw(); } }));
  draw();
  const nowYear = years.includes(now.getFullYear()) ? now.getFullYear() : years[0];
  const jump = h('a', { class: 'btn btn-tonal btn-sm', href: hrefFor(nowYear, now.getFullYear() === nowYear ? now.getMonth() + 1 : 1), text: 'Mês atual' });
  return h('div', { class: 'card period' },
    h('div', { class: 'card-head', style: { marginBottom: 0 } }, h('div', {}, h('h3', { text: 'Período' }), h('p', { text: 'Escolhe o ano e toca no mês.' })), h('div', { class: 'month-nav' }, seg, jump)),
    grid);
}

export function monthNavigation(year, month, hrefFor) {
  const years = CONFIG.years;
  const idx = years.indexOf(year) * 12 + month - 1, last = years.length * 12 - 1;
  const prev = Math.max(0, idx - 1), next = Math.min(last, idx + 1);
  return h('div', { class: 'month-nav' },
    h('a', { class: 'btn btn-icon', href: hrefFor(years[Math.floor(prev / 12)], prev % 12 + 1), 'aria-label': 'Mês anterior', 'aria-disabled': String(idx === 0), html: icon('left', 22, 2) }),
    h('a', { class: 'btn btn-icon', href: hrefFor(years[Math.floor(next / 12)], next % 12 + 1), 'aria-label': 'Mês seguinte', 'aria-disabled': String(idx === last), html: icon('right', 22, 2) }));
}

// ─── PDF: pré-visualização + impressão (web, desktop e Android) ───────────
export function previewPdf(title, markup, docTitle, { portrait = false } = {}) {
  const stage = h('div', { class: 'pdf-stage' });
  stage.innerHTML = markup;
  sheet({
    title, subtitle: `Documento A4 ${portrait ? 'vertical' : 'horizontal'}. Escolhe «Guardar como PDF» ou a impressora.`, wide: true,
    content: [stage],
    actions: [{ label: 'Fechar', close: true }, { label: 'Guardar PDF / Imprimir', kind: 'primary', icon: 'print', onClick: (_, s) => { s.close(); printMarkup(markup, docTitle || title, { portrait }); } }]
  });
}

export function printMarkup(markup, docTitle, { portrait = false } = {}) {
  const root = $('#print-root');
  root.innerHTML = markup;
  const previous = document.title;
  document.title = 'Miriam 360 - ' + docTitle;
  document.body.classList.add('printing');
  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    document.body.classList.remove('printing');
    document.title = previous;
    root.replaceChildren();
    window.removeEventListener('afterprint', restore);
    document.removeEventListener('visibilitychange', onVisible);
  };
  const onVisible = () => { if (!document.hidden) setTimeout(restore, 400); };
  window.addEventListener('afterprint', restore);
  // Android (Capacitor): serviço de impressão nativo através da ponte.
  if (window.MiriamAndroid?.print) {
    document.addEventListener('visibilitychange', onVisible);
    setTimeout(() => (portrait && window.MiriamAndroid.printPortrait ? window.MiriamAndroid.printPortrait(document.title) : window.MiriamAndroid.print(document.title)), 60);
    setTimeout(restore, 120000);
    return;
  }
  try { window.print(); } catch (error) { restore(); toast('Não foi possível abrir a impressão: ' + error.message); }
  // Segurança: se "afterprint" não disparar, a próxima interação repõe a aplicação.
  setTimeout(() => document.addEventListener('pointerdown', restore, { once: true }), 800);
}
