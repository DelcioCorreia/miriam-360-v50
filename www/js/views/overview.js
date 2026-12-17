// Resumo de Horários: todas as lojas e eventos num só ecrã, apenas para consulta.
import { h } from '../core/dom.js';
import { icon } from '../ui/icons.js';
import { storesView, approvedLeaveOn } from '../core/store.js';
import { setHeader, pageEl, moduleInfo } from '../ui/shell.js';
import { searchBox, monthNavigation, summaryChips, locIcon } from '../ui/widgets.js';
import { DAYS_SHORT, WEEKDAYS, cellDate, daysIn, weekday, today, normalize, ptDate } from '../core/format.js';
import { hasSlots, enabledTurns, turnLabel, orderedCities, storesInCity, isEventStore } from '../domain/stores.js';
import { getSlot, slotSettings, employeeName, employeesInMonth, getShift, eventDayData, eventShiftHours, eventShiftLabel, storeLabel, STORE_CLOSED, STORE_CLOSED_LABEL, slotHoursOn } from '../domain/logic.js';
import { parsePeriod, periodLabel, defaultPeriod, segmented } from './common.js';

const MOD = 'resumo-horarios';
const base = `#/modulo/${MOD}`;
let query = '', view = 'day', day = 0, showEmpty = false, lastPeriod = '';

const shortName = name => { const p = String(name || '').trim().split(/\s+/); return p.length > 1 ? p[0] + ' ' + p[p.length - 1][0] + '.' : p[0] || ''; };
const hours = (s, e) => s && e ? s + '–' + e : '';
const shortHours = (s, e) => s && e ? s.replace(/:00$/, '') + '–' + e.replace(/:00$/, '') : '';

// Linhas de uma loja no mês: cada linha tem uma célula por dia.
// cell: { text, title, cls: 'working' | 'lojaencerrada' | 'vacation' | '' }
function storeMonth(store, y, m) {
  const days = daysIn(y, m), rows = [];
  let assigned = 0, closed = 0, open = 0;
  if (isEventStore(store)) {
    const people = new Map();
    for (let d = 1; d <= days; d++) {
      const data = eventDayData(store.id, y, m, d);
      for (const id of data.employeeIds) {
        if (!people.has(id)) people.set(id, Array(days).fill(null));
        const shift = data.employeeShifts[id] || '', hh = eventShiftHours(store.id, y, m, shift);
        people.get(id)[d - 1] = { who: employeeName(id), what: eventShiftLabel(shift) + (hh.start && hh.end ? ' · ' + hours(hh.start, hh.end) : ''), text: shift ? 'T' + shift : '✓', sub: shortHours(hh.start, hh.end), title: `${employeeName(id)} · ${ptDate(cellDate(y, m, d))} · ${eventShiftLabel(shift)} ${hours(hh.start, hh.end)}`, cls: 'working' };
        assigned++;
      }
    }
    for (const [id, cells] of people) rows.push({ label: employeeName(id), sub: 'Evento', cells });
  } else if (hasSlots(store.id)) {
    const settings = slotSettings(store.id, y, m);
    for (const t of enabledTurns(store.id)) {
      const base = settings[t - 1];
      const cells = Array.from({ length: days }, (_, i) => {
        const d = i + 1, ref = getSlot(store.id, y, m, d, t), date = cellDate(y, m, d);
        const s = slotHoursOn(store.id, y, m, d, t, settings);
        if (ref === STORE_CLOSED) { closed++; return { who: STORE_CLOSED_LABEL, what: turnLabel(store.id, t) + ' · ' + hours(s.start, s.end), text: 'Encerrada', title: `${ptDate(date)} · ${turnLabel(store.id, t)} · ${STORE_CLOSED_LABEL}`, cls: 'lojaencerrada' }; }
        if (!ref) { open++; return null; }
        assigned++;
        const leave = approvedLeaveOn(ref, date);
        return { who: employeeName(ref), what: turnLabel(store.id, t) + ' · ' + hours(s.start, s.end) + (leave ? ' · Férias aprovadas — rever' : ''), text: shortName(employeeName(ref)), title: `${ptDate(date)} · ${turnLabel(store.id, t)} ${hours(s.start, s.end)} · ${employeeName(ref)}${leave ? ' · Férias aprovadas — rever' : ''}`, cls: leave ? 'vacation' : 'working' };
      });
      rows.push({ label: turnLabel(store.id, t), sub: hours(base.start, base.end), cells });
    }
  } else {
    for (const emp of employeesInMonth(store.id, y, m)) {
      const cells = Array.from({ length: days }, (_, i) => {
        const date = cellDate(y, m, i + 1), e = getShift(store.id, emp.id, date, 'plan');
        if (approvedLeaveOn(emp.id, date)) return { who: emp.name, what: 'Férias aprovadas', text: 'Férias', title: `${emp.name} · ${ptDate(date)} · Férias aprovadas`, cls: 'vacation' };
        if (!e) return null;
        if (e.type === 'Trabalho') { assigned++; return { who: emp.name, what: hours(e.start, e.end), text: shortHours(e.start, e.end), title: `${emp.name} · ${ptDate(date)} · ${hours(e.start, e.end)}`, cls: 'working' }; }
        if (e.type === 'Loja Encerrada') { closed++; return { who: STORE_CLOSED_LABEL, what: '', text: 'Encerrada', title: `${ptDate(date)} · ${STORE_CLOSED_LABEL}`, cls: 'lojaencerrada' }; }
        return { who: emp.name, what: e.type, text: e.type, title: `${emp.name} · ${ptDate(date)} · ${e.type}`, cls: normalize(e.type).replace(/[^a-z]/g, '') };
      });
      rows.push({ label: emp.name, sub: emp.role || 'Colaborador', cells });
    }
  }
  return { rows, assigned, closed, open, empty: !rows.some(r => r.cells.some(Boolean)) };
}

