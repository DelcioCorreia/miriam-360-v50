// Regras de negócio da Miriam 360 (portadas da V43.3, sem alteração de comportamento).
import { state, setData, getData, storesView, employeesSorted, approvedLeaveOn, batch, emit, pull, loadRh, reloadLeave } from '../core/store.js';
import { cellDate, daysIn, monthKey, weekday, DAYS_SHORT, normalize, numeric } from '../core/format.js';
import { hasSlots, enabledTurns, slotKey, slotPeriodKey, slotDefaults, turnLabel, isEventStore, standardAddress } from './stores.js';

export const storeById = id => storesView().find(s => s.id === id);
export const storeLabel = st => st ? (storesView().some(o => o.id !== st.id && o.name === st.name) ? st.name + ' — ' + st.city : st.name) : '';
export const labelStore = id => storeLabel(storeById(id)) || 'Loja não encontrada';
// Valor especial do Mapa de turnos: a loja está encerrada nesse turno (não é um colaborador).
export const STORE_CLOSED = '__loja-encerrada__';
export const STORE_CLOSED_LABEL = 'Loja Encerrada';
export const employeeName = id => id === STORE_CLOSED ? STORE_CLOSED_LABEL : state.employees.find(e => e.id === id)?.name || id || '';
export const isEvent = id => isEventStore(storeById(id));

// ─── Horários por pessoa (plano / folha de ponto) ─────────────────────────
export const shiftKey = (storeId, employeeId, date, mode) => [storeId, employeeId, date, mode].join('::');
export const rosterKey = (storeId, y, m) => `${storeId}::${monthKey(y, m)}`;
export const getShift = (storeId, employeeId, date, mode) => getData('shifts', shiftKey(storeId, employeeId, date, mode));

export function employeesInMonth(storeId, y, m) {
  const visible = new Set(getData('monthRoster', rosterKey(storeId, y, m)) || []);
  const prefix = storeId + '::', period = monthKey(y, m) + '-';
  for (const key of Object.keys(state.data.shifts)) {
    if (!key.startsWith(prefix)) continue;
    const parts = key.split('::');
    if (parts[2]?.startsWith(period)) visible.add(parts[1]);
  }
  if (hasSlots(storeId)) {
    for (let d = 1; d <= daysIn(y, m); d++) for (const t of enabledTurns(storeId)) {
      const ref = getSlot(storeId, y, m, d, t);
      if (state.employees.some(e => e.id === ref)) visible.add(ref);
    }
  }
  return employeesSorted().filter(e => visible.has(e.id));
}
export function addEmployeeToMonth(storeId, y, m, employeeId) {
  const key = rosterKey(storeId, y, m);
  const old = getData('monthRoster', key) || [];
  setData('monthRoster', key, Array.from(new Set([...old, employeeId])));
}

// ─── Mapa de turnos ───────────────────────────────────────────────────────
export const getSlot = (storeId, y, m, d, t) => getData('slotAssignments', slotKey(storeId, y, m, d, t)) || '';
export function setSlot(storeId, y, m, d, t, employeeId) {
  setData('slotAssignments', slotKey(storeId, y, m, d, t), employeeId || undefined);
}
export function slotSettings(storeId, y, m) {
  const configured = getData('slotConfigurations', slotPeriodKey(storeId, y, m));
  return slotDefaults(storeId).map((base, i) => ({ start: configured?.[i]?.start || base.start, end: configured?.[i]?.end || base.end }));
}
// ─── Horários especiais fixos (repetem-se todos os anos) ────────────────────
// Nesses dias todas as lojas da localidade abrem neste horário; quem estiver
// escalado (em qualquer turno) trabalha este horário.
const FIXED_DAYS = {
  obidos: { '12-24': ['10:00', '17:00'], '12-25': ['15:00', '19:00'], '12-31': ['10:00', '17:00'], '01-01': ['15:00', '19:00'] },
  nazare: { '12-25': ['15:00', '19:00'], '01-01': ['15:00', '19:00'] }
};
const FIXED_DAYS_BY_STORE = { 'obidos-loja-8': { '12-24': ['09:00', '17:00'], '12-31': ['09:00', '17:00'] } };
const FIXED_DAY_NAMES = { '12-24': 'Véspera de Natal', '12-25': 'Natal', '12-31': 'Véspera de Ano Novo', '01-01': 'Ano Novo' };
export function fixedDayHours(storeId, m, d) {
  const md = String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  const store = storeById(storeId);
  const hours = FIXED_DAYS_BY_STORE[storeId]?.[md] || (store && !isEventStore(store) ? FIXED_DAYS[normalize(store.city)]?.[md] : null);
  return hours ? { start: hours[0], end: hours[1], name: FIXED_DAY_NAMES[md] } : null;
}
// Horas de um turno num dia: horário especial fixo, se houver; senão o do mapa do mês.
export function slotHoursOn(storeId, y, m, d, t, settings = slotSettings(storeId, y, m)) {
  const fixed = fixedDayHours(storeId, m, d);
  return fixed ? { start: fixed.start, end: fixed.end, fixed: fixed.name } : settings[t - 1];
}
export function saveSlotSettings(storeId, y, m, values) {
  setData('slotConfigurations', slotPeriodKey(storeId, y, m), values);
}

