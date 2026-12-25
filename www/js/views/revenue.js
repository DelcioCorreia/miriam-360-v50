// Faturação Lojas: valor diário por loja (0 = loja fechada).
import { h } from '../core/dom.js';
import { setData, state } from '../core/store.js';
import { setHeader, pageEl, moduleInfo, button } from '../ui/shell.js';
import { storeDirectory, searchBox, periodPicker, monthNavigation, previewPdf, summaryChips } from '../ui/widgets.js';
import { MONTHS, WEEKDAYS, cellDate, daysIn, weekday, money, euro, parseEuro, today, currentMonth } from '../core/format.js';
import { storeById, revenueForDay, revenueValues, totalize, revenueKey, salesByStore, isAutoRevenue, storeDayStates, STORE_STATES, refreshStaffRevenue } from '../domain/logic.js';
import { revenueDocument } from '../domain/documents.js';
import { backLink, parsePeriod, periodLabel, downloadCSV } from './common.js';

const MOD = 'faturacao-lojas';
const base = `#/modulo/${MOD}`;
let query = '';

export function render({ storeId, year, month } = {}) {
  refreshStaffRevenue();
  const info = moduleInfo(MOD);
  const store = storeId ? storeById(storeId) : null;
  if (!store) {
    setHeader({ title: info.name, eyebrow: 'Faturação Lojas', lead: 'Escolhe a loja para registar a faturação diária.' });
    const monthTotals = new Map(salesByStore(currentMonth(), false).map(r => [r.id, r.total]));
    const wrap = h('div');
    const draw = () => wrap.replaceChildren(storeDirectory({ hrefFor: s => `${base}/loja/${encodeURIComponent(s.id)}`, subtitleFor: s => 'Este mês: ' + money(monthTotals.get(s.id) || 0), mode: 'revenue', query }));
    draw();
    pageEl().replaceChildren(h('div', { class: 'toolbar' }, h('div', { class: 'grow' }, searchBox('Pesquisar loja ou evento', query, v => { query = v; draw(); }))), wrap);
    return;
  }
  const period = parsePeriod(year, month);
  if (!period) {
    setHeader({ title: store.name, eyebrow: info.name + ' · ' + store.city, lead: 'Escolhe o mês a consultar ou preencher.' });
    pageEl().replaceChildren(backLink(base, 'Todas as lojas'), periodPicker({ hrefFor: (y, m) => `${base}/loja/${encodeURIComponent(store.id)}/${y}/${m}` }));
    return;
  }
  renderMonth(info, store, period.year, period.month);
}

function renderMonth(info, store, y, m) {
  const hrefFor = (yy, mm) => `${base}/loja/${encodeURIComponent(store.id)}/${yy}/${mm}`;
  setHeader({ title: store.name, eyebrow: `${info.name} · ${periodLabel(y, m)}`, lead: 'Automático: o estado vem dos horários e a faturação é a soma do faturado nos Vencimentos Colaboradores, na loja onde cada um trabalhou. Podes corrigir um dia à mão; se puseres 0, volta a contar a soma.',
    actions: [monthNavigation(y, m, hrefFor),
      button('PDF', { kind: 'primary', icon: 'print', onClick: () => previewPdf('Faturação mensal', revenueDocument(store, y, m), `Faturação ${store.name} ${MONTHS[m - 1]} ${y}`) }),
      button('CSV', { icon: 'download', onClick: () => downloadCSV([['Data', 'Dia', 'Estado', 'Faturação (€)'], ...revenueValues(store.id, y, m).map((v, i) => [cellDate(y, m, i + 1), WEEKDAYS[weekday(y, m, i + 1)], STORE_STATES[storeDayStates(store.id, y, m)[i]], euro.format(v)])], `Miriam360-Faturacao-${store.name}-${y}-${String(m).padStart(2, '0')}.csv`) })] });
  const kpis = h('div');
  const totalCell = h('td', { class: 'money' }), avgCell = h('td', { class: 'money' });
  const refresh = () => {
    const t = totalize(revenueValues(store.id, y, m)), states = storeDayStates(store.id, y, m), count = s => states.filter(x => x === s).length;
    kpis.replaceChildren(summaryChips([['Total faturado', money(t.total), true], ['Dias de loja aberta', count('open')], ['Dias de loja encerrada', count('closed')], ['Média por dia faturado', money(t.average)]]));
    totalCell.textContent = money(t.total);
    avgCell.textContent = money(t.average);
  };
  const todayIso = today(), states = storeDayStates(store.id, y, m);
  const paint = (badge, s) => { badge.className = 'badge ' + (s === 'open' ? 'ok' : s === 'closed' ? 'danger' : ''); badge.textContent = STORE_STATES[s]; };
  const body = h('tbody');
  for (let d = 1; d <= daysIn(y, m); d++) {
    const date = cellDate(y, m, d), w = weekday(y, m, d), amount = revenueForDay(store.id, date);
    const auto = isAutoRevenue(state.data.dailyRevenue[revenueKey(store.id, date)]);
    const badge = h('span');
    paint(badge, states[d - 1]);
    const manualTag = h('span', { class: 'badge', title: 'Valor escrito à mão: não é substituído pela soma dos colaboradores. Põe 0 para voltar à soma automática.', text: 'Escrito à mão', hidden: auto || !amount });
    const autoTag = h('span', { class: 'badge info', title: 'Soma automática do faturado pelos colaboradores (Vencimentos). Se escreveres um valor, passa a valer o teu.', text: 'Automático', hidden: !auto });
    const input = h('input', { class: 'input', type: 'text', inputmode: 'decimal', autocomplete: 'off', maxlength: '16', value: euro.format(amount), 'aria-label': 'Faturação de ' + date });
    input.addEventListener('focus', () => input.select());
    input.addEventListener('input', () => {
      const parsed = parseEuro(input.value);
      input.classList.toggle('invalid', parsed === null);
      if (parsed === null) return;
      setData('dailyRevenue', revenueKey(store.id, date), parsed);
      autoTag.hidden = true;
      manualTag.hidden = !parsed;
      paint(badge, storeDayStates(store.id, y, m)[d - 1]);
      refresh();
    });
    input.addEventListener('blur', () => {
      const parsed = parseEuro(input.value);
      input.classList.remove('invalid');
      input.value = euro.format(parsed === null ? revenueForDay(store.id, date) : parsed);
    });
    body.append(h('tr', { class: [w === 0 || w === 6 ? 'weekend' : '', date === todayIso ? 'is-today' : ''].join(' ').trim() || null },
      h('td', { class: 'nowrap' }, h('strong', { text: String(d).padStart(2, '0') }), ' ', h('span', { class: 'muted', text: WEEKDAYS[w] })),
      h('td', {}, h('div', { class: 'toolbar', style: { gap: '6px' } }, badge, autoTag, manualTag)),
      h('td', {}, h('div', { class: 'amount' }, input, h('span', { class: 'muted', text: '€' })))));
  }
  refresh();
  pageEl().replaceChildren(
    backLink(`${base}/loja/${encodeURIComponent(store.id)}`, 'Mudar de mês'),
    kpis,
    h('div', { class: 'table-wrap' }, h('table', { class: 'table revenue-table' },
      h('thead', {}, h('tr', {}, h('th', { text: 'Dia' }), h('th', { text: 'Estado da loja' }), h('th', { class: 'money', text: 'Faturação' }))),
      body,
      h('tfoot', {}, h('tr', {}, h('td', { colspan: '2', text: 'Total do mês' }), totalCell), h('tr', {}, h('td', { colspan: '2', text: 'Média por dia faturado' }), avgCell)))));
}
