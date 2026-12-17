// Horário Lojas: lista de lojas → período → mapa de turnos / horários por pessoa / folha de ponto / eventos.
import { h, sheet, field, toast, confirmSheet, options } from '../core/dom.js';
import { icon } from '../ui/icons.js';
import { state, setData, employeesSorted, approvedLeaveOn, ensureWorkAllowed, reloadLeave, batch } from '../core/store.js';
import { setHeader, pageEl, moduleInfo, button } from '../ui/shell.js';
import { storeDirectory, searchBox, periodPicker, monthNavigation, previewPdf, summaryChips, locIcon } from '../ui/widgets.js';
import { MONTHS, WEEKDAYS, DAYS_SHORT, cellDate, daysIn, weekday, today, formatClock, fmtHours, parseHours, monthWeeks, normalize, ptDate } from '../core/format.js';
import { hasSlots, enabledTurns, turnLabel, turnNumber, legalCompany, legalWorktime, HEADQUARTERS } from '../domain/stores.js';
import { storeById, labelStore, employeeName, isEvent, getSlot, setSlot, slotSettings, saveSlotSettings, employeesInMonth, addEmployeeToMonth, getShift, shiftKey,
  workplaceData, eventMonthData, saveEventMonth, eventDayData, saveEventAssignments, EVENT_MAX, eventShiftHours, STORE_CLOSED, STORE_CLOSED_LABEL, otherStoresOnDay, removeFromStoreOnDay, fixedDayHours } from '../domain/logic.js';
import { slotsDocument, eventDocument } from '../domain/documents.js';
import { backLink, parsePeriod, periodLabel, segmented, cardHead, downloadCSV } from './common.js';
import { openEmployeeSheet } from './people.js';

const MOD = 'horario-lojas';
const base = `#/modulo/${MOD}`;
let query = '';
let mode = null, modeStore = '';
let viewMode = 'week', weekIndex = 0, lastPeriod = '';

export function render({ storeId, year, month } = {}) {
  const info = moduleInfo(MOD);
  const store = storeId ? storeById(storeId) : null;
  if (!store) return renderDirectory(info);
  const period = parsePeriod(year, month);
  if (!period) return renderPeriod(info, store);
  return renderMonth(info, store, period.year, period.month);
}

function renderDirectory(info) {
  setHeader({ title: info.name, eyebrow: 'Horários Lojas & Colaboradores', lead: 'Escolhe a loja ou o evento para preparar a escala do mês.' });
  const wrap = h('div');
  const draw = () => wrap.replaceChildren(storeDirectory({
    hrefFor: s => `${base}/loja/${encodeURIComponent(s.id)}`,
    subtitleFor: s => isEvent(s.id) ? 'Evento · até 5 colaboradores por dia' : hasSlots(s.id) ? enabledTurns(s.id).length + (enabledTurns(s.id).length === 1 ? ' turno fixo' : ' turnos fixos') + ' · ' + s.city : 'Horários por pessoa · ' + s.city,
    mode: 'hours', query
  }));
  draw();
  pageEl().replaceChildren(h('div', { class: 'toolbar' }, h('div', { class: 'grow' }, searchBox('Pesquisar loja ou evento', query, v => { query = v; draw(); }))), wrap);
}

function renderPeriod(info, store) {
  setHeader({ title: store.name, eyebrow: info.name + ' · ' + store.city, lead: 'Escolhe o mês a preparar.' });
  pageEl().replaceChildren(backLink(base, 'Todas as lojas'), periodPicker({ hrefFor: (y, m) => `${base}/loja/${encodeURIComponent(store.id)}/${y}/${m}` }));
}

