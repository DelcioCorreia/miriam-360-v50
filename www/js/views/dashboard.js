// Painel principal: faturação do período, vendedores e equipa de hoje.
import { h, options } from '../core/dom.js';
import { icon } from '../ui/icons.js';
import { state, storesView, employeesSorted, canAccess, approvedLeaveOn, syncNow } from '../core/store.js';
import { setHeader, pageEl } from '../ui/shell.js';
import { CONFIG } from '../config.js';
import { MONTHS, WEEKDAYS, normalize, money, monthKey, today, cellDate, daysIn, initials, ptDate } from '../core/format.js';
import { getSlot, slotSettings, slotHoursOn, employeeName, employeesInMonth, getShift, eventDayData, eventShiftHours, STORE_CLOSED, personDayStatus, salesByStore, staffRanking, refreshStaffRevenue, staffRestSummary } from '../domain/logic.js';
import { hasSlots, enabledTurns, isEventStore } from '../domain/stores.js';
import { segmented, defaultPeriod } from './common.js';

const staffView = { day: 0, tab: 'work' };
let ranking = 'month', rankingStore = '', restPeriod = 'month';

const euros = new Intl.NumberFormat('pt-PT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' });
const eur0 = v => euros.format(v);
const link = (text, href) => h('a', { class: 'nx-link', href, text });
const sum = list => list.reduce((s, v) => s + v, 0);

function box(title, sub, end, cls, ...content) {
  return h('section', { class: 'nx ' + cls },
    h('header', {}, h('b', { text: title }), sub ? h('small', { text: sub }) : null, end ? h('span', { class: 'end' }, end) : null),
    h('div', { class: 'nx-in' }, ...content));
}

// Quem trabalha em cada loja num dia, lido dos horários. Quem tem férias aprovadas nesse dia não conta.
function teamOn(store, y, m, d) {
  const date = cellDate(y, m, d), people = [];
  let closed = false;
  const add = (ref, hours) => {
    const emp = state.employees.find(e => e.id === ref || normalize(e.name) === normalize(ref)), id = emp?.id || ref;
    if (!approvedLeaveOn(id, date) && !people.some(p => p.id === id && p.start === hours?.start)) people.push({ id, name: emp?.name || employeeName(ref), start: hours?.start || '', end: hours?.end || '' });
  };
  if (isEventStore(store)) {
    const data = eventDayData(store.id, y, m, d);
    for (const id of data.employeeIds) add(id, eventShiftHours(store.id, y, m, data.employeeShifts[id] || ''));
  } else if (hasSlots(store.id)) {
    const settings = slotSettings(store.id, y, m);
    for (const t of enabledTurns(store.id)) {
      const id = getSlot(store.id, y, m, d, t);
      if (id === STORE_CLOSED) closed = true;
      else if (id) add(id, slotHoursOn(store.id, y, m, d, t, settings));
    }
  } else for (const emp of employeesInMonth(store.id, y, m)) {
    const e = getShift(store.id, emp.id, date, 'plan');
    if (e?.type === 'Loja Encerrada') closed = true;
    else if (e?.type === 'Trabalho') add(emp.id, e);
  }
  return { people, closed };
}

export function render() {
  const now = new Date(), y = now.getFullYear(), m = now.getMonth() + 1, d = now.getDate(), iso = today();
  const period = defaultPeriod();
  setHeader({ title: 'Painel principal', compact: true });
  const stores = storesView();
  const working = new Set(stores.flatMap(s => teamOn(s, y, m, d).people.map(p => p.id))).size;
  const salesIn = (period, annual) => eur0(sum(salesByStore(period, annual).map(r => r.total)));

  const kpi = (iconName, tone, label, value, sub) => h('div', { class: 'nk tone-' + tone }, h('span', { class: 'nk-t' }, h('i', { html: icon(iconName, 17) }), label), h('strong', { text: value }), h('small', { text: sub }));
  const summary = box('Resumo geral', `${WEEKDAYS[now.getDay()]}, ${d} de ${MONTHS[m - 1]}`,
    h('button', { class: 'btn btn-sm', type: 'button', 'aria-label': 'Atualizar', html: icon('sync', 15, 2) + '<span>Atualizar</span>', onclick: syncNow }), 'nk-box',
    h('div', { class: 'nks' },
      kpi('receipt', 'blue', 'Faturação do mês', salesIn(monthKey(period.year, period.month), false), MONTHS[period.month - 1] + ' ' + period.year),
      kpi('euro', 'green', 'Faturação do ano', salesIn(String(period.year), true), 'Ano ' + period.year),
      kpi('users', 'amber', 'A trabalhar hoje', String(working), `de ${state.employees.length} colaboradores`)));

  pageEl().replaceChildren(h('div', { class: 'nx-grid' },
    h('div', { class: 'nx-main' }, summary, h('div', { class: 'nx-two' }, sellers(period, stores), nextMonth(stores, y, m)), staff(stores, now), restOverview(period)),
    side(iso)));
}

