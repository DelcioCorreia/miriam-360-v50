// Painel principal: resumo do dia, faturação, equipa de hoje e módulos.
// Só consulta dados já presentes no dispositivo: não grava nem faz pedidos novos ao servidor.
import { h } from '../core/dom.js';
import { icon } from '../ui/icons.js';
import { CATEGORIES } from '../domain/catalog.js';
import { state, storesView, canAccess, approvedLeaveOn, syncNow } from '../core/store.js';
import { setHeader, pageEl, modulesIn, isLocked } from '../ui/shell.js';
import { CONFIG } from '../config.js';
import { searchBox } from '../ui/widgets.js';
import { MONTHS, MONTHS_SHORT, WEEKDAYS, normalize, money, today, cellDate, daysIn, initials, ptDate } from '../core/format.js';
import { revenueForDay, getSlot, slotSettings, slotHoursOn, employeeName, employeesInMonth, getShift, eventDayData, eventShiftHours, STORE_CLOSED } from '../domain/logic.js';
import { hasSlots, enabledTurns, isEventStore, orderedCities } from '../domain/stores.js';
import { segmented } from './common.js';

let filter = 'all', query = '', area = '';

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
  const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
  setHeader({ title: 'Painel principal', compact: true });
  const stores = storesView();
  const team = new Map(stores.map(s => [s.id, teamOn(s, y, m, d)]));
  const monthOf = (yy, mm, until) => new Map(stores.map(s => [s.id, Array.from({ length: until }, (_, i) => revenueForDay(s.id, cellDate(yy, mm, i + 1)))]));
  const cur = monthOf(y, m, d), prev = CONFIG.years.includes(py) ? monthOf(py, pm, daysIn(py, pm)) : null;
  const perDay = (map, n) => Array.from({ length: n }, (_, i) => sum([...map.values()].map(v => v[i])));
  const A = perDay(cur, d), B = prev ? perDay(prev, daysIn(py, pm)) : [];
  const total = sum(A), revenueToday = A[d - 1], done = sum(A.slice(0, d - 1)), before = sum(B.slice(0, d - 1));
  const working = new Set([...team.values()].flatMap(t => t.people.map(p => p.id))).size;
  const open = sum([...team.values()].map(t => t.open));
  const lastWeek = new Date(y, m - 1, d - 7);
  const lastWeekTotal = sum(stores.map(s => revenueForDay(s.id, cellDate(lastWeek.getFullYear(), lastWeek.getMonth() + 1, lastWeek.getDate()))));

  const kpi = (iconName, tone, label, value, ...sub) => h('div', { class: 'nk tone-' + tone }, h('span', { class: 'nk-t' }, h('i', { html: icon(iconName, 17) }), label), h('strong', { text: value }), h('small', {}, ...sub));
  const change = done && before ? 100 * (done / before - 1) : null;
  const summary = box('Resumo geral', `${WEEKDAYS[now.getDay()]}, ${d} de ${MONTHS[m - 1]}`,
    h('button', { class: 'btn btn-sm', type: 'button', 'aria-label': 'Atualizar', html: icon('sync', 15, 2) + '<span>Atualizar</span>', onclick: syncNow }), 'nk-box',
    h('div', { class: 'nks' },
      kpi('receipt', 'blue', 'Faturação do mês', eur0(total), change === null ? MONTHS[m - 1]
        : h('span', { class: 'delta ' + (change >= 0 ? 'up' : 'down'), title: `Dias 1 a ${d - 1}, comparados com os mesmos dias de ${MONTHS[pm - 1]}` }, h('i', { html: icon('trending', 13, 2.2) }), (change >= 0 ? '+' : '−') + Math.abs(change).toFixed(1).replace('.', ',') + '%'), change === null ? '' : ' vs. ' + MONTHS[pm - 1].toLowerCase()),
      kpi('euro', 'green', 'Faturação de hoje', eur0(revenueToday), 'há uma semana: ' + eur0(lastWeekTotal)),
      kpi('users', 'amber', 'A trabalhar hoje', String(working), `de ${state.employees.length} colaboradores`),
      kpi('clock', 'rose', 'Turnos por atribuir', String(open), 'nas escalas de hoje')));

  const best = total ? A.indexOf(Math.max(...A)) : -1;
  const sales = box('Faturação diária', 'todas as lojas', link('Ver faturação', '#/modulo/faturacao-lojas'), 'sales',
    h('div', { class: 'tabs' },
      h('div', { class: 'on' }, h('small', { text: 'Total do mês' }), h('b', { text: eur0(total) })),
      h('div', {}, h('small', { text: 'Média por dia' }), h('b', { text: d > 1 ? eur0(done / (d - 1)) : '—' })),
      h('div', {}, h('small', { text: 'Melhor dia' }), h('b', { text: best < 0 ? '—' : `${best + 1} ${MONTHS_SHORT[m - 1]} · ${eur0(A[best])}` }))),
    h('div', { class: 'leg' }, h('span', { class: 'l1', text: MONTHS[m - 1] }), prev ? h('span', { class: 'l2', text: MONTHS[pm - 1] }) : null),
    chart(A, B, MONTHS[m - 1], MONTHS[pm - 1]));

  pageEl().replaceChildren(h('div', { class: 'nx-grid' },
    h('div', { class: 'nx-main' }, summary, h('div', { class: 'nx-two' }, sales, nextMonth(stores, y, m)), storesToday(stores, team, cur, d), modules()),
    side(stores, team, iso)));
}