// ─── Mês ──────────────────────────────────────────────────────────────────
function renderMonth(info, store, y, m) {
  const event = isEvent(store.id), slots = hasSlots(store.id);
  if (modeStore !== store.id) { modeStore = store.id; mode = slots ? 'slots' : 'plan'; }
  if (!slots && mode === 'slots') mode = 'plan';
  const hrefFor = (yy, mm) => `${base}/loja/${encodeURIComponent(store.id)}/${yy}/${mm}`;
  const pdf = () => event ? previewPdf('Mapa de eventos', eventDocument(store.id, y, m), `Eventos ${store.name} ${MONTHS[m - 1]} ${y}`)
    : previewPdf('Mapa mensal de turnos', slotsDocument(store.id, y, m), `Horário ${store.name} ${MONTHS[m - 1]} ${y}`);
  const actions = [monthNavigation(y, m, hrefFor)];
  if (event || (slots && mode === 'slots')) actions.push(button('PDF', { kind: 'primary', icon: 'print', onClick: pdf }));
  else actions.push(button('Exportar CSV', { icon: 'download', onClick: () => exportPeople(store, y, m) }));
  setHeader({ title: store.name, eyebrow: `${info.name} · ${periodLabel(y, m)}`, lead: event ? 'Mapa mensal do evento: até 5 colaboradores por dia, com Turno 1 ou Turno 2.' : '', actions });

  const page = pageEl();
  const content = h('div', { style: { display: 'grid', gap: '18px' } });
  const top = h('div', { class: 'toolbar', style: { justifyContent: 'space-between', alignItems: 'center' } },
    backLink(`${base}/loja/${encodeURIComponent(store.id)}`, 'Mudar de mês'));
  if (!event) {
    const items = slots ? [['slots', 'Mapa de turnos'], ['plan', 'Horários por pessoa'], ['time', 'Folha de ponto']] : [['plan', 'Horários por pessoa'], ['time', 'Folha de ponto']];
    top.append(segmented(items, mode, v => { mode = v; render({ storeId: store.id, year: y, month: m }); }, 'Tipo de registo'));
  }
  page.replaceChildren(top, content);
  if (event) return renderEvent(content, store, y, m);
  if (slots) content.append(legalCard(store, y, m));
  if (slots && mode === 'slots') return renderSlots(content, store, y, m);
  return renderPeople(content, store, y, m);
}

// ─── Dados legais e morada ────────────────────────────────────────────────
function legalCard(store, y, m) {
  const wp = workplaceData(store.id), co = legalCompany(store.id);
  const card = h('details', { class: 'card' },
    h('summary', { style: { cursor: 'pointer', listStyle: 'none', display: 'flex', alignItems: 'center', gap: '12px' } },
      locIcon(store), h('div', { style: { flex: 1 } }, h('strong', { text: co.name }), h('div', { class: 'muted', style: { fontSize: '13px' }, text: 'NIPC ' + co.nipc + ' · Dados legais do mapa de turnos' })),
      h('span', { class: 'muted', html: icon('chevron', 18, 2) })),
    h('div', { class: 'legal', style: { marginTop: '16px' } },
      h('div', {}, h('h4', { text: 'Sede' }), h('p', { html: HEADQUARTERS.map(t => t.replace(/</g, '&lt;')).join('<br>') })),
      h('div', {}, h('h4', { text: 'Local de trabalho' }), h('p', {}, wp.name, h('br'), wp.street || h('em', { text: 'Morada por preencher' }), wp.postcode ? h('br') : null, wp.postcode),
        button('Editar morada', { small: true, icon: 'edit', onClick: () => openWorkplace(store, y, m), attrs: { style: 'margin-top:8px' } })),
      h('div', {}, h('h4', { text: 'Horário de trabalho' }), h('p', { text: legalWorktime(store.id) })),
      h('div', { style: { gridColumn: '1/-1' } }, h('h4', { text: 'Identificação e atividade' }), h('p', { text: `${co.name} · NIPC ${co.nipc} · CAE ${co.cae} — ${co.activity}` }))));
  return card;
}
function openWorkplace(store, y, m) {
  const wp = workplaceData(store.id);
  const street = h('input', { class: 'input', maxlength: '180', value: wp.street });
  const postcode = h('input', { class: 'input', maxlength: '80', value: wp.postcode });
  sheet({ title: 'Morada do local de trabalho', subtitle: store.name, form: true,
    content: [field('Rua e número', street), field('Código postal e localidade', postcode)],
    actions: [{ label: 'Cancelar', close: true }, { label: 'Guardar', kind: 'primary', submit: true, onClick: (e, s) => {
      e.preventDefault();
      setData('workplaces', store.id, { street: street.value.trim(), postcode: postcode.value.trim() });
      s.close(); toast('Morada do local de trabalho guardada.');
      render({ storeId: store.id, year: y, month: m });
    } }] });
}