// Top 10 e Bottom 10 dos vendedores (total ou por loja). O faturado de cada pessoa vem dos Vencimentos:
// só o vê quem já tem acesso a esse módulo, e só fica em memória.
function sellers({ year, month }, stores) {
  const body = h('div'), ctrls = h('div', { class: 'sellers-ctrls' }), tabs = h('span');
  const allowed = state.me?.modules?.['vencimentos-colaboradores'] === true;
  const shops = stores.filter(s => !isEventStore(s));
  if (rankingStore && !shops.some(s => s.id === rankingStore)) rankingStore = '';
  const storeSelect = options(h('select', { class: 'select sellers-store', 'aria-label': 'Filtrar vendedores por loja' }), [['', 'Total'], ...shops.map(s => [s.id, s.name])], rankingStore);
  const note = text => body.replaceChildren(h('div', { class: 'nx-empty', text }));
  const list = (title, rows, max, from) => h('div', {}, h('h4', { text: title }), h('ol', {}, rows.map((r, i) => h('li', {},
    h('a', { href: '#/modulo/vencimentos-colaboradores/pessoa/' + encodeURIComponent(r.id) }, h('i', { text: String(from(i)) }), h('span', { text: r.name }), h('b', { text: money(r.amount) }),
      h('em', { style: { width: Math.max(2, 100 * r.amount / max) + '%' } }))))));
  const draw = () => {
    const annual = ranking === 'year', selected = rankingStore ? shops.find(s => s.id === rankingStore) : null;
    const all = staffRanking(year, annual ? 0 : month, selected?.id || '');
    tabs.replaceChildren(segmented([['month', 'Mês'], ['year', 'Ano']], ranking, v => { ranking = v; draw(); }, 'Acumulado do mês ou do ano'));
    if (!ctrls.childElementCount) ctrls.append(storeSelect, tabs);
    const when = annual ? String(year) : MONTHS[month - 1] + ' ' + year;
    if (!all.length) return note(selected ? `Ainda não há faturado registado nos Vencimentos em ${selected.name} (${when}).` : `Ainda não há faturado registado nos Vencimentos em ${when}.`);
    body.replaceChildren(h('div', { class: 'rank' },
      list('Top 10 vendedores', all.slice(0, 10), all[0].amount, i => i + 1),
      list('Bottom 10 vendedores', all.slice(-10).reverse(), all[0].amount, i => all.length - i)));
  };
  storeSelect.addEventListener('change', () => { rankingStore = storeSelect.value; draw(); });
  if (!allowed) note('Reservado a quem tem acesso aos Vencimentos Colaboradores.');
  else {
    if (state.rhLoadedAt) draw(); else note('A obter os Vencimentos…');
    const waiting = !state.rhLoadedAt;
    refreshStaffRevenue().then(() => {
      if (!waiting || !body.isConnected) return;
      if (state.rhLoadedAt) draw(); else note('Não foi possível obter os Vencimentos. Verifica a ligação à internet e toca em «Início» para tentar de novo.');
    });
  }
  return box('Vendedores', 'valor faturado', ctrls, 'sellers', body);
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

// Equipa de hoje, amanhã ou depois de amanhã: quem trabalha (por loja) e quem está de folga.
function staff(stores, now) {
  const body = h('div'), days = h('span'), tabs = h('div', { class: 'staff-tabs' }), when = h('small');
  const draw = () => {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + staffView.day), y = at.getFullYear(), m = at.getMonth() + 1, d = at.getDate(), date = cellDate(y, m, d);
    const teams = stores.map(s => ({ store: s, ...teamOn(s, y, m, d) }));
    const busy = new Set(teams.flatMap(t => t.people.map(p => p.id)));
    const planned = busy.size > 0 || teams.some(t => t.closed);
    const off = planned ? employeesSorted().filter(e => !busy.has(e.id)) : [];
    when.textContent = `${WEEKDAYS[at.getDay()]}, ${d} de ${MONTHS[m - 1]}`;
    days.replaceChildren(segmented([[0, 'Hoje'], [1, 'Amanhã'], [2, 'Depois de amanhã']], staffView.day, v => { staffView.day = v; draw(); }, 'Dia'));
    tabs.replaceChildren(segmented([['work', `A trabalhar (${busy.size})`], ['off', `De folga (${off.length})`]], staffView.tab, v => { staffView.tab = v; draw(); }, 'Equipa'));
    const person = (p, end, cls) => h('div', { class: 'prow' }, h('span', { class: 'face', text: initials(p.name) }), h('div', {}, h('b', { text: p.name })), h('em', { class: cls || null, text: end }));
    const none = text => body.replaceChildren(h('div', { class: 'nx-empty', text }));
    if (!planned) return none('Ainda não há horários marcados para este dia.');
    if (staffView.tab === 'work') {
      if (!busy.size) return none('Ninguém está marcado para trabalhar neste dia.');
      return body.replaceChildren(h('div', { class: 'staff-grid' }, teams.filter(t => t.people.length).map(t => h('section', {},
        h('a', { class: 'staff-store', href: `#/modulo/horario-lojas/loja/${encodeURIComponent(t.store.id)}/${y}/${m}`, text: t.store.name }),
        t.people.map(p => person(p, p.start && p.end ? p.start + '–' + p.end : ''))))));
    }
    if (!off.length) return none('Ninguém está de folga neste dia.');
    // Mostra o motivo marcado no Horário ao Colaborador (férias, baixa, falta…); sem motivo, é folga.
    body.replaceChildren(h('div', { class: 'staff-grid' }, off.map(e => { const why = personDayStatus(e.id, date); return person(e, why, why === 'Folga' ? '' : why === 'Férias' ? 'gd' : 'wn'); })));
  };
  draw();
  const card = box('Equipa', '', days, 'staff', tabs, body);
  card.querySelector('header b').after(when);
  return card;
}