// Gráfico de linhas: mês atual contra o mês anterior, com valores ao passar o rato ou o dedo.
function chart(A, B, nameA, nameB) {
  const N = 31, W = 640, H = 318, L = 50, R = 8, T = 10, F = 26;
  const top = Math.max(100, ...A, ...B), step = [1, 2, 2.5, 5, 10].map(k => k * 10 ** Math.floor(Math.log10(top / 4))).find(s => s * 4 >= top), max = step * 4;
  const X = i => L + (W - L - R) * i / (N - 1), Y = v => T + (H - T - F) * (1 - v / max);
  const path = a => a.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1)).join('');
  const label = v => v >= 1000 ? String(v / 1000).replace('.', ',') + ' mil' : String(v);
  const grid = [0, 1, 2, 3, 4].map(i => `<line x1="${L}" x2="${W - R}" y1="${Y(step * i)}" y2="${Y(step * i)}" class="gl"/><text x="${L - 10}" y="${Y(step * i) + 4}" text-anchor="end">${label(step * i)}</text>`).join('')
    + [1, 5, 10, 15, 20, 25, 31].map(i => `<text x="${X(i - 1)}" y="${H - 6}" text-anchor="middle">${i}</text>`).join('');
  // O dia de hoje ainda está a decorrer: a linha termina no último dia completo.
  const full = A.length > 1 ? A.slice(0, -1) : A;
  const tip = h('div', { class: 'chart-tip', hidden: true });
  const el = h('div', { class: 'chart', role: 'img', 'aria-label': `Faturação diária de ${nameA}${B.length ? ' comparada com ' + nameB : ''}`,
    html: `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true">${grid}<path d="${path(full)}L${X(full.length - 1)} ${Y(0)}L${X(0)} ${Y(0)}Z" class="ar"/><path d="${path(B)}" class="pv"/><path d="${path(full)}" class="cu"/><line y1="${T}" y2="${Y(0)}" class="hl" visibility="hidden"/></svg>` });
  el.append(tip);
  const line = el.querySelector('.hl');
  const show = e => {
    const r = el.getBoundingClientRect(), i = Math.max(0, Math.min(N - 1, Math.round(((e.clientX - r.left) / r.width * W - L) / (W - L - R) * (N - 1))));
    line.setAttribute('x1', X(i)); line.setAttribute('x2', X(i)); line.setAttribute('visibility', 'visible');
    tip.replaceChildren(h('b', { text: 'Dia ' + (i + 1) }), ...[[nameA, A[i]], [nameB, B[i]]].filter(([, v]) => v !== undefined).map(([n, v]) => h('div', { text: `${n}: ${eur0(v)}` })));
    tip.hidden = false;
    const x = X(i) / W * r.width;
    tip.style.left = (x > r.width / 2 ? x - tip.offsetWidth - 10 : x + 10) + 'px';
  };
  el.addEventListener('pointermove', show);
  el.addEventListener('pointerdown', show);
  el.addEventListener('pointerleave', () => { tip.hidden = true; line.setAttribute('visibility', 'hidden'); });
  return el;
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