// ─── Eventos ──────────────────────────────────────────────────────────────
export const EVENT_MAX = 5;
export const eventDateKey = (storeId, y, m, d) => storeId + '::' + cellDate(y, m, d);
export const eventMonthKey = (storeId, y, m) => storeId + '::' + monthKey(y, m);
export const EVENT_SHIFT_FIELDS = ['shift1Start', 'shift1End', 'shift2Start', 'shift2End'];
export function eventEmployeeIds(record) {
  const raw = Array.isArray(record?.employeeIds) ? record.employeeIds : record?.employeeId ? [record.employeeId] : [];
  return [...new Set(raw.filter(id => typeof id === 'string' && id.trim()).map(id => id.trim()))].slice(0, EVENT_MAX);
}
export function eventMonthData(storeId, y, m) {
  const saved = getData('eventMonths', eventMonthKey(storeId, y, m));
  const result = { location: '', eventName: '', shift1Start: '', shift1End: '', shift2Start: '', shift2End: '' };
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
    for (const f of Object.keys(result)) result[f] = String(saved[f] || '');
    return result;
  }
  for (let d = 1; d <= daysIn(y, m) && (!result.location || !result.eventName); d++) {
    const legacy = getData('eventDays', eventDateKey(storeId, y, m, d));
    if (!legacy) continue;
    if (!result.location) result.location = String(legacy.location || '');
    if (!result.eventName) result.eventName = String(legacy.eventName || '');
  }
  return result;
}
export function saveEventMonth(storeId, y, m, field, value) {
  if (!['location', 'eventName', ...EVENT_SHIFT_FIELDS].includes(field)) return false;
  const isShift = EVENT_SHIFT_FIELDS.includes(field), input = String(value || '').trim();
  if (isShift && input && !/^([01]\d|2[0-3]):[0-5]\d$/.test(input)) return false;
  const record = { ...eventMonthData(storeId, y, m) };
  record[field] = isShift ? input : input.slice(0, field === 'location' ? 180 : 140);
  if (isShift) {
    const p = field.startsWith('shift1') ? 'shift1' : 'shift2';
    if (record[p + 'Start'] && record[p + 'End'] && record[p + 'Start'] === record[p + 'End']) return false;
  }
  setData('eventMonths', eventMonthKey(storeId, y, m), record);
  return true;
}
export const eventShiftLabel = v => v === '1' ? 'Turno 1' : v === '2' ? 'Turno 2' : 'Turno por selecionar';
export function eventShiftHours(storeId, y, m, shift) {
  const r = eventMonthData(storeId, y, m);
  return shift === '1' ? { start: r.shift1Start, end: r.shift1End } : shift === '2' ? { start: r.shift2Start, end: r.shift2End } : { start: '', end: '' };
}
function eventEmployeeShifts(record) {
  const ids = eventEmployeeIds(record);
  const shifts = record?.employeeShifts && typeof record.employeeShifts === 'object' && !Array.isArray(record.employeeShifts) ? record.employeeShifts : {};
  return Object.fromEntries(ids.map(id => [id, shifts[id] === '1' || shifts[id] === '2' ? shifts[id] : '']));
}
export function eventDayData(storeId, y, m, d) {
  const saved = getData('eventDays', eventDateKey(storeId, y, m, d));
  return { ...eventMonthData(storeId, y, m), employeeIds: eventEmployeeIds(saved), employeeShifts: eventEmployeeShifts(saved) };
}
// assignments: [{employeeId, shift}]
export function saveEventAssignments(storeId, y, m, d, assignments) {
  const ids = assignments.map(a => a.employeeId).filter(Boolean);
  if (new Set(ids).size !== ids.length || ids.length > EVENT_MAX) return false;
  const shifts = Object.fromEntries(assignments.filter(a => a.employeeId && (a.shift === '1' || a.shift === '2')).map(a => [a.employeeId, a.shift]));
  const key = eventDateKey(storeId, y, m, d);
  const before = getData('eventDays', key) || {};
  const record = { ...before, employeeIds: ids, employeeShifts: shifts };
  delete record.employeeId;
  if (!record.location && !record.eventName && !ids.length) setData('eventDays', key, undefined);
  else setData('eventDays', key, record);
  return true;
}

