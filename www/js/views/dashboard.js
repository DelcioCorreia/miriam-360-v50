// Painel principal: destaque do dia, atalhos e grelha de módulos.
import { h } from '../core/dom.js';
import { icon } from '../ui/icons.js';
import { CATEGORIES } from '../domain/catalog.js';
import { state, storesView, pendingCount } from '../core/store.js';
import { setHeader, pageEl, modulesIn, isLocked } from '../ui/shell.js';
import { searchBox } from '../ui/widgets.js';
import { MONTHS, WEEKDAYS, normalize, money, today } from '../core/format.js';
import { revenueForDay } from '../domain/logic.js';
import { defaultPeriod } from './common.js';

let filter = 'all', query = '';

export function render() {
  const now = new Date();
  const name = (state.me?.user?.email || '').split('@')[0].split(/[._-]/)[0];
  const hello = now.getHours() < 12 ? 'Bom dia' : now.getHours() < 20 ? 'Boa tarde' : 'Boa noite';
  setHeader({ title: 'Painel principal', eyebrow: hello + (name ? ', ' + name.charAt(0).toUpperCase() + name.slice(1) : ''), lead: 'Horários, faturação, vencimentos e processos de RH num só lugar.' });
  const { month } = defaultPeriod();
  const todayIso = today();
  const revenueToday = storesView().reduce((s, st) => s + revenueForDay(st.id, todayIso), 0);
  const pending = pendingCount();

  const feature = h('a', { class: 'feature', href: `#/modulo/horario-lojas` },
    h('small', { text: WEEKDAYS[now.getDay()] + ', ' + now.getDate() + ' de ' + MONTHS[now.getMonth()] }),
    h('h2', { text: 'Horários de ' + MONTHS[month - 1] }),
    h('p', { text: storesView().length + ' lojas e eventos · ' + state.employees.length + ' colaboradores na equipa' }),
    h('span', { class: 'btn', style: { marginTop: '18px' }, html: icon('calendar', 18, 2) + '<span>Abrir horários</span>' }),
    h('div', { class: 'feature-cal', 'aria-hidden': 'true' }, h('span', { text: MONTHS[now.getMonth()].slice(0, 3) }), h('strong', { text: String(now.getDate()) }), h('small', { text: WEEKDAYS[now.getDay()] })));

  const quick = h('div', { class: 'quick' },
    quickItem('#/modulo/faturacao-lojas', 'receipt', 'cyan', 'Faturação de hoje', money(revenueToday)),
    quickItem('#/modulo/horario-colaborador', 'users', 'green', 'Horário ao colaborador', 'Gera o mapa individual em PDF'),
    quickItem('#/modulo/colaboradores', 'users', 'blue', 'Colaboradores', state.employees.length + ' na lista única'),
    pending ? quickItem('#/', 'cloud', 'amber', 'Por sincronizar', pending + ' alterações neste dispositivo') : null);

  const grid = h('div');
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrar módulos' });
  const drawChips = () => chips.replaceChildren(...[['all', 'Todos'], ...CATEGORIES.map(c => [c.id, c.short])].map(([id, label]) =>
    h('button', { type: 'button', class: 'chip', 'aria-pressed': String(filter === id), text: label, onclick: () => { filter = id; drawChips(); drawGrid(); } })));
  const drawGrid = () => {
    const q = normalize(query);
    const sections = [];
    for (const cat of CATEGORIES) {
      if (filter !== 'all' && filter !== cat.id) continue;
      const mods = modulesIn(cat.id).filter(m => !q || normalize(m.name + ' ' + m.description).includes(q));
      if (!mods.length) continue;
      sections.push(h('section', {},
        h('div', { class: 'section-title' }, h('h2', { text: cat.label }), h('span', { text: mods.length + (mods.length === 1 ? ' módulo' : ' módulos') })),
        h('div', { class: 'module-grid', style: { marginTop: '10px' } }, mods.map(moduleCard))));
    }
    if (!sections.length) sections.push(h('div', { class: 'card empty' }, h('strong', { text: 'Nenhum módulo encontrado' }), h('span', { text: 'Experimenta outro termo de pesquisa.' })));
    grid.replaceChildren(...sections);
  };
  drawChips();
  drawGrid();

  pageEl().replaceChildren(
    h('div', { class: 'dash-top' }, feature, quick),
    h('div', { class: 'toolbar' }, h('div', { class: 'grow' }, searchBox('Pesquisar módulos', query, v => { query = v; drawGrid(); })), chips),
    grid);
}

function quickItem(href, iconName, tone, title, text) {
  return h('a', { class: 'quick-item', href },
    h('span', { class: 'icon-tile sm tone-' + tone, html: icon(iconName) }),
    h('span', { class: 'li-text', style: { display: 'grid' } }, h('strong', { text: title }), h('span', { class: 'muted', style: { fontSize: '13px' }, text })),
    h('span', { class: 'arrow', html: icon('chevron', 18, 2) }));
}

function moduleCard(m) {
  const locked = isLocked(m.id);
  return h('a', { class: 'module-card tone-' + m.tone + (locked ? ' locked' : ''), href: '#/modulo/' + m.id },
    h('span', { class: 'icon-tile', html: icon(m.icon) }),
    h('div', { class: 'mc-text' }, h('h3', { text: m.name }), h('p', { text: m.description })),
    locked ? h('span', { class: 'mc-lock', title: 'Acesso reservado', 'aria-label': 'Acesso reservado', html: icon('lock', 15, 2.2) })
      : h('span', { class: 'mc-arrow', 'aria-hidden': 'true', html: icon('chevron', 16, 2.2) }));
}