// ─── Alerta: a mesma pessoa noutra loja no mesmo dia ─────────────────────
// Devolve true para continuar a atribuição nesta loja; false para cancelar.
async function resolveDoubleBooking(store, employeeId, y, m, d) {
  const emp = state.employees.find(e => e.id === employeeId);
  if (!emp) return true;
  const others = otherStoresOnDay(emp, y, m, d, store.id);
  if (!others.length) return true;
  const many = others.length > 1;
  const where = others.length > 2 ? others.slice(0, -1).map(o => o.name).join(', ') + ' e ' + others.at(-1).name : others.map(o => o.name).join(' e ');
  const here = labelStore(store.id);
  const choice = await new Promise(resolve => {
    let result = 'cancel', api = null;
    const option = (n, label, value, kind) => h('button', { type: 'button', class: 'btn conflict-option' + (kind ? ' ' + kind : ''), onclick: () => { result = value; api.close(); } },
      h('span', { class: 'conflict-num', text: String(n) }), h('span', { text: label }));
    api = sheet({ title: 'Alerta', subtitle: `${ptDate(cellDate(y, m, d))} · ${here}`,
      content: [
        h('div', { class: 'notice warn' }, h('span', { html: icon('alert', 20, 2), style: { display: 'contents' } }),
          h('span', {}, 'Este colaborador ', h('strong', { text: emp.name }), ` já está a trabalhar neste dia ${many ? 'nas lojas' : 'na loja'} `, h('strong', { text: where }),
            others.some(o => o.details.length) ? ' (' + others.map(o => (many ? o.name + ': ' : '') + o.details.join(', ')).join('; ') + ')' : '', '. Queres mesmo avançar?')),
        h('div', { class: 'conflict-options' },
          option(1, `Eliminar o colaborador ${emp.name} ${many ? 'das lojas' : 'da loja'} ${where} e deixar aqui nesta loja (${here})`, 'move', 'btn-danger'),
          option(2, `Deixar o colaborador ${emp.name} ${many ? 'em todas as lojas' : 'nas duas lojas'}`, 'both'),
          option(3, `Cancelar e deixar o colaborador ${emp.name} ${many ? 'nas lojas' : 'na loja'} ${where}`, 'cancel', 'btn-primary'))],
      onClose: () => resolve(result) });
  });
  if (choice === 'cancel') return false;
  if (choice === 'move') {
    batch(() => { for (const o of others) removeFromStoreOnDay(emp, o.storeId, y, m, d); });
    toast(`${emp.name} foi retirado(a) ${many ? 'das lojas' : 'da loja'} ${where} neste dia.`);
  }
  return true;
}