// ─── Morada do local de trabalho ──────────────────────────────────────────
export function workplaceData(storeId) {
  const store = storeById(storeId);
  const saved = getData('workplaces', storeId) || {};
  const standard = standardAddress(storeId);
  const street = typeof saved.street === 'string' ? saved.street.trim() : '';
  const postcode = typeof saved.postcode === 'string' ? saved.postcode.trim() : '';
  const copiedFromLoja2 = standard && storeId !== 'obidos-loja-2' && /^Rua Direita\s*N[ºo°.]?\s*2$/i.test(street);
  return {
    name: store?.name || 'Loja', city: store?.city || '',
    street: copiedFromLoja2 ? standard.street : (street || standard?.street || ''),
    postcode: postcode || standard?.postcode || ''
  };
}

// ─── Horário individual (gerado das escalas) ──────────────────────────────
export const PERSON_DAY_TYPES = ['Folga', 'Férias', 'Baixa Médica', 'Falta Justificada', 'Falta Injustificada', 'Outra ausência'];
const validRef = (ref, emp) => ref === emp.id || normalize(ref) === normalize(emp.name);
let scheduleCacheVer = -1;
const scheduleCache = new Map();
export function personScheduleEntries(emp, y, m) {
  const days = daysIn(y, m);
  if (!emp) {
    const empty = new Map();
    for (let d = 1; d <= days; d++) empty.set(d, []);
    return empty;
  }
  if (scheduleCacheVer !== state.dataVersion) {
    scheduleCache.clear();
    scheduleCacheVer = state.dataVersion;
  }
  const cacheKey = `${emp.id}|${emp.name}|${y}|${m}`;
  if (scheduleCache.has(cacheKey)) return scheduleCache.get(cacheKey);
  const result = new Map(), ym = monthKey(y, m);
  for (let d = 1; d <= days; d++) result.set(d, []);
  const stores = storesView();
  for (const store of stores) {
    if (!hasSlots(store.id)) continue;
    const settings = slotSettings(store.id, y, m);
    for (let d = 1; d <= days; d++) for (const t of enabledTurns(store.id)) {
      const assigned = getSlot(store.id, y, m, d, t);
      if (!assigned || !validRef(assigned, emp)) continue;
      const slot = slotHoursOn(store.id, y, m, d, t, settings);
      if (!slot) continue;
      // Horário especial: vários turnos no mesmo dia e loja contam como um só horário.
      if (slot.fixed && result.get(d).some(e => e.storeId === store.id && e.source === 'slots')) continue;
      result.get(d).push({ storeId: store.id, store: storeLabel(store), start: slot.start, end: slot.end, turn: slot.fixed ? 'Horário especial · ' + slot.fixed : turnLabel(store.id, t), source: 'slots' });
    }
  }
  for (const store of stores) {
    if (!isEventStore(store)) continue;
    for (let d = 1; d <= days; d++) {
      const data = eventDayData(store.id, y, m, d);
      const assigned = data.employeeIds.find(id => validRef(id, emp));
      if (!assigned) continue;
      const shift = data.employeeShifts[assigned] || '';
      const hours = eventShiftHours(store.id, y, m, shift);
      const loc = data.location.trim(), name = data.eventName.trim();
      result.get(d).push({ storeId: store.id, store: [name, loc].filter(Boolean).join(' — ') || storeLabel(store), start: hours.start, end: hours.end, turn: eventShiftLabel(shift), shift, source: 'event' });
    }
  }
  for (const [key, entry] of Object.entries(state.data.shifts)) {
    const parts = key.split('::');
    if (parts.length !== 4 || parts[1] !== emp.id || parts[3] !== 'plan') continue;
    const [storeId, , date] = parts;
    if (!date.startsWith(ym + '-')) continue;
    const store = stores.find(s => s.id === storeId);
    if (!store || hasSlots(store.id) || isEventStore(store) || entry?.type !== 'Trabalho') continue;
    const d = Number(date.slice(8, 10));
    if (result.has(d)) result.get(d).push({ storeId, store: storeLabel(store), start: entry.start || '', end: entry.end || '', turn: 'Horário previsto', source: 'plan' });
  }
  for (const list of result.values()) list.sort((a, b) => a.start.localeCompare(b.start) || a.store.localeCompare(b.store, 'pt'));
  scheduleCache.set(cacheKey, result);
  return result;
}
// ─── Mesma pessoa em lojas diferentes no mesmo dia ───────────────────────
// Lojas (além de exceptStoreId) onde a pessoa já trabalha no dia d: [{ storeId, name, details }].
export function otherStoresOnDay(emp, y, m, d, exceptStoreId) {
  const byStore = new Map();
  for (const e of personScheduleEntries(emp, y, m).get(d) || []) {
    if (e.storeId === exceptStoreId) continue;
    if (!byStore.has(e.storeId)) byStore.set(e.storeId, { storeId: e.storeId, name: labelStore(e.storeId), details: [] });
    byStore.get(e.storeId).details.push(e.turn + (e.start && e.end ? ' · ' + e.start + '–' + e.end : ''));
  }
  return [...byStore.values()];
}
// Retira a pessoa da escala prevista de uma loja nesse dia (mapa de turnos, evento ou horário por pessoa).
export function removeFromStoreOnDay(emp, storeId, y, m, d) {
  const store = storeById(storeId);
  if (!store) return;
  if (isEventStore(store)) {
    const rec = eventDayData(storeId, y, m, d);
    const keep = rec.employeeIds.filter(id => !validRef(id, emp)).map(id => ({ employeeId: id, shift: rec.employeeShifts[id] || '' }));
    if (keep.length !== rec.employeeIds.length) saveEventAssignments(storeId, y, m, d, keep);
  } else if (hasSlots(storeId)) {
    for (const t of enabledTurns(storeId)) { const ref = getSlot(storeId, y, m, d, t); if (ref && validRef(ref, emp)) setSlot(storeId, y, m, d, t, ''); }
  } else {
    const key = shiftKey(storeId, emp.id, cellDate(y, m, d), 'plan');
    if (getData('shifts', key)?.type === 'Trabalho') setData('shifts', key, undefined);
  }
}

