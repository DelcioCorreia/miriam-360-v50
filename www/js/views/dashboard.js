// Painel principal: faturação do período, vendedores, equipa de hoje e módulos.
import { h, options } from '../core/dom.js';
import { icon } from '../ui/icons.js';
import { CATEGORIES } from '../domain/catalog.js';
import { state, storesView, canAccess, approvedLeaveOn, syncNow } from '../core/store.js';
import { setHeader, pageEl, modulesIn, isLocked } from '../ui/shell.js';
import { CONFIG } from '../config.js';
import { searchBox } from '../ui/widgets.js';
import { MONTHS, WEEKDAYS, normalize, money, monthKey, today, cellDate, daysIn, initials, ptDate } from '../core/format.js';
import { revenueForDay, getSlot, slotSettings, slotHoursOn, employeeName, employeesInMonth, getShift, eventDayData, eventShiftHours, STORE_CLOSED, salesByStore, staffRanking, refreshStaffRevenue } from '../domain/logic.js';
import { hasSlots, enabledTurns, isEventStore, orderedCities } from '../domain/stores.js';
import { segmented, defaultPeriod } from './common.js';

let filter = 'all', query = '', area = '';
const view = { mode: 'month', year: null, month: null };

const euros = new Intl.NumberFormat('pt-PT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' });
const eur0 = v => euros.format(v);
const link = (text, href) => h('a', { class: 'nx-link', href, text });
const sum = list => list.reduce((s, v) => s + v, 0);

function box(title, sub, end, cls, ...content) {
  return h('section', { class: 'nx ' + cls },
    h('header', {}, h('b', { text: title }), sub ? h('small', { text: sub }) : null, end ? h('span', { class: 'end' }, end) : null),
    h('div', { class: 'nx-in' }, ...content));
}

// Quem trabalha hoje em cada loja (mesmas regras do Resumo de Horários).
function teamOn(store, y, m, d) {
  const date = cellDate(y, m, d), people = [];
  let open = 0, closed = 0;
  if (isEventStore(store)) {
    const data = eventDayData(store.id, y, m, d);
    for (const id of data.employeeIds) people.push({ id, name: employeeName(id), ...eventShiftHours(store.id, y, m, data.employeeShifts[id] || '') });
  } else if (hasSlots(store.id)) {
    const settings = slotSettings(store.id, y, m);
    for (const t of enabledTurns(store.id)) {
      const id = getSlot(store.id, y, m, d, t);
      if (id === STORE_CLOSED) closed++;
      else if (!id) open++;
      else { const s = slotHoursOn(store.id, y, m, d, t, settings); people.push({ id, name: employeeName(id), start: s.start, end: s.end }); }
    }
  } else for (const emp of employeesInMonth(store.id, y, m)) {
    const e = getShift(store.id, emp.id, date, 'plan');
    if (e?.type === 'Loja Encerrada') closed++;
    else if (e?.type === 'Trabalho' && !approvedLeaveOn(emp.id, date)) people.push({ id: emp.id, name: emp.name, start: e.start, end: e.end });
  }
  // «Por atribuir» só conta lojas que já têm escala neste dia.
  return { people, closed, open: people.length || closed ? open : 0 };
}

export function render() {
  const now = new Date(), y = now.getFullYear(), m = now.getMonth() + 1, d = now.getDate(), iso = today();
  if (!view.year) Object.assign(view, defaultPeriod());
  setHeader({ title: 'Painel principal', compact: true });
  const stores = storesView();
  const team = new Map(stores.map(s => [s.id, teamOn(s, y, m, d)]));
  const cur = new Map(stores.map(s => [s.id, Array.from({ length: d }, (_, i) => revenueForDay(s.id, cellDate(y, m, i + 1)))]));
  const working = new Set([...team.values()].flatMap(t => t.people.map(p => p.id))).size;
  const salesIn = (period, annual) => eur0(sum(salesByStore(period, annual).map(r => r.total)));

  const kpi = (iconName, tone, label, value, sub) => h('div', { class: 'nk tone-' + tone }, h('span', { class: 'nk-t' }, h('i', { html: icon(iconName, 17) }), label), h('strong', { text: value }), h('small', { text: sub }));
  const summary = box('Resumo geral', `${WEEKDAYS[now.getDay()]}, ${d} de ${MONTHS[m - 1]}`,
    h('button', { class: 'btn btn-sm', type: 'button', 'aria-label': 'Atualizar', html: icon('sync', 15, 2) + '<span>Atualizar</span>', onclick: syncNow }), 'nk-box',
    h('div', { class: 'nks' },
      kpi('receipt', 'blue', 'Faturação do mês', salesIn(monthKey(view.year, view.month), false), MONTHS[view.month - 1] + ' ' + view.year),
      kpi('euro', 'green', 'Faturação do ano', salesIn(String(view.year), true), 'Ano ' + view.year),
      kpi('users', 'amber', 'A trabalhar hoje', String(working), `de ${state.employees.length} colaboradores`)));

  pageEl().replaceChildren(h('div', { class: 'nx-grid' },
    h('div', { class: 'nx-main' }, periodBar(), summary, h('div', { class: 'nx-two' }, sellers(), nextMonth(stores, y, m)), storesToday(stores, team, cur, d), modules()),
    side(stores, team, iso)));
}