// ─── Mapa de turnos fixos ─────────────────────────────────────────────────
function renderSlots(content, store, y, m) {
  const days = daysIn(y, m), turns = enabledTurns(store.id), config = slotSettings(store.id, y, m);
  const period = store.id + y + m;
  const weeks = monthWeeks(y, m);
  if (period !== lastPeriod) {
    lastPeriod = period;
    const now = new Date(), preferred = now.getFullYear() === y && now.getMonth() + 1 === m ? now.getDate() : 1;
    weekIndex = Math.max(0, weeks.findIndex(([a, b]) => preferred >= a && preferred <= b));
  }
  weekIndex = Math.max(0, Math.min(weeks.length - 1, weekIndex));
  const range = viewMode === 'week' ? weeks[weekIndex] : [1, days];
  const again = () => render({ storeId: store.id, year: y, month: m });

  const kpiBox = h('div');
  const updateStats = () => {
    let count = 0;
    for (let d = 1; d <= days; d++) for (const t of turns) { const a = getSlot(store.id, y, m, d, t); if (a && !approvedLeaveOn(a, cellDate(y, m, d))) count++; }
    const total = days * turns.length;
    kpiBox.replaceChildren(summaryChips([['Por atribuir', total - count], ['Preenchidos', count + ' / ' + total], ['Progresso', Math.round(count / total * 100) + '%', true]]));
  };
  updateStats();

  const saved = h('span', { class: 'saved-flag', text: 'Gravação automática ativa' });
  const emps = employeesSorted();
  const head = h('tr', {}, h('th', { colspan: '2', text: 'Dia' }), turns.map(t => {
    const s = config[t - 1], hour = Number(s.start.split(':')[0]);
    return h('th', {}, h('div', { class: 'turn-head' },
      h('span', { class: 'kind' + (hour >= 12 ? ' night' : ''), text: hour < 12 ? 'MANHÃ' : hour < 19 ? 'TARDE / NOITE' : 'NOITE' }),
      h('span', { text: turnLabel(store.id, t) }), h('small', { text: formatClock(s.start) + ' – ' + formatClock(s.end) })));
  }));
  const body = h('tbody');
  const todayIso = today();
  for (let d = range[0]; d <= range[1]; d++) {
    const w = weekday(y, m, d), date = cellDate(y, m, d), fixed = fixedDayHours(store.id, m, d);
    const tr = h('tr', { class: [w === 0 || w === 6 ? 'weekend' : '', date === todayIso ? 'today' : '', fixed ? 'fixed-day' : ''].join(' ').trim() || null },
      h('td', { class: 'day', text: String(d).padStart(2, '0') }),
      h('td', { class: 'wday' }, WEEKDAYS[w], fixed ? h('span', { class: 'fixed-badge', title: `${fixed.name}: horário especial para todos os turnos`, text: `${fixed.name} · ${formatClock(fixed.start)} – ${formatClock(fixed.end)}` }) : null));
    for (const t of turns) {
      const existing = getSlot(store.id, y, m, d, t);
      const select = h('select', { class: 'select slot-select', 'aria-label': `${d} de ${MONTHS[m - 1]}, turno ${turnNumber(store.id, t)} (${config[t - 1].start} às ${config[t - 1].end})` });
      select.append(new Option('＋ Selecionar', ''));
      const closedOpt = new Option('⛔ ' + STORE_CLOSED_LABEL, STORE_CLOSED);
      closedOpt.className = 'closed-option';
      select.append(closedOpt);
      for (const emp of emps) {
        const o = new Option(emp.name, emp.id);
        if (approvedLeaveOn(emp.id, date)) { o.text = emp.name + ' · Férias aprovadas' + (emp.id === existing ? ' (rever)' : ''); if (emp.id !== existing) o.disabled = true; }
        select.append(o);
      }
      if (existing && existing !== STORE_CLOSED && !emps.some(e => e.id === existing)) select.append(new Option(employeeName(existing) + ' (registo antigo)', existing));
      select.value = existing;
      const paint = v => { select.classList.toggle('closed', v === STORE_CLOSED); select.classList.toggle('assigned', Boolean(v) && v !== STORE_CLOSED); };
      paint(existing);
      select.addEventListener('change', async () => {
        const before = getSlot(store.id, y, m, d, t), value = select.value;
        if (value === before) return;
        if (value && value !== STORE_CLOSED && !await ensureWorkAllowed(value, date)) { select.value = before; return; }
        if (value && value !== STORE_CLOSED && !await resolveDoubleBooking(store, value, y, m, d)) { select.value = before; return; }
        setSlot(store.id, y, m, d, t, value);
        paint(value);
        updateStats();
        saved.textContent = '✓ Guardado';
      });
      tr.append(h('td', {}, select));
    }
    body.append(tr);
  }

  const controls = h('div', { class: 'toolbar', style: { justifyContent: 'space-between', alignItems: 'center' } },
    segmented([['week', 'Esta semana'], ['month', 'Mês completo']], viewMode, v => { viewMode = v; again(); }, 'Vista'),
    viewMode === 'week' ? h('div', { class: 'month-nav' },
      h('button', { class: 'btn btn-icon', type: 'button', 'aria-label': 'Semana anterior', disabled: weekIndex === 0, html: icon('left', 22, 2), onclick: () => { weekIndex--; again(); } }),
      h('strong', { text: `Dias ${range[0]}–${range[1]} · Semana ${weekIndex + 1}/${weeks.length}` }),
      h('button', { class: 'btn btn-icon', type: 'button', 'aria-label': 'Semana seguinte', disabled: weekIndex === weeks.length - 1, html: icon('right', 22, 2), onclick: () => { weekIndex++; again(); } })) : null);

  const foot = h('div', { class: 'toolbar', style: { justifyContent: 'space-between', alignItems: 'center' } }, saved,
    h('div', { class: 'toolbar' },
      viewMode === 'week' ? button('Copiar da semana anterior', { icon: 'copy', small: true, disabled: weekIndex === 0 || range[1] <= 7, onClick: () => copyPreviousWeek(store, y, m, range, turns, again) }) : null,
      button('Horas dos turnos', { icon: 'clock', small: true, onClick: () => openSlotConfig(store, y, m, again) }),
      button('Pessoa', { icon: 'plus', small: true, onClick: () => openEmployeeSheet(null, again) })));

  content.append(kpiBox,
    h('div', { class: 'card' },
      cardHead('Mapa de turnos', `${MONTHS[m - 1]} ${y} · ${days} dias · ${turns.length} ${turns.length === 1 ? 'turno' : 'turnos'} por dia. Escolhe o colaborador em cada turno; para libertar, escolhe «Selecionar».`),
      controls),
    h('div', { class: 'grid-scroll' }, h('table', { class: 'slot-table' }, h('thead', {}, head), body)),
    foot,
    h('p', { class: 'muted', style: { fontSize: '13px', margin: '0 4px' }, text: 'O PDF apresenta sempre o mês inteiro em A4 horizontal, mesmo na vista semanal.' }));
}

async function copyPreviousWeek(store, y, m, range, turns, again) {
  const replacements = [];
  for (let d = range[0]; d <= range[1]; d++) for (const t of turns) {
    const from = getSlot(store.id, y, m, d - 7, t);
    if (from) replacements.push({ d, t, from });
  }
  if (!replacements.length) return toast('Não existem turnos para copiar da semana anterior.');
  if (!await confirmSheet({ title: 'Copiar semana anterior', message: `Copiar ${replacements.length} atribuições da semana anterior? As células já preenchidas serão substituídas.`, confirm: 'Copiar' })) return;
  if (!await reloadLeave(true)) return toast('Sem confirmação online das férias aprovadas. A cópia não foi realizada.');
  if (replacements.some(r => approvedLeaveOn(r.from, cellDate(y, m, r.d)))) return toast('Existem férias aprovadas na semana de destino. A cópia não foi realizada.');
  batch(() => { for (const r of replacements) setSlot(store.id, y, m, r.d, r.t, r.from); });
  toast('Atribuições da semana anterior copiadas.');
  again();
}