export function render({ year, month } = {}) {
  const info = moduleInfo(MOD);
  const period = parsePeriod(year, month) || defaultPeriod();
  const y = period.year, m = period.month, days = daysIn(y, m);
  const key = y + '-' + m;
  if (key !== lastPeriod) {
    lastPeriod = key;
    const now = new Date();
    day = now.getFullYear() === y && now.getMonth() + 1 === m ? now.getDate() : 1;
  }
  day = Math.min(Math.max(1, day), days);
  const hrefFor = (yy, mm) => `${base}/periodo/${yy}/${mm}`;
  setHeader({ title: info.name, eyebrow: `Horários · ${periodLabel(y, m)}`, lead: 'Todas as lojas e eventos num só ecrã. Apenas consulta: para alterar, abre o Horário Lojas.',
    actions: [monthNavigation(y, m, hrefFor)] });

  const again = () => render({ year: y, month: m });
  const list = h('div', { style: { display: 'grid', gap: '18px' } });
  const kpiBox = h('div');
  const draw = () => {
    const q = normalize(query);
    const stores = storesView();
    const data = new Map(stores.map(s => [s.id, storeMonth(s, y, m)]));
    let assigned = 0, closed = 0, open = 0, active = 0;
    // «Por atribuir» só conta lojas que já têm escala neste mês.
    for (const d of data.values()) { assigned += d.assigned; closed += d.closed; if (!d.empty) { active++; open += d.open; } }
    kpiBox.replaceChildren(summaryChips([['Lojas com escala', active + ' / ' + stores.length], ['Turnos atribuídos', assigned, true], ['Loja encerrada', closed], ['Por atribuir', open]]));
    const matches = s => !q || normalize(s.name + ' ' + s.city).includes(q) || data.get(s.id).rows.some(r => normalize(r.label).includes(q) || r.cells.some(c => c && normalize(c.title).includes(q)));
    const sections = [];
    let hidden = 0;
    for (const city of orderedCities(stores)) {
      const items = storesInCity(stores, city).filter(matches).filter(s => showEmpty || q || !data.get(s.id).empty || (hidden++, false));
      if (!items.length) continue;
      sections.push(h('section', { style: { display: 'grid', gap: '12px' } },
        h('div', { class: 'section-title' }, h('h2', { text: city }), h('span', { text: items.length + ' ' + (city === 'Eventos' ? (items.length === 1 ? 'evento' : 'eventos') : items.length === 1 ? 'loja' : 'lojas') })),
        view === 'day' ? dayTable(items, data, y, m) : h('div', { style: { display: 'grid', gap: '14px' } }, items.map(s => monthCard(s, data.get(s.id), y, m)))));
    }
    if (!sections.length) sections.push(h('div', { class: 'card empty' }, h('span', { class: 'icon-tile lg tone-blue', html: icon('calendar') }),
      h('strong', { text: q ? 'Nada encontrado' : 'Ainda não há horários neste mês' }), h('span', { text: q ? 'Experimenta pesquisar por outra loja ou colaborador.' : 'Os horários aparecem aqui assim que forem preenchidos no Horário Lojas.' })));
    if (hidden) sections.push(h('button', { type: 'button', class: 'btn btn-tonal btn-sm', style: { justifySelf: 'start' }, text: `Mostrar ${hidden} ${hidden === 1 ? 'loja' : 'lojas'} sem escala`, onclick: () => { showEmpty = true; draw(); } }));
    else if (showEmpty && !q) sections.push(h('button', { type: 'button', class: 'btn btn-tonal btn-sm', style: { justifySelf: 'start' }, text: 'Esconder lojas sem escala', onclick: () => { showEmpty = false; draw(); } }));
    list.replaceChildren(...sections);
  };

  const dayNav = view === 'day' ? h('div', { class: 'month-nav' },
    h('button', { class: 'btn btn-icon', type: 'button', 'aria-label': 'Dia anterior', disabled: day <= 1, html: icon('left', 22, 2), onclick: () => { day--; again(); } }),
    h('strong', { class: 'nowrap', text: `${WEEKDAYS[weekday(y, m, day)]}, ${day}` }),
    h('button', { class: 'btn btn-icon', type: 'button', 'aria-label': 'Dia seguinte', disabled: day >= days, html: icon('right', 22, 2), onclick: () => { day++; again(); } })) : null;

  draw();
  pageEl().replaceChildren(
    h('div', { class: 'toolbar', style: { justifyContent: 'space-between', alignItems: 'center' } },
      segmented([['day', 'Por dia'], ['month', 'Mês completo']], view, v => { view = v; again(); }, 'Vista'), dayNav),
    h('div', { class: 'toolbar' }, h('div', { class: 'grow' }, searchBox('Pesquisar loja ou colaborador', query, v => { query = v; draw(); }))),
    kpiBox, list,
    h('p', { class: 'muted', style: { fontSize: '13px', margin: '0 4px' } }, h('span', { class: 'legend-dot working' }), ' Atribuído  ', h('span', { class: 'legend-dot lojaencerrada' }), ' Loja encerrada  ', h('span', { class: 'legend-dot vacation' }), ' Férias'));
}