export const personDayKey = (employeeId, date) => employeeId + '::' + date;
export function personDayStatus(employeeId, date) {
  if (approvedLeaveOn(employeeId, date)) return 'Férias';
  const v = getData('employeeDayStatuses', personDayKey(employeeId, date));
  return PERSON_DAY_TYPES.includes(v) ? v : 'Folga';
}
export function personRows(emp, y, m) {
  const planned = personScheduleEntries(emp, y, m);
  return Array.from({ length: daysIn(y, m) }, (_, i) => {
    const d = i + 1, date = cellDate(y, m, d), w = weekday(y, m, d);
    const vacation = approvedLeaveOn(emp.id, date), original = planned.get(d) || [];
    return { day: d, date, weekday: DAYS_SHORT[w], weekend: w === 0 || w === 6, entries: vacation ? [] : original,
      approvedVacation: vacation, priorConflict: vacation && original.length > 0, status: personDayStatus(emp.id, date) };
  });
}

// Resumo de folgas por colaborador num mês (ou no ano inteiro se month = 0):
// fins de semana de folga (Sáb+Dom), folgas juntas (2+ dias seguidos fora de fim de semana) e folgas separadas (dias isolados).
// Só entram colaboradores que tenham pelo menos um dia de trabalho no mês; férias/baixas/faltas não contam como folga.
export function staffRestSummary(y, month) {
  const months = month ? [month] : Array.from({ length: 12 }, (_, i) => i + 1);
  const out = [];
  for (const emp of state.employees) {
    let weekends = 0, consecutive = 0, separated = 0, workDays = 0;
    for (const m of months) {
      const rows = personRows(emp, y, m);
      const worked = rows.reduce((n, r) => n + (r.entries.length ? 1 : 0), 0);
      if (!worked) continue;
      workDays += worked;
      // Agrupa dias consecutivos de folga (excluindo férias, baixas e faltas).
      const runs = [];
      let cur = [];
      for (const r of rows) {
        const isRest = !r.entries.length && !r.approvedVacation && r.status === 'Folga';
        if (isRest) cur.push({ day: r.day, w: weekday(y, m, r.day) });
        else if (cur.length) { runs.push(cur); cur = []; }
      }
      if (cur.length) runs.push(cur);
      for (const run of runs) {
        if (run.length === 1) { separated++; continue; }
        let wPairs = 0;
        for (let i = 0; i < run.length - 1; i++) {
          if (run[i].w === 6 && run[i + 1].w === 0) { wPairs++; i++; }
        }
        weekends += wPairs;
        if (!wPairs) consecutive++;
        else if (run.length - wPairs * 2 >= 2) consecutive++;
      }
    }
    if (workDays) out.push({ id: emp.id, name: emp.name, weekends, consecutive, separated });
  }
  return out.sort((a, b) => b.weekends - a.weekends || b.consecutive - a.consecutive || b.separated - a.separated || a.name.localeCompare(b.name, 'pt'));
}