function openSlotConfig(store, y, m, again) {
  const turns = enabledTurns(store.id), settings = slotSettings(store.id, y, m);
  const inputs = turns.map(t => {
    const s = settings[t - 1];
    return { t, start: h('input', { class: 'input', type: 'time', required: true, value: s.start }), end: h('input', { class: 'input', type: 'time', required: true, value: s.end }) };
  });
  sheet({ title: `Configurar ${turns.length} ${turns.length === 1 ? 'turno' : 'turnos'}`, subtitle: labelStore(store.id) + ' · ' + periodLabel(y, m), form: true,
    content: inputs.map(i => h('div', { class: 'event-shift-box' }, h('strong', { text: turnLabel(store.id, i.t) }), h('div', { class: 'times' }, field('Entrada', i.start), field('Saída', i.end)))),
    actions: [{ label: 'Cancelar', close: true }, { label: 'Guardar', kind: 'primary', submit: true, onClick: (e, s) => {
      e.preventDefault();
      const values = settings.map(x => ({ ...x }));
      for (const i of inputs) {
        if (!i.start.value || !i.end.value || i.start.value === i.end.value) return s.feedback(`${turnLabel(store.id, i.t)}: indica entrada e saída diferentes.`);
        values[i.t - 1] = { start: i.start.value, end: i.end.value };
      }
      saveSlotSettings(store.id, y, m, values);
      s.close(); toast('Horas dos turnos guardadas para ' + periodLabel(y, m) + '.');
      again();
    } }] });
}

// ─── Horários por pessoa / folha de ponto ─────────────────────────────────
const SHIFT_TYPES = ['Trabalho', 'Folga', 'Loja Encerrada', 'Férias', 'Baixa', 'Ausência', 'Falta', 'Troca'];

// Turnos atribuídos no «Mapa de turnos» a esta pessoa neste dia (só para a escala prevista).
function slotWork(store, emp, y, m, d) {
  if (mode !== 'plan' || !hasSlots(store.id)) return null;
  const settings = slotSettings(store.id, y, m);
  const turns = enabledTurns(store.id).filter(t => { const ref = getSlot(store.id, y, m, d, t); return ref && (ref === emp.id || normalize(ref) === normalize(emp.name)); })
    .map(t => ({ label: turnLabel(store.id, t), start: settings[t - 1]?.start || '', end: settings[t - 1]?.end || '' })).filter(t => t.start && t.end);
  if (!turns.length) return null;
  const fixed = fixedDayHours(store.id, m, d);
  if (fixed) return { type: 'Trabalho', start: fixed.start, end: fixed.end, break: 0, hours: parseHours({ type: 'Trabalho', start: fixed.start, end: fixed.end, break: 0 }), label: 'Horário especial · ' + fixed.name };
  const hours = turns.reduce((a, t) => a + parseHours({ type: 'Trabalho', start: t.start, end: t.end, break: 0 }), 0);
  return { type: 'Trabalho', start: turns[0].start, end: turns[turns.length - 1].end, break: 0, hours, label: turns.map(t => t.label).join(' + ') };
}
// Registo do dia: o registo manual tem prioridade; sem ele, usa o mapa de turnos.
function dayEntry(store, emp, y, m, d) {
  const manual = getShift(store.id, emp.id, cellDate(y, m, d), mode);
  if (manual) return { entry: manual, hours: parseHours(manual), fromSlots: null };
  const slot = slotWork(store, emp, y, m, d);
  return slot ? { entry: slot, hours: slot.hours, fromSlots: slot } : { entry: null, hours: 0, fromSlots: null };
}