// Separador do topo: acumulado do mês ou do ano, e o período a consultar.
function periodBar() {
  const pick = (label, items, key) => {
    const s = options(h('select', { class: 'select', 'aria-label': label }), items, String(view[key]));
    s.addEventListener('change', () => { view[key] = Number(s.value); render(); });
    return s;
  };
  return h('div', { class: 'period-bar' },
    segmented([['month', 'Mês'], ['year', 'Ano']], view.mode, v => { view.mode = v; render(); }, 'Acumulado'),
    view.mode === 'month' ? pick('Mês', MONTHS.map((n, i) => [String(i + 1), n]), 'month') : null,
    pick('Ano', CONFIG.years.map(v => [String(v), String(v)]), 'year'));
}

// Top 10 e Bottom 10 dos vendedores. O faturado de cada pessoa vem dos Vencimentos:
// só o vê quem já tem acesso a esse módulo, e só fica em memória.
function sellers() {
  const month = view.mode === 'month', body = h('div');
  const allowed = state.me?.modules?.['vencimentos-colaboradores'] === true;
  const note = text => body.replaceChildren(h('div', { class: 'nx-empty', text }));
  const list = (title, rows, max, from) => h('div', {}, h('h4', { text: title }), h('ol', {}, rows.map((r, i) => h('li', {},
    h('a', { href: '#/modulo/vencimentos-colaboradores/pessoa/' + encodeURIComponent(r.id) }, h('i', { text: String(from(i)) }), h('span', { text: r.name }), h('b', { text: money(r.amount) }),
      h('em', { style: { width: Math.max(2, 100 * r.amount / max) + '%' } }))))));
  const draw = () => {
    const all = staffRanking(view.year, month ? view.month : 0);
    if (!all.length) return note(`Ainda não há faturado registado nos Vencimentos ${month ? 'neste mês' : 'neste ano'}.`);
    body.replaceChildren(h('div', { class: 'rank' },
      list('Top 10 vendedores', all.slice(0, 10), all[0].amount, i => i + 1),
      list('Bottom 10 vendedores', all.slice(-10).reverse(), all[0].amount, i => all.length - i)));
  };
  if (!allowed) note('Reservado a quem tem acesso aos Vencimentos Colaboradores.');
  else {
    if (state.rhLoadedAt) draw(); else note('A obter os Vencimentos…');
    const waiting = !state.rhLoadedAt;
    refreshStaffRevenue().then(() => {
      if (!waiting || !body.isConnected) return;
      if (state.rhLoadedAt) draw(); else note('Não foi possível obter os Vencimentos. Verifica a ligação à internet e toca em «Início» para tentar de novo.');
    });
  }
  return box('Vendedores', 'faturado em ' + (month ? MONTHS[view.month - 1] + ' ' : '') + view.year, allowed ? link('Ver todos', '#/modulo/vencimentos-totais') : null, 'sellers', body);
}