// ─── Faturação ────────────────────────────────────────────────────────────
export const revenueKey = (storeId, date) => storeId + '::' + date;
export const recordAmount = r => { const v = numeric(r.value); return r.kind === 'Devolução' ? -Math.abs(v) : v; };
export function revenueForDay(storeId, date) {
  const key = revenueKey(storeId, date);
  if (Object.hasOwn(state.data.dailyRevenue, key)) {
    const stored = state.data.dailyRevenue[key];
    return Math.max(0, numeric(typeof stored === 'object' ? stored?.value : stored));
  }
  return Math.max(0, Math.round(state.records.faturacao.filter(r => r.store === storeId && r.date === date).reduce((s, r) => s + recordAmount(r), 0) * 100) / 100);
}
export const revenueValues = (storeId, y, m) => Array.from({ length: daysIn(y, m) }, (_, i) => revenueForDay(storeId, cellDate(y, m, i + 1)));
// Estado da loja em cada dia do mês, lido dos horários (os mesmos que dão o local de trabalho nos Vencimentos):
// aberta se alguém trabalha nesse dia ou se há faturação; encerrada se está marcada «Loja Encerrada»; senão, sem escala.
export const STORE_STATES = { open: 'Loja aberta', closed: 'Loja encerrada', none: 'Sem escala' };
export function storeDayStates(storeId, y, m) {
  const event = isEvent(storeId), slots = !event && hasSlots(storeId), people = event || slots ? [] : employeesInMonth(storeId, y, m);
  return Array.from({ length: daysIn(y, m) }, (_, i) => {
    const d = i + 1, date = cellDate(y, m, d);
    let open = revenueForDay(storeId, date) > 0, closed = false;
    const seen = (id, works) => { if (id === STORE_CLOSED) closed = true; else if (id && works && !approvedLeaveOn(id, date)) open = true; };
    if (event) for (const id of eventDayData(storeId, y, m, d).employeeIds) seen(id, true);
    else if (slots) for (const t of enabledTurns(storeId)) seen(getSlot(storeId, y, m, d, t), true);
    else for (const e of people) { const type = getShift(storeId, e.id, date, 'plan')?.type; seen(type === 'Loja Encerrada' ? STORE_CLOSED : e.id, type === 'Trabalho'); }
    return open ? 'open' : closed ? 'closed' : 'none';
  });
}
export function totalize(values) {
  const cents = values.reduce((s, v) => s + Math.round(v * 100), 0);
  const open = values.filter(v => v > 0).length;
  return { total: cents / 100, open, closed: values.length - open, average: open ? cents / 100 / open : 0 };
}
export function effectiveRevenueRows() {
  const totals = new Map();
  for (const r of state.records.faturacao) {
    if (!r || typeof r.store !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(String(r.date || ''))) continue;
    const key = revenueKey(r.store, r.date);
    totals.set(key, (totals.get(key) || 0) + recordAmount(r));
  }
  for (const [key, value] of Object.entries(state.data.dailyRevenue)) {
    if (!/^.+::\d{4}-\d{2}-\d{2}$/.test(key)) continue;
    const n = typeof value === 'object' ? Number(value?.value) : Number(value);
    if (Number.isFinite(n) && n >= 0) totals.set(key, Math.round(n * 100) / 100);
  }
  return Array.from(totals, ([key, amount]) => {
    const i = key.lastIndexOf('::');
    return { store: key.slice(0, i), date: key.slice(i + 2), amount };
  });
}
// Totais por loja para um mês (YYYY-MM) ou ano (YYYY).
export function salesByStore(period, annual, storeFilter = '') {
  const totals = new Map();
  for (const r of effectiveRevenueRows()) {
    if (period && (annual ? r.date.slice(0, 4) !== period : r.date.slice(0, 7) !== period)) continue;
    if (storeFilter && r.store !== storeFilter) continue;
    totals.set(r.store, (totals.get(r.store) || 0) + r.amount);
  }
  return storesView().filter(s => !storeFilter || s.id === storeFilter).map(s => ({ id: s.id, name: s.name, city: s.city, total: totals.get(s.id) || 0 }));
}