function renderPeople(content, store, y, m) {
  const days = daysIn(y, m), employees = employeesInMonth(store.id, y, m);
  const again = () => render({ storeId: store.id, year: y, month: m });
  const pick = options(h('select', { class: 'select', 'aria-label': 'Escolher colaborador para adicionar ao horário' }),
    [['', 'Selecionar colaborador…'], ...employeesSorted().filter(e => !employees.some(x => x.id === e.id)).map(e => [e.id, e.name])], '');
  const picker = h('div', { class: 'card' },
    cardHead('Colaboradores deste horário', 'Escolhe pessoas da lista geral para este mês e loja.'),
    h('div', { class: 'toolbar' }, h('div', { class: 'grow' }, pick),
      button('Adicionar ao horário', { kind: 'primary', icon: 'plus', disabled: pick.options.length <= 1, onClick: () => { if (!pick.value) return toast('Seleciona primeiro um colaborador.'); addEmployeeToMonth(store.id, y, m, pick.value); again(); } }),
      button('Novo colaborador', { icon: 'users', onClick: () => openEmployeeSheet(null, id => { addEmployeeToMonth(store.id, y, m, id); again(); }) })));
  const records = employees.flatMap(e => Array.from({ length: days }, (_, i) => approvedLeaveOn(e.id, cellDate(y, m, i + 1)) ? null : dayEntry(store, e, y, m, i + 1)).filter(r => r?.entry));
  content.append(picker, summaryChips([['Colaboradores', employees.length], ['Dias preenchidos', records.length], [mode === 'plan' ? 'Dias previstos' : 'Dias registados', records.filter(r => r.entry.type === 'Trabalho').length, true], [mode === 'plan' ? 'Horas previstas' : 'Horas registadas', fmtHours(records.reduce((a, r) => a + r.hours, 0)), true]]));
  content.append(h('p', { class: 'muted', style: { margin: '0 4px', fontSize: '13.5px' }, text: mode === 'plan' ? (hasSlots(store.id) ? 'Escala prevista · os dias vêm do Mapa de turnos; toca numa célula para ajustar só esse dia.' : 'Escala prevista · toca numa célula para editar o turno.') :'Folha de ponto · regista as horas efetivamente realizadas. Os horários previstos e as horas efetivas são independentes.' }));
  if (!employees.length) {
    content.append(h('div', { class: 'card' }, h('div', { class: 'empty' }, h('span', { class: 'icon-tile lg tone-blue', html: icon('users') }),
      h('strong', { text: 'Seleciona quem vai trabalhar neste mês' }), h('span', { text: 'Os colaboradores podem integrar horários de qualquer loja; escolhe acima um nome da lista global.' }))));
    return;
  }
  const head = h('tr', {}, h('th', { class: 'person', text: 'Colaborador' }),
    Array.from({ length: days }, (_, i) => { const w = weekday(y, m, i + 1); return h('th', { class: w === 0 || w === 6 ? 'weekend' : null }, String(i + 1), h('small', { text: DAYS_SHORT[w] })); }),
    h('th', { text: 'Dias' }), h('th', { text: 'Horas' }));
  const body = h('tbody');
  for (const emp of employees) {
    let total = 0, workDays = 0;
    const tr = h('tr', {}, h('th', { class: 'person', scope: 'row' }, h('strong', { text: emp.name }), h('span', { text: emp.role || 'Colaborador' })));
    for (let d = 1; d <= days; d++) {
      const date = cellDate(y, m, d), { entry, hours, fromSlots } = dayEntry(store, emp, y, m, d);
      const btn = h('button', { type: 'button', class: 'shift-cell' });
      let headline = '+', details = '';
      if (approvedLeaveOn(emp.id, date)) {
        btn.classList.add('vacation');
        headline = 'Férias'; details = entry?.type === 'Trabalho' ? 'Conflito anterior' : 'Aprovadas';
        if (!entry) btn.disabled = true;
      } else if (entry) {
        btn.classList.add(entry.type === 'Trabalho' ? 'working' : normalize(entry.type).replace(/[^a-z]/g, ''));
        if (entry.type === 'Trabalho') { headline = (entry.start || '—') + '–' + (entry.end || '—'); details = fromSlots ? fromSlots.label : fmtHours(hours); total += hours; workDays++; }
        else headline = entry.type;
      }
      btn.append(h('span', { text: headline }));
      if (details) btn.append(h('small', { text: details }));
      const what = fromSlots ? `Mapa de turnos · ${fromSlots.label} · ${fmtHours(hours)}` : entry ? entry.type : 'Sem registo';
      btn.title = `${emp.name} · ${ptDate(date)} · ${what}${entry?.note ? ' · ' + entry.note : ''}`;
      btn.setAttribute('aria-label', btn.title + ' — editar');
      btn.addEventListener('click', () => openShift(store, emp, date, again, fromSlots));
      tr.append(h('td', {}, btn));
    }
    tr.append(h('td', { class: 'total', text: String(workDays) }), h('td', { class: 'total', text: fmtHours(total) }));
    body.append(tr);
  }
  content.append(h('div', { class: 'grid-scroll' }, h('table', { class: 'sched-table' }, h('thead', {}, head), body)));
}