function side(iso) {
  const row = (name, sub, end, cls = '') => h('div', { class: 'prow' }, h('span', { class: 'face', text: initials(name) }), h('div', {}, h('b', { text: name }), h('small', { text: sub })), h('em', { class: cls, text: end }));
  const none = text => h('div', { class: 'nx-empty', text });
  const short = date => ptDate(date).slice(0, 5);
  const cards = [];
  // Férias já aprovadas: a mesma lista que os horários usam para bloquear turnos.
  const leave = state.leave.filter(r => r.end >= iso && state.employees.some(e => e.id === r.employeeId)).sort((a, b) => a.start.localeCompare(b.start)).slice(0, 4);
  cards.push(box('Próximas férias', '', canAccess('mapa-ferias') ? link('Abrir mapa', '#/modulo/mapa-ferias') : null, 'pl', ...(leave.length ? leave.map(r => row(employeeName(r.employeeId), `${short(r.start)} a ${short(r.end)}`, r.start <= iso ? 'A decorrer' : 'Aprovado', 'gd')) : [none('Sem férias aprovadas marcadas.')])));
  // Os pedidos são dados de RH: só aparecem a quem tem acesso e depois de abertos (o painel não os vai buscar).
  if (canAccess('pedidos-trocas-outros')) {
    const pending = state.rh.pedidos.filter(r => r.status === 'Pendente');
    cards.push(box('Pedidos por aprovar', '', link('Abrir', '#/modulo/pedidos-trocas-outros'), 'pl', ...(!state.rhLoadedAt ? [none('Abre os pedidos para os consultar.')]
      : pending.length ? pending.slice(0, 4).map(r => row(r.person || '—', r.kind || '', short(r.start))) : [none('Nenhum pedido pendente.')])));
  }
  return h('aside', { class: 'nx-side', 'aria-label': 'Férias e pedidos' }, ...cards);
}

// Folgas seguidas e fins de semana por colaborador (ordenado por fins de semana, folgas juntas e folgas separadas).
function restOverview({ year, month }) {
  const body = h('div'), tabs = h('span'), sub = h('small');
  const pill = (n, cls) => h('span', { class: 'r-num ' + (n ? cls : 'zero'), text: String(n) });
  const draw = () => {
    const annual = restPeriod === 'year';
    const when = annual ? 'Ano ' + year : MONTHS[month - 1] + ' ' + year;
    sub.textContent = when;
    tabs.replaceChildren(segmented([['month', 'Mês'], ['year', 'Ano']], restPeriod, v => { restPeriod = v; draw(); }, 'Folgas do mês ou do ano'));
    const rows = staffRestSummary(year, annual ? 0 : month);
    if (!rows.length) return body.replaceChildren(h('div', { class: 'nx-empty', text: `Ainda não há horários marcados em ${annual ? year : when}.` }));
    const trs = rows.map(r => h('tr', {},
      h('td', {}, h('a', { class: 'r-who', href: '#/modulo/horario-colaborador/pessoa/' + encodeURIComponent(r.id) },
        h('span', { class: 'face', text: initials(r.name) }), h('b', { text: r.name }))),
      h('td', { class: 'num' }, pill(r.weekends, 'wk')),
      h('td', { class: 'num' }, pill(r.consecutive, 'co')),
      h('td', { class: 'num' }, pill(r.separated, 'sp'))));
    body.replaceChildren(h('div', { class: 'rest-wrap' },
      h('table', { class: 'rest-table' },
        h('thead', {}, h('tr', {},
          h('th', { text: 'Colaborador' }),
          h('th', { class: 'num', text: 'Fins de semana', title: 'Sábado e domingo de folga' }),
          h('th', { class: 'num', text: 'Folgas juntas', title: 'Dois ou mais dias seguidos de folga (ex.: segunda e terça)' }),
          h('th', { class: 'num', text: 'Folgas separadas', title: 'Dias de folga isolados (ex.: segunda e sexta)' }))),
        h('tbody', {}, trs))));
  };
  draw();
  const card = box('Folgas seguidas e Fins de semana', '', tabs, 'rest', body);
  card.querySelector('header b').after(sub);
  return card;
}
