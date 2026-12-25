// Faturação Lojas: só consulta. O valor diário vem dos Vencimentos e o estado da loja vem dos horários.
import { h } from '../core/dom.js';
import { setHeader, pageEl, moduleInfo, button } from '../ui/shell.js';
import { storeDirectory, searchBox, periodPicker, monthNavigation, previewPdf, summaryChips } from '../ui/widgets.js';
import { MONTHS, WEEKDAYS, cellDate, daysIn, weekday, money, euro, today, currentMonth } from '../core/format.js';
import { storeById, revenueValues, totalize, salesByStore, storeDayStates, STORE_STATES, refreshStaffRevenue } from '../domain/logic.js';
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
    setHeader({ title: info.name, eyebrow: 'Faturação Lojas', lead: 'Escolhe a loja para consultar a faturação diária.' });
    const monthTotals = new Map(salesByStore(currentMonth(), false).map(r => [r.id, r.total]));
    const wrap = h('div');
    const draw = () => wrap.replaceChildren(storeDirectory({ hrefFor: s => `${base}/loja/${encodeURIComponent(s.id)}`, subtitleFor: s => 'Este mês: ' + money(monthTotals.get(s.id) || 0), mode: 'revenue', query }));
    draw();
    pageEl().replaceChildren(h('div', { class: 'toolbar' }, h('div', { class: 'grow' }, searchBox('Pesquisar loja ou evento', query, v => { query = v; draw(); }))), wrap);
    return;
  }
  const period = parsePeriod(year, month);
  if (!period) {
    setHeader({ title: store.name, eyebrow: info.name + ' · ' + store.city, lead: 'Escolhe o mês a consultar.' });
    pageEl().replaceChildren(backLink(base, 'Todas as lojas'), periodPicker({ hrefFor: (y, m) => `${base}/loja/${encodeURIComponent(store.id)}/${y}/${m}` }));
    return;
  }
  renderMonth(info, store, period.year, period.month);
}

function renderMonth(info, store, y, m) {
  const hrefFor = (yy, mm) => `${base}/loja/${encodeURIComponent(store.id)}/${yy}/${mm}`;
  setHeader({ title: store.name, eyebrow: `${info.name} · ${periodLabel(y, m)}`, lead: 'Automático: o estado vem dos horários e a faturação é a soma do faturado nos Vencimentos Colaboradores, na loja onde cada um trabalhou. Para corrigir um valor, altera-o nos Vencimentos Colaboradores.',
    actions: [monthNavigation(y, m, hrefFor),
      button('PDF', { kind: 'primary', icon: 'print', onClick: () => previewPdf('Faturação mensal', revenueDocument(store, y, m), `Faturação ${store.name} ${MONTHS[m - 1]} ${y}`) }),
      button('CSV', { icon: 'download', onClick: () => downloadCSV([['Data', 'Dia', 'Estado', 'Faturação (€)'], ...revenueValues(store.id, y, m).map((v, i) => [cellDate(y, m, i + 1), WEEKDAYS[weekday(y, m, i + 1)], STORE_STATES[storeDayStates(store.id, y, m)[i]], euro.format(v)])], `Miriam360-Faturacao-${store.name}-${y}-${String(m).padStart(2, '0')}.csv`) })] });
  const values = revenueValues(store.id, y, m), states = storeDayStates(store.id, y, m), t = totalize(values);
  const count = s => states.filter(x => x === s).length, tone = { open: ' ok', closed: ' danger', none: '' };
  const todayIso = today();
  const body = h('tbody', {}, values.map((amount, i) => {
    const d = i + 1, date = cellDate(y, m, d), w = weekday(y, m, d);
    return h('tr', { class: [w === 0 || w === 6 ? 'weekend' : '', date === todayIso ? 'is-today' : ''].join(' ').trim() || null },
      h('td', { class: 'nowrap' }, h('strong', { text: String(d).padStart(2, '0') }), ' ', h('span', { class: 'muted', text: WEEKDAYS[w] })),
      h('td', {}, h('span', { class: 'badge' + tone[states[i]], text: STORE_STATES[states[i]] })),
      h('td', { class: 'money' }, amount ? h('strong', { text: money(amount) }) : h('span', { class: 'muted', text: money(0) })));
  }));
  pageEl().replaceChildren(
    backLink(`${base}/loja/${encodeURIComponent(store.id)}`, 'Mudar de mês'),
    summaryChips([['Total faturado', money(t.total), true], ['Dias de loja aberta', count('open')], ['Dias de loja encerrada', count('closed')], ['Média por dia faturado', money(t.average)]]),
    h('div', { class: 'table-wrap' }, h('table', { class: 'table revenue-table' },
      h('thead', {}, h('tr', {}, h('th', { text: 'Dia' }), h('th', { text: 'Estado da loja' }), h('th', { class: 'money', text: 'Faturação' }))),
      body,
      h('tfoot', {}, h('tr', {}, h('td', { colspan: '2', text: 'Total do mês' }), h('td', { class: 'money', text: money(t.total) })), h('tr', {}, h('td', { colspan: '2', text: 'Média por dia faturado' }), h('td', { class: 'money', text: money(t.average) }))))));
}