function openShift(store, emp, date, again, fromSlots = null) {
  const key = shiftKey(store.id, emp.id, date, mode), entry = state.data.shifts[key];
  const type = options(h('select', { class: 'select' }), SHIFT_TYPES.map(t => [t, t]), entry?.type || 'Trabalho');
  // Dias com horário especial fixo (Natal, Ano Novo…): propõe esse horário.
  const fixed = fixedDayHours(store.id, Number(date.slice(5, 7)), Number(date.slice(8, 10)));
  const preset = fromSlots || (fixed ? { start: fixed.start, end: fixed.end } : null);
  const start = h('input', { class: 'input', type: 'time', value: entry?.start || preset?.start || '09:00' });
  const end = h('input', { class: 'input', type: 'time', value: entry?.end || preset?.end || '18:00' });
  const brk = h('input', { class: 'input', type: 'number', min: '0', max: '480', step: '5', value: String(entry?.break ?? (preset ? 0 : 60)) });
  const note = h('textarea', { class: 'input textarea', maxlength: '300', rows: '2' }, entry?.note || '');
  const times = h('div', { class: 'form-grid' }, field('Entrada', start), field('Saída', end), field('Pausa (minutos)', brk, 'wide'));
  const toggle = () => { times.hidden = type.value !== 'Trabalho'; };
  type.addEventListener('change', toggle);
  toggle();
  sheet({ title: mode === 'plan' ? 'Editar turno previsto' : 'Editar folha de ponto', subtitle: `${emp.name} · ${ptDate(date)} · ${labelStore(store.id)}`, form: true,
    content: [field('Registo do dia', type), times, field('Observações', note)],
    actions: [
      { label: 'Remover', kind: 'danger', icon: 'trash', hidden: !entry, onClick: (e, s) => { setData('shifts', key, undefined); s.close(); toast('Registo removido.'); again(); } },
      'spacer',
      { label: 'Cancelar', close: true },
      { label: 'Guardar', kind: 'primary', submit: true, onClick: async (e, s) => {
        e.preventDefault();
        const value = { type: type.value, start: start.value, end: end.value, break: Number(brk.value || 0), note: note.value.trim() };
        if (value.type === 'Trabalho' && (!value.start || !value.end || value.start === value.end)) return s.feedback('Indica uma hora de início e fim diferentes.');
        if (!(value.break >= 0 && value.break <= 480)) return s.feedback('Pausa inválida (0 a 480 minutos).');
        if (value.type === 'Trabalho' && !await ensureWorkAllowed(emp.id, date)) return s.feedback('Férias aprovadas neste dia. Não é possível atribuir trabalho.');
        if (mode === 'plan' && value.type === 'Trabalho' && entry?.type !== 'Trabalho') {
          const [yy, mm, dd] = date.split('-').map(Number);
          if (!await resolveDoubleBooking(store, emp.id, yy, mm, dd)) return s.feedback(`Cancelado: ${emp.name} fica na outra loja neste dia.`);
        }
        setData('shifts', key, value);
        s.close(); toast('Registo do dia guardado.');
        again();
      } }] });
}

function exportPeople(store, y, m) {
  const days = daysIn(y, m), rows = [['Colaborador', 'Função', ...Array.from({ length: days }, (_, i) => String(i + 1)), 'Total horas']];
  for (const emp of employeesInMonth(store.id, y, m)) {
    let total = 0;
    const cells = [];
    for (let d = 1; d <= days; d++) {
      if (approvedLeaveOn(emp.id, cellDate(y, m, d))) { cells.push('Férias'); continue; }
      const { entry, hours, fromSlots } = dayEntry(store, emp, y, m, d);
      if (entry?.type === 'Trabalho') { total += hours; cells.push(entry.start + '-' + entry.end + (fromSlots ? ' (' + fromSlots.label + ')' : ' (pausa ' + (entry.break || 0) + 'm)')); }
      else cells.push(entry?.type || '');
    }
    rows.push([emp.name, emp.role, ...cells, fmtHours(total)]);
  }
  downloadCSV(rows, `Miriam360-${mode === 'plan' ? 'Horario' : 'FolhaPonto'}-${store.name}-${y}-${String(m).padStart(2, '0')}.csv`);
}

