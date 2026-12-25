// Acumulado Mensal Lojas e Vendas Totais Lojas (consolidado por localidade).
import { h, options } from '../core/dom.js';
import { icon } from '../ui/icons.js';
import { storesView } from '../core/store.js';
import { setHeader, pageEl, moduleInfo, button } from '../ui/shell.js';
import { previewPdf, locIcon } from '../ui/widgets.js';
import { MONTHS, money, percent, euro, monthKey } from '../core/format.js';
import { orderedCities, storesInCity } from '../domain/stores.js';
import { salesByStore, refreshStaffRevenue } from '../domain/logic.js';
import { salesDocument } from '../domain/documents.js';
import { defaultPeriod, segmented, downloadCSV } from './common.js';
import { CONFIG } from '../config.js';

const view = { year: null, month: null, store: '' };

export function render({ moduleId }) {
  refreshStaffRevenue();
  const annual = moduleId === 'vendas-totais-lojas';
  const info = moduleInfo(moduleId);
  if (!view.year) Object.assign(view, defaultPeriod());
  const period = annual ? String(view.year) : monthKey(view.year, view.month);
  const readable = annual ? 'Ano ' + view.year : MONTHS[view.month - 1] + ' ' + view.year;
  const rows = salesByStore(period, annual, view.store);
  const grand = rows.reduce((s, r) => s + r.total, 0);
  const active = rows.filter(r => r.total !== 0).length;
  const again = () => render({ moduleId });

  setHeader({ title: info.name, eyebrow: 'Faturação Lojas · ' + readable, lead: info.description,
    actions: [button('PDF', { kind: 'primary', icon: 'print', onClick: () => previewPdf(info.name, salesDocument(rows, { annual, readable, storeFilter: view.store }), `${info.name} ${readable}`) }),
      button('CSV', { icon: 'download', onClick: () => downloadCSV([['Localidade', 'Loja / Evento', 'Total (€)'], ...rows.map(r => [r.city, r.name, euro.format(r.total)])], `Miriam360-${annual ? 'VendasTotais' : 'AcumuladoMensal'}-${period}.csv`) })] });

  const storeSelect = options(h('select', { class: 'select', 'aria-label': 'Filtrar loja' }), [['', 'Todas as lojas e eventos'], ...storesView().map(s => [s.id, s.name])], view.store);
  storeSelect.addEventListener('change', () => { view.store = storeSelect.value; again(); });
  const filters = h('div', { class: 'card' }, h('div', { class: 'toolbar' },
    segmented(CONFIG.years.map(y => [y, String(y)]), view.year, y => { view.year = y; again(); }, 'Ano'),
    annual ? null : (() => { const s = options(h('select', { class: 'select', 'aria-label': 'Mês' }), MONTHS.map((n, i) => [String(i + 1), n]), String(view.month)); s.addEventListener('change', () => { view.month = Number(s.value); again(); }); return h('div', { style: { minWidth: '170px' } }, s); })(),
    h('div', { class: 'grow' }, storeSelect)));

  const hero = h('div', { class: 'accum-hero' },
    h('div', {}, h('small', { text: 'Total consolidado · ' + readable }), h('strong', { text: money(grand) })),
    h('div', { class: 'stats' },
      h('div', {}, h('b', { text: String(rows.length) }), h('span', { text: 'Lojas / eventos' })),
      h('div', {}, h('b', { text: String(active) }), h('span', { text: 'Com movimentos' }))));

  const byId = new Map(rows.map(r => [r.id, r.total]));
  const stores = storesView();
  const groups = orderedCities(stores).map(city => {
    const members = storesInCity(stores, city).filter(s => !view.store || s.id === view.store);
    if (!members.length) return null;
    const total = members.reduce((s, st) => s + (byId.get(st.id) || 0), 0);
    return h('section', { class: 'card' },
      h('div', { class: 'accum-group-head' },
        h('div', { class: 'ttl' }, locIcon(members[0]), h('div', {}, h('h3', { text: city }), h('p', { text: members.length + (city === 'Eventos' ? ' eventos' : members.length === 1 ? ' loja' : ' lojas') + (grand ? ' · ' + percent(100 * total / grand) + ' do total' : '') }))),
        h('div', { class: 'accum-sub' }, h('small', { text: 'Total ' + city }), h('strong', { text: money(total) }))),
      h('div', { class: 'store-grid' }, members.map(st => {
        const amount = byId.get(st.id) || 0, share = total ? 100 * amount / total : 0;
        return h('a', { class: 'accum-store', href: `#/modulo/faturacao-lojas/loja/${encodeURIComponent(st.id)}${annual ? '' : `/${view.year}/${view.month}`}` },
          h('div', { class: 'top' }, h('strong', { text: st.name }), h('span', { class: 'muted', html: icon('chevron', 16, 2) })),
          h('div', { class: 'val', text: money(amount) }),
          h('div', { class: 'track' }, h('span', { style: { width: Math.max(0, Math.min(100, share)) + '%' } })),
          h('div', { class: 'meta' }, h('span', { text: 'Peso na área' }), h('span', { text: total ? percent(share) : '—' })));
      })));
  }).filter(Boolean);
  pageEl().replaceChildren(filters, hero, ...groups);
}