// Horários do mês seguinte: lojas completas e lojas onde ainda faltam turnos.
// Mesma conta do «Progresso» em Horário Lojas: um turno com férias aprovadas está por preencher; «Loja Encerrada» conta como feito.
function scheduleProgress(store, y, m) {
  const days = daysIn(y, m), slots = hasSlots(store.id), turns = slots ? enabledTurns(store.id) : [0];
  const people = slots ? [] : employeesInMonth(store.id, y, m);
  let done = 0;
  for (let d = 1; d <= days; d++) {
    const date = cellDate(y, m, d);
    if (slots) for (const t of turns) { const id = getSlot(store.id, y, m, d, t); if (id && !approvedLeaveOn(id, date)) done++; }
    // Loja com horário por pessoa: o dia está feito quando alguém trabalha ou a loja está encerrada.
    else if (people.some(e => { const type = getShift(store.id, e.id, date, 'plan')?.type; return type === 'Loja Encerrada' || (type === 'Trabalho' && !approvedLeaveOn(e.id, date)); })) done++;
  }
  return { store, done, left: days * turns.length - done, unit: slots ? '' : days * turns.length - done === 1 ? ' dia' : ' dias' };
}

function nextMonth(stores, y, m) {
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  const title = 'Horários de ' + MONTHS[nm - 1];
  if (!CONFIG.years.includes(ny)) return box(title, '', null, 'next', h('div', { class: 'nx-empty', text: 'Este mês ainda não está disponível na app.' }));
  // Os eventos não entram: não têm turnos fixos para completar.
  const all = stores.filter(s => !isEventStore(s)).map(s => scheduleProgress(s, ny, nm));
  const missing = all.filter(x => x.left), complete = all.filter(x => !x.left);
  const row = x => h('a', { class: x.left ? 'todo' : 'done', href: `#/modulo/horario-lojas/loja/${encodeURIComponent(x.store.id)}/${ny}/${nm}` },
    h('i', { html: icon(x.left ? 'clock' : 'check', 14, 2.4) }), h('span', { text: x.store.name }),
    h('b', { text: !x.left ? 'Feito' : !x.done ? 'Por começar' : `${x.left === 1 ? 'Falta' : 'Faltam'} ${x.left}${x.unit}` }));
  const group = (label, items) => items.length ? [h('h4', { text: `${label} (${items.length})` }), ...items.map(row)] : [];
  return box(title, ny === y ? '' : String(ny), null, 'next',
    h('div', { class: 'next-sum' }, h('strong', { text: `${complete.length} de ${all.length}` }), h('span', { text: all.length === 1 ? 'loja completa' : 'lojas completas' })),
    h('progress', { max: all.length || 1, value: complete.length, 'aria-label': 'Lojas com horário completo' }),
    ...group('Faltam', missing), ...group('Completos', complete));
}

function storesToday(stores, team, cur, d) {
  const active = stores.filter(s => { const t = team.get(s.id); return t.people.length || t.closed || sum(cur.get(s.id)); });
  const cities = orderedCities(active);
  if (area && !cities.includes(area)) area = '';
  const body = h('tbody'), tabs = h('span', { class: 'segwrap' });
  const draw = () => {
    tabs.replaceChildren(segmented([['', 'Todas'], ...cities.map(c => [c, c])], area, v => { area = v; draw(); }, 'Zona'), link('Ver todas', '#/modulo/resumo-horarios'));
    body.replaceChildren(...active.filter(s => !area || s.city === area).map(s => {
      const t = team.get(s.id), [cls, label] = t.people.length ? ['ok', 'Aberta'] : t.closed ? ['danger', 'Encerrada'] : ['', 'Sem escala'];
      return h('tr', {},
        h('td', {}, h('a', { href: `#/modulo/horario-lojas/loja/${encodeURIComponent(s.id)}`, title: 'Abrir no Horário Lojas' }, h('b', { text: s.name })), h('small', { text: s.city })),
        h('td', {}, h('div', { class: 'faces' }, t.people.map(p => h('span', { class: 'face', title: p.name, text: initials(p.name) })), h('span', { class: 'nm', text: t.people.map(p => p.name.split(' ')[0]).join(', ') || '—' }))),
        h('td', {}, h('span', { class: 'badge ' + cls, text: label })),
        h('td', { class: 'money', text: money(cur.get(s.id)[d - 1]) }),
        h('td', { class: 'money hm' }, h('b', { text: money(sum(cur.get(s.id))) })));
    }));
    if (!active.length) body.replaceChildren(h('tr', {}, h('td', { colspan: '5', class: 'muted', text: 'Ainda não há escalas nem faturação neste mês.' })));
  };
  draw();
  return box('Lojas hoje', '', tabs, 'tbl', h('table', { class: 'table' }, h('thead', {}, h('tr', {}, ['Loja', 'Equipa', 'Estado', 'Hoje', 'Mês'].map((t, i) => h('th', { class: i === 4 ? 'money hm' : i === 3 ? 'money' : null, text: t })))), body));
}