// ─── Eventos ──────────────────────────────────────────────────────────────
function renderEvent(content, store, y, m) {
  const days = daysIn(y, m), data = eventMonthData(store.id, y, m);
  const again = () => render({ storeId: store.id, year: y, month: m });
  const savedFlag = h('span', { class: 'saved-flag' });
  const fieldInput = (name, label, type = 'text', extra = {}) => {
    const input = h('input', { class: 'input', type, value: data[name], ...extra });
    input.addEventListener('change', () => {
      if (!saveEventMonth(store.id, y, m, name, input.value)) { toast(type === 'time' ? 'Hora inválida: entrada e saída do turno têm de ser diferentes.' : 'Valor inválido.'); input.value = eventMonthData(store.id, y, m)[name]; return; }
      savedFlag.textContent = '✓ Guardado';
      if (type === 'time') again();
    });
    return field(label, input);
  };
  content.append(h('div', { class: 'card' },
    cardHead('Dados do evento', 'Aplicam-se a todo o mês. As horas de cada turno aparecem no horário individual e no PDF.', savedFlag),
    h('div', { class: 'event-settings' },
      fieldInput('eventName', 'Nome do evento', 'text', { maxlength: '140' }),
      fieldInput('location', 'Local do evento', 'text', { maxlength: '180' }),
      h('div', { class: 'event-shift-box' }, h('strong', { text: 'Turno 1' }), h('div', { class: 'times' }, fieldInput('shift1Start', 'Entrada', 'time'), fieldInput('shift1End', 'Saída', 'time'))),
      h('div', { class: 'event-shift-box' }, h('strong', { text: 'Turno 2' }), h('div', { class: 'times' }, fieldInput('shift2Start', 'Entrada', 'time'), fieldInput('shift2End', 'Saída', 'time'))))));

  const emps = employeesSorted();
  const hoursText = n => { const x = eventShiftHours(store.id, y, m, n); return x.start && x.end ? ` (${x.start}–${x.end})` : ''; };
  const body = h('tbody');
  const todayIso = today();
  let filled = 0;
  for (let d = 1; d <= days; d++) {
    const date = cellDate(y, m, d), w = weekday(y, m, d), rec = eventDayData(store.id, y, m, d);
    filled += rec.employeeIds.length ? 1 : 0;
    const team = h('div', { class: 'event-team' });
    const current = rec.employeeIds.map(id => ({ employeeId: id, shift: rec.employeeShifts[id] || '' }));
    const rows = current.length < EVENT_MAX ? [...current, { employeeId: '', shift: '' }] : current;
    rows.forEach((a, idx) => {
      const person = h('select', { class: 'select' + (a.employeeId ? ' assigned' : ''), 'aria-label': `Colaborador ${idx + 1} · dia ${d}` });
      person.append(new Option(idx < current.length ? '— Remover —' : '＋ Adicionar colaborador', ''));
      for (const emp of emps) {
        if (emp.id !== a.employeeId && current.some(c => c.employeeId === emp.id)) continue;
        const o = new Option(emp.name, emp.id);
        if (approvedLeaveOn(emp.id, date)) { o.text = emp.name + ' · Férias aprovadas'; if (emp.id !== a.employeeId) o.disabled = true; }
        person.append(o);
      }
      if (a.employeeId && !emps.some(e => e.id === a.employeeId)) person.append(new Option(employeeName(a.employeeId) + ' (registo antigo)', a.employeeId));
      person.value = a.employeeId;
      const shift = options(h('select', { class: 'select shift', 'aria-label': `Turno do colaborador ${idx + 1} · dia ${d}`, hidden: !a.employeeId }),
        [['', 'Turno…'], ['1', 'Turno 1' + hoursText('1')], ['2', 'Turno 2' + hoursText('2')]], a.shift);
      const commit = async () => {
        const next = current.map(c => ({ ...c }));
        if (idx < next.length) {
          if (person.value) next[idx] = { employeeId: person.value, shift: shift.value };
          else next.splice(idx, 1);
        } else if (person.value) next.push({ employeeId: person.value, shift: '' });
        const added = person.value && person.value !== a.employeeId ? person.value : '';
        if (added && !await ensureWorkAllowed(added, date)) { person.value = a.employeeId; return; }
        if (added && !await resolveDoubleBooking(store, added, y, m, d)) { person.value = a.employeeId; return; }
        if (!saveEventAssignments(store.id, y, m, d, next)) { toast('Não foi possível guardar: máximo de 5 colaboradores, sem repetições.'); return again(); }
        again();
      };
      person.addEventListener('change', commit);
      shift.addEventListener('change', commit);
      team.append(h('div', { class: 'event-row' }, person, shift));
    });
    body.append(h('tr', { class: [w === 0 || w === 6 ? 'weekend' : '', date === todayIso ? 'today' : ''].join(' ').trim() || null },
      h('td', { class: 'day', text: String(d).padStart(2, '0') }), h('td', { class: 'wday', text: WEEKDAYS[w] }), h('td', {}, team)));
  }
  content.append(summaryChips([['Dias com equipa', filled + ' / ' + days, true], ['Evento', data.eventName || '—'], ['Local', data.location || '—']]),
    h('div', { class: 'grid-scroll' }, h('table', { class: 'event-table' }, h('thead', {}, h('tr', {}, h('th', { colspan: '2', text: 'Dia' }), h('th', { text: 'Equipa (até 5 colaboradores)' }))), body)));
}