// ─── Vencimentos ──────────────────────────────────────────────────────────
export const COMMISSION = 0.02;
export const payrollDocId = (employeeId, period) => ('pay-' + employeeId.replace(/[^a-zA-Z0-9_-]/g, '-') + '-' + period).slice(0, 120);
export function payrollFind(employeeId, period) {
  return state.rh.salarios.find(r => r.employeeId === employeeId && r.month === period) || state.rh.salarios.find(r => r.id === payrollDocId(employeeId, period));
}
export const payrollEmpty = (emp, period) => ({ employeeId: emp.id, person: emp.name, month: period, mode: 'daily', fixedBase: 0, dailyBase: {}, billed: {}, deductions: 0 });
export function payrollRows(emp, doc, y, m) {
  return personRows(emp, y, m).map(row => {
    const working = row.entries.length > 0;
    const base = working && Object.hasOwn(doc.dailyBase || {}, row.day) ? Number(doc.dailyBase[row.day]) : null;
    const billed = working && Object.hasOwn(doc.billed || {}, row.day) ? Number(doc.billed[row.day]) : null;
    return { ...row, working, base, billed,
      workplace: working ? [...new Set(row.entries.map(e => e.store))].join(' · ') : '',
      reason: working ? '' : row.approvedVacation ? 'Férias' : PERSON_DAY_TYPES.includes(row.status) ? row.status : 'Folga',
      commission: working ? Math.round((billed || 0) * COMMISSION * 100) / 100 : 0 };
  });
}
export function payrollCalculate(emp, doc, y, m) {
  const rows = payrollRows(emp, doc, y, m), work = rows.filter(r => r.working), days = work.length;
  const base = doc.mode === 'fixed' ? Number(doc.fixedBase || 0) : work.reduce((a, r) => a + (r.base || 0), 0);
  const billed = work.reduce((a, r) => a + (r.billed || 0), 0);
  const commission = Math.round(billed * COMMISSION * 100) / 100;
  const deductions = Number(doc.deductions || 0);
  return { rows, days, base, billed, commission, deductions, net: Math.round((base + commission - deductions) * 100) / 100, average: days ? (base + commission - deductions) / days : 0 };
}
// ─── Faturação dos colaboradores → faturação das lojas ───────────────────
// O valor faturado por cada colaborador num dia (Vencimentos) é somado na loja onde trabalhou
// nesse dia (lida dos horários). Valores automáticos ficam marcados { value, auto: true };
// a Faturação Lojas é só de consulta, por isso a soma substitui qualquer valor antigo.
function staffBilledRows(y, m) {
  const ym = monthKey(y, m), rows = [];
  for (const doc of state.rh.salarios) {
    if (doc?.month !== ym || !doc.billed || typeof doc.billed !== 'object') continue;
    const emp = state.employees.find(e => e.id === doc.employeeId);
    if (!emp || !Object.values(doc.billed).some(v => Number(v) > 0)) continue;
    const plan = personScheduleEntries(emp, y, m);
    for (const [day, raw] of Object.entries(doc.billed)) {
      const n = Number(raw), d = Number(day);
      if (!Number.isFinite(n) || n <= 0 || !plan.has(d)) continue;
      const entry = plan.get(d)[0];
      if (!entry?.storeId) continue;
      // Férias aprovadas: nos Vencimentos esse dia também não conta como trabalhado.
      if (approvedLeaveOn(emp.id, cellDate(y, m, d))) continue;
      rows.push({ emp, storeId: entry.storeId, key: revenueKey(entry.storeId, cellDate(y, m, d)), amount: n });
    }
  }
  return rows;
}
const addCents = (map, key, n) => map.set(key, Math.round(((map.get(key) || 0) + n) * 100) / 100);
export function staffBilledFor(y, m) {
  const totals = new Map();
  for (const r of staffBilledRows(y, m)) addCents(totals, r.key, r.amount);
  return totals;
}
// Faturado acumulado por vendedor num mês ou no ano inteiro (month = 0), opcionalmente filtrado por loja, do maior para o menor.
// É a mesma conta da Faturação Lojas; quem não tem faturado no período não entra.
export function staffRanking(y, month, storeId = '') {
  const totals = new Map();
  for (const m of month ? [month] : Array.from({ length: 12 }, (_, i) => i + 1)) {
    for (const r of staffBilledRows(y, m)) {
      if (storeId && r.storeId !== storeId) continue;
      addCents(totals, r.emp, r.amount);
    }
  }
  return Array.from(totals, ([emp, amount]) => ({ id: emp.id, name: emp.name, amount })).sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, 'pt'));
}
export const isAutoRevenue = v => Boolean(v && typeof v === 'object' && v.auto);
export function syncStaffRevenue(y, m) {
  const totals = staffBilledFor(y, m), prefix = monthKey(y, m) + '-';
  const keys = new Set(totals.keys());
  for (const [key, value] of Object.entries(state.data.dailyRevenue)) if (isAutoRevenue(value) && key.slice(key.lastIndexOf('::') + 2).startsWith(prefix)) keys.add(key);
  const changes = [];
  for (const key of keys) {
    const want = totals.get(key), current = state.data.dailyRevenue[key];
    if (want === undefined) { if (isAutoRevenue(current)) changes.push([key, undefined]); continue; }
    if (!isAutoRevenue(current) || numeric(current.value) !== want) changes.push([key, { value: want, auto: true }]);
  }
  return changes;
}
// Vai buscar os Vencimentos à nuvem e atualiza a soma automática de todos os meses com faturado.
// Só corre com acesso aos Vencimentos e dados confirmados pelo servidor; os outros perfis recebem os valores pela sincronização.
let staffRevenueFetch = null, staffRevenueAt = 0;
export function refreshStaffRevenue() {
  if (state.me?.modules?.['vencimentos-colaboradores'] !== true || state.me.offline || !navigator.onLine) return Promise.resolve(0);
  if (Date.now() - staffRevenueAt < 15000) return Promise.resolve().then(applyStaffRevenue);
  return staffRevenueFetch ||= (async () => {
    try {
      if (!await pull({ silent: true }) || !await reloadLeave(true)) return 0;
      await loadRh();
      staffRevenueAt = Date.now();
      return applyStaffRevenue();
    } catch { return 0; } finally { staffRevenueFetch = null; }
  })();
}
function applyStaffRevenue() {
  if (!state.rhLoadedAt || !state.employees.length || state.sync.status === 'conflict') return 0;
  const months = new Set(state.rh.salarios.map(r => r?.month));
  for (const [key, value] of Object.entries(state.data.dailyRevenue)) if (isAutoRevenue(value)) months.add(key.slice(key.lastIndexOf('::') + 2).slice(0, 7));
  const changes = [...months].filter(p => /^\d{4}-\d{2}$/.test(p)).flatMap(p => syncStaffRevenue(...p.split('-').map(Number)));
  if (!changes.length) return 0;
  batch(() => { for (const [key, value] of changes) setData('dailyRevenue', key, value); });
  // Redesenha a página aberta (nunca enquanto se escreve).
  emit('data', { origin: 'remote', keys: changes.map(([key]) => 'data|dailyRevenue|' + key) });
  return changes.length;
}
export const salaryAmount = r => numeric(r.base) + numeric(r.extras) - numeric(r.deductions);