function side(stores, team, iso) {
  const row = (name, sub, end, cls = '') => h('div', { class: 'prow' }, h('span', { class: 'face', text: initials(name) }), h('div', {}, h('b', { text: name }), h('small', { text: sub })), h('em', { class: cls, text: end }));
  const none = text => h('div', { class: 'nx-empty', text });
  const short = date => ptDate(date).slice(0, 5);
  const work = stores.flatMap(s => team.get(s.id).people.map(p => row(p.name, s.name, p.start && p.end ? p.start + '–' + p.end : '')));
  const cards = [box('A trabalhar hoje', '', link('Ver todos', '#/modulo/resumo-horarios'), 'pl', ...(work.length ? work.slice(0, 6) : [none('Sem escala para hoje.')]))];
  // Férias já aprovadas: a mesma lista que os horários usam para bloquear turnos.
  const leave = state.leave.filter(r => r.end >= iso && state.employees.some(e => e.id === r.employeeId)).sort((a, b) => a.start.localeCompare(b.start)).slice(0, 4);
  cards.push(box('Próximas férias', '', canAccess('mapa-ferias') ? link('Abrir mapa', '#/modulo/mapa-ferias') : null, 'pl', ...(leave.length ? leave.map(r => row(employeeName(r.employeeId), `${short(r.start)} a ${short(r.end)}`, r.start <= iso ? 'A decorrer' : 'Aprovado', 'gd')) : [none('Sem férias aprovadas marcadas.')])));
  // Os pedidos são dados de RH: só aparecem a quem tem acesso e depois de abertos (o painel não os vai buscar).
  if (canAccess('pedidos-trocas-outros')) {
    const pending = state.rh.pedidos.filter(r => r.status === 'Pendente');
    cards.push(box('Pedidos por aprovar', '', link('Abrir', '#/modulo/pedidos-trocas-outros'), 'pl', ...(!state.rhLoadedAt ? [none('Abre os pedidos para os consultar.')]
      : pending.length ? pending.slice(0, 4).map(r => row(r.person || '—', r.kind || '', short(r.start))) : [none('Nenhum pedido pendente.')])));
  }
  return h('aside', { class: 'nx-side', 'aria-label': 'Hoje' }, ...cards);
}

// Grelha de módulos, com pesquisa e filtros.
function modules() {
  const grid = h('div', { class: 'nx-mods' });
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrar módulos' });
  const drawChips = () => chips.replaceChildren(...[['all', 'Todos'], ...CATEGORIES.map(c => [c.id, c.short])].map(([id, label]) =>
    h('button', { type: 'button', class: 'chip', 'aria-pressed': String(filter === id), text: label, onclick: () => { filter = id; drawChips(); drawGrid(); } })));
  const drawGrid = () => {
    const q = normalize(query);
    const mods = CATEGORIES.filter(c => filter === 'all' || filter === c.id).flatMap(c => modulesIn(c.id)).filter(m => !q || normalize(m.name + ' ' + m.description).includes(q));
    grid.replaceChildren(mods.length ? h('div', { class: 'module-grid' }, mods.map(moduleCard)) : h('div', { class: 'card empty' }, h('strong', { text: 'Nenhum módulo encontrado' }), h('span', { text: 'Experimenta outro termo de pesquisa.' })));
  };
  drawChips();
  drawGrid();
  return h('section', { class: 'nx-mods' }, h('div', { class: 'section-title' }, h('h2', { text: 'Módulos' })),
    h('div', { class: 'toolbar' }, h('div', { class: 'grow' }, searchBox('Pesquisar módulos', query, v => { query = v; drawGrid(); })), chips), grid);
}

function moduleCard(m) {
  const locked = isLocked(m.id);
  return h('a', { class: 'module-card tone-' + m.tone + (locked ? ' locked' : ''), href: '#/modulo/' + m.id },
    h('span', { class: 'icon-tile', html: icon(m.icon) }),
    h('div', { class: 'mc-text' }, h('h3', { text: m.name }), h('p', { text: m.description })),
    locked ? h('span', { class: 'mc-lock', title: 'Acesso reservado', 'aria-label': 'Acesso reservado', html: icon('lock', 15, 2.2) })
      : h('span', { class: 'mc-arrow', 'aria-hidden': 'true', html: icon('chevron', 16, 2.2) }));
}