// Vista por dia: uma linha por loja com quem trabalha nesse dia.
function dayTable(items, data, y, m) {
  const isToday = cellDate(y, m, day) === today();
  return h('div', { class: 'table-wrap' }, h('table', { class: 'table overview-day' },
    h('thead', {}, h('tr', {}, h('th', { text: 'Loja' }), h('th', { text: (isToday ? 'Hoje · ' : '') + ptDate(cellDate(y, m, day)) }))),
    h('tbody', {}, items.map(s => {
      // Uma etiqueta por pessoa/turno; «Loja Encerrada» repetida em várias pessoas aparece só uma vez.
      const seen = new Set();
      const cells = data.get(s.id).rows.map(r => r.cells[day - 1]).filter(c => c && !seen.has(c.who + '|' + c.what) && seen.add(c.who + '|' + c.what));
      return h('tr', {},
        h('td', { class: 'ov-store' }, h('a', { href: `#/modulo/horario-lojas/loja/${encodeURIComponent(s.id)}/${y}/${m}`, title: 'Abrir no Horário Lojas' }, h('strong', { text: storeLabel(s) }))),
        h('td', {}, cells.length ? h('div', { class: 'ov-chips' }, cells.map(c => h('span', { class: 'ov-chip ' + c.cls, title: c.title },
          h('b', { text: c.who }), c.what ? h('small', { text: c.what }) : '')))
          : h('span', { class: 'muted', text: 'Sem escala neste dia' })));
    }))));
}

// Vista mensal: um cartão por loja com a grelha do mês.
function monthCard(store, d, y, m) {
  const days = daysIn(y, m), todayIso = today();
  const head = h('tr', {}, h('th', { class: 'person', text: isEventStore(store) ? 'Colaborador' : hasSlots(store.id) ? 'Turno' : 'Colaborador' }),
    Array.from({ length: days }, (_, i) => { const w = weekday(y, m, i + 1), iso = cellDate(y, m, i + 1); return h('th', { class: [w === 0 || w === 6 ? 'weekend' : '', iso === todayIso ? 'is-today' : ''].join(' ').trim() || null }, String(i + 1), h('small', { text: DAYS_SHORT[w] })); }));
  const body = h('tbody', {}, d.rows.map(r => h('tr', {},
    h('th', { class: 'person', scope: 'row' }, h('strong', { text: r.label }), h('span', { text: r.sub })),
    r.cells.map(c => h('td', {}, c ? h('span', { class: 'shift-cell readonly ' + c.cls, title: c.title }, h('span', { text: c.text }), c.sub ? h('small', { text: c.sub }) : '') : h('span', { class: 'shift-cell readonly', text: '·' }))))));
  return h('div', { class: 'card ov-card' },
    h('div', { class: 'ov-head' }, locIcon(store),
      h('div', { style: { flex: 1, minWidth: 0 } }, h('strong', { text: storeLabel(store) }),
        h('div', { class: 'muted', style: { fontSize: '13px' }, text: d.empty ? 'Sem escala neste mês' : `${d.assigned} atribuídos${d.closed ? ' · ' + d.closed + (d.closed === 1 ? ' turno encerrado' : ' turnos encerrados') : ''}${d.open ? ' · ' + d.open + ' por atribuir' : ''}` })),
      h('a', { class: 'btn btn-sm btn-tonal', href: `#/modulo/horario-lojas/loja/${encodeURIComponent(store.id)}/${y}/${m}`, text: 'Abrir' })),
    d.rows.length ? h('div', { class: 'grid-scroll', style: { boxShadow: 'none', maxHeight: 'none' } }, h('table', { class: 'sched-table ov-table' }, h('thead', {}, head), body)) : null);
}
