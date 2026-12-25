// Documentos A4 (horizontais; a folha de vencimento é vertical). Todo o texto variável é escapado.
import { esc } from '../core/dom.js';
import { MONTHS, DAYS_SHORT, cellDate, daysIn, weekday, money, pad2, formatClock, percent, fmtHours, parseHours, initials } from '../core/format.js';
import { approvedLeaveOn, storesView } from '../core/store.js';
import { legalCompany, legalWorktime, HEADQUARTERS, enabledTurns, turnLabel, orderedCities, storesInCity } from './stores.js';
import { slotSettings, getSlot, employeeName, workplaceData, eventMonthData, eventDayData, eventShiftHours, eventShiftLabel, labelStore, personRows, revenueValues, totalize, EVENT_MAX, STORE_CLOSED, STORE_CLOSED_LABEL, fixedDayHours, slotHoursOn, storeDayStates, STORE_STATES } from './logic.js';

const weekendClass = (y, m, d) => { const w = weekday(y, m, d); return w === 0 || w === 6 ? ' class="weekend"' : ''; };
// Linha de dia: fim de semana sombreado e separação visual no início de cada semana (segunda-feira).
const dayRowClass = (y, m, d) => { const w = weekday(y, m, d); const c = [w === 0 || w === 6 ? 'weekend' : '', w === 1 && d > 1 ? 'week-start' : ''].filter(Boolean).join(' '); return c ? ` class="${c}"` : ''; };
const generatedOn = () => new Date().toLocaleDateString('pt-PT');
const hoursOf = (start, end) => parseHours({ type: 'Trabalho', start, end, break: 0 });

// Cabeçalho comum: título à esquerda, período destacado à direita.
function docBand({ kicker, title, sub, month, year, note }) {
  return `<header class="doc-band">
    <div class="doc-band-main"><div class="kicker">${kicker}</div><h1>${title}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</div>
    <div class="doc-month"><small>${note || 'Período'}</small><strong>${MONTHS[month - 1]}</strong><span>${year}</span></div>
  </header>`;
}

export function slotsDocument(storeId, y, m) {
  const config = slotSettings(storeId, y, m), days = daysIn(y, m);
  const wp = workplaceData(storeId), co = legalCompany(storeId);
  const turns = enabledTurns(storeId).filter(t => Array.from({ length: days }, (_, i) => i + 1).some(d => {
    const a = getSlot(storeId, y, m, d, t);
    return Boolean(String(a || '').trim() && String(employeeName(a) || '').trim());
  }));
  const people = new Map();
  let closedTurns = 0;
  const specials = [];
  const rows = Array.from({ length: days }, (_, i) => {
    const d = i + 1, fixed = fixedDayHours(storeId, m, d), counted = new Set();
    if (fixed) specials.push(`${pad2(d)}/${pad2(m)} ${esc(fixed.name)}: ${formatClock(fixed.start)} – ${formatClock(fixed.end)}`);
    const cells = turns.map(t => {
      const ref = getSlot(storeId, y, m, d, t);
      if (!ref) return '<td><span class="doc-empty">—</span></td>';
      if (ref === STORE_CLOSED) { closedTurns++; return `<td><span class="doc-pill closed">${STORE_CLOSED_LABEL}</span></td>`; }
      if (approvedLeaveOn(ref, cellDate(y, m, d))) return '<td><span class="doc-pill warn">Férias aprovadas — rever</span></td>';
      const name = employeeName(ref), s = slotHoursOn(storeId, y, m, d, t, config);
      const p = people.get(name) || { turns: 0, hours: 0 };
      // No horário especial, a mesma pessoa em dois turnos conta uma só vez.
      if (!fixed || !counted.has(name)) { p.turns++; p.hours += hoursOf(s.start, s.end); counted.add(name); }
      people.set(name, p);
      return `<td><span class="doc-pill">${esc(name)}</span>${fixed ? ` <span class="doc-fixed">${formatClock(fixed.start)} – ${formatClock(fixed.end)}</span>` : ''}</td>`;
    }).join('');
    return `<tr${dayRowClass(y, m, d)}><td class="doc-day">${pad2(d)}</td><td class="doc-wday">${DAYS_SHORT[weekday(y, m, d)]}</td>${cells}</tr>`;
  }).join('');
  const heads = turns.map(t => `<th><span class="th-main">${turnLabel(storeId, t)}</span><span class="th-sub">${formatClock(config[t - 1].start)} – ${formatClock(config[t - 1].end)}</span></th>`).join('');
  const address = [wp.street, wp.postcode].filter(Boolean).map(esc).join(' · ') || '<em>Morada por preencher</em>';
  const team = [...people].sort((a, b) => a[0].localeCompare(b[0], 'pt'))
    .map(([name, p]) => `<span class="doc-chip"><b>${esc(name)}</b>${p.turns} ${p.turns === 1 ? 'turno' : 'turnos'} · ${fmtHours(p.hours)}</span>`).join('');
  return `<article class="sheet-a4 compact">
    ${docBand({ kicker: esc(co.name) + ' · NIPC ' + esc(co.nipc), title: 'Mapa de horário de trabalho', sub: esc(wp.name) + (wp.city ? ' · ' + esc(wp.city) : ''), month: m, year: y })}
    <div class="doc-info">
      <div><small>Sede</small><span>${HEADQUARTERS.map(esc).join(' · ')}</span></div>
      <div><small>Local de trabalho</small><span>${esc(wp.name)} · ${address}</span></div>
      <div><small>Atividade</small><span>CAE ${esc(co.cae)} — ${esc(co.shortActivity)}</span></div>
      <div class="wide"><small>Horário de trabalho</small><span>${esc(legalWorktime(storeId))}</span></div>
    </div>
    <table class="doc-table doc-grid"><thead><tr><th class="doc-day">Dia</th><th class="doc-wday">Sem.</th>${heads || '<th>Sem turnos atribuídos</th>'}</tr></thead><tbody>${rows}</tbody></table>
    ${team || closedTurns ? `<div class="doc-team"><span class="lbl">Resumo do mês</span>${team}${closedTurns ? `<span class="doc-chip closed"><b>${STORE_CLOSED_LABEL}</b>${closedTurns} ${closedTurns === 1 ? 'turno' : 'turnos'}</span>` : ''}</div>` : ''}
    ${specials.length ? `<div class="doc-team"><span class="lbl">Horários especiais</span>${specials.map(s => `<span class="doc-chip special">${s}</span>`).join('')}</div>` : ''}
    <div class="doc-foot"><span>Afixado em ____ / ____ / ________ &nbsp;·&nbsp; A gerência: ______________________________</span><span>Mapa mensal de turnos · ${esc(wp.name)} · Gerado a ${generatedOn()} · Miriam 360</span></div>
  </article>`;
}

export function eventDocument(storeId, y, m) {
  const days = daysIn(y, m), title = labelStore(storeId), data = eventMonthData(storeId, y, m);
  const shiftText = n => { const h = eventShiftHours(storeId, y, m, String(n)); return h.start && h.end ? h.start + ' – ' + h.end : 'Horas por definir'; };
  const rows = Array.from({ length: days }, (_, i) => {
    const d = i + 1, rec = eventDayData(storeId, y, m, d);
    const cells = Array.from({ length: EVENT_MAX }, (_, idx) => {
      const id = rec.employeeIds[idx];
      if (!id) return '<td><span class="doc-empty">—</span></td>';
      if (approvedLeaveOn(id, cellDate(y, m, d))) return '<td><span class="doc-pill warn">Férias aprovadas — rever</span></td>';
      return `<td><span class="doc-pill">${esc(employeeName(id))}</span><span class="doc-shift">${esc(eventShiftLabel(rec.employeeShifts[id] || ''))}</span></td>`;
    }).join('');
    return `<tr${dayRowClass(y, m, d)}><td class="doc-day">${pad2(d)}</td><td class="doc-wday">${DAYS_SHORT[weekday(y, m, d)]}</td>${cells}</tr>`;
  }).join('');
  return `<article class="sheet-a4 compact">
    ${docBand({ kicker: 'Miriam 360 · Eventos', title: 'Mapa mensal do evento', sub: esc(title), month: m, year: y })}
    <div class="doc-info">
      <div><small>Evento</small><span>${esc(data.eventName) || '—'}</span></div>
      <div><small>Local</small><span>${esc(data.location) || '—'}</span></div>
      <div><small>Turno 1</small><span>${esc(shiftText(1))}</span></div>
      <div><small>Turno 2</small><span>${esc(shiftText(2))}</span></div>
    </div>
    <table class="doc-table doc-grid"><thead><tr><th class="doc-day">Dia</th><th class="doc-wday">Sem.</th>${Array.from({ length: EVENT_MAX }, (_, i) => `<th>Colaborador ${i + 1}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>
    <div class="doc-foot"><span>${esc(title)} · ${MONTHS[m - 1]} ${y}</span><span>Gerado a ${generatedOn()} · Miriam 360</span></div>
  </article>`;
}

export function personDocument(emp, y, m) {
  const rows = personRows(emp, y, m);
  const work = rows.filter(r => r.entries.length).length;
  const holidays = rows.filter(r => !r.entries.length && (r.approvedVacation || r.status === 'Férias')).length;
  const off = s => rows.filter(r => !r.entries.length && !r.approvedVacation && r.status === s).length;
  const sick = off('Baixa Médica'), justified = off('Falta Justificada'), unjustified = off('Falta Injustificada');
  const rest = rows.length - work - holidays - sick - justified - unjustified;
  const places = new Map();
  for (const r of rows) for (const e of r.entries) places.set(e.store, (places.get(e.store) || 0) + 1);
  const mainPlace = [...places].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  const body = rows.map(r => {
    const where = r.entries.length ? r.entries.map(e => `<div>${esc(e.store)}</div>`).join('') : '<span class="doc-empty">—</span>';
    const when = r.entries.length ? r.entries.map(e => `<div class="nowrap"><b>${e.start && e.end ? esc(e.start) + ' – ' + esc(e.end) : 'Horas por definir'}</b></div>`).join('') : '<span class="doc-empty">—</span>';
    const turn = r.entries.length ? r.entries.map(e => `<div>${esc(e.turn)}</div>`).join('') : '';
    const status = r.entries.length ? `<span class="doc-pill">Trabalho${r.entries.length > 1 ? ' ×' + r.entries.length : ''}</span>`
      : r.approvedVacation ? '<span class="doc-pill ok">Férias aprovadas</span>'
        : r.status === 'Férias' ? '<span class="doc-pill ok">Férias</span>'
          : r.status === 'Baixa Médica' ? '<span class="doc-pill closed">Baixa Médica</span>'
          : r.status === 'Falta Justificada' ? '<span class="doc-pill warn">Falta Justificada</span>'
          : r.status === 'Falta Injustificada' ? '<span class="doc-pill closed">Falta Injustificada</span>'
          : r.status === 'Outra ausência' ? '<span class="doc-pill warn">Outra ausência</span>' : '<span class="doc-pill rest">Folga</span>';
    const cls = [r.weekend ? 'weekend' : '', r.entries.length ? '' : 'off', weekday(y, m, r.day) === 1 && r.day > 1 ? 'week-start' : ''].filter(Boolean).join(' ');
    return `<tr${cls ? ` class="${cls}"` : ''}><td class="doc-day">${pad2(r.day)}</td><td class="doc-wday">${esc(r.weekday)}</td><td>${where}</td><td>${when}</td><td class="doc-muted">${turn}</td><td>${status}</td></tr>`;
  }).join('');
  const kpis = [['Dias de trabalho', work, 'blue'], ['Folgas', rest, 'grey'], ['Férias', holidays, 'green'], ...[['Baixa Médica', sick, 'red'], ['Faltas justificadas', justified, 'amber'], ['Faltas injustificadas', unjustified, 'red']].filter(k => k[1])]
    .map(([l, n, tone]) => `<div class="doc-kpi ${tone}"><span>${l}</span><strong>${n}</strong></div>`).join('');
  return `<article class="sheet-a4 compact">
    ${docBand({ kicker: 'Miriam 360 · Horário individual', title: 'Horário mensal do colaborador', sub: `De 01/${pad2(m)}/${y} a ${pad2(rows.length)}/${pad2(m)}/${y}`, month: m, year: y })}
    <div class="doc-person-card">
      <div class="doc-avatar">${esc(initials(emp.name))}</div>
      <div class="doc-person-text"><strong>${esc(emp.name)}</strong><span>${esc(emp.role || 'Colaborador')}${mainPlace ? ' · Local principal: ' + esc(mainPlace) : ''}</span></div>
      <div class="doc-kpis">${kpis}</div>
    </div>
    <table class="doc-table doc-grid"><thead><tr><th class="doc-day">Dia</th><th class="doc-wday">Sem.</th><th>Loja / Evento / Local</th><th style="width:34mm">Horário</th><th style="width:30mm">Turno</th><th style="width:36mm">Situação</th></tr></thead><tbody>${body}</tbody></table>
    <div class="doc-sign">
      <div><span class="line"></span><small>O colaborador · Data ____ / ____ / ________</small></div>
      <div><span class="line"></span><small>A gerência · Data ____ / ____ / ________</small></div>
    </div>
    <div class="doc-foot"><span>Gerado a partir das escalas das lojas e eventos. Horas sem descontar pausas.</span><span>Gerado a ${generatedOn()} · Miriam 360</span></div>
  </article>`;
}

// ─── Folha de vencimento (A4 vertical) ───────────────────────────────────
const UNITS = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'catorze', 'quinze', 'dezasseis', 'dezassete', 'dezoito', 'dezanove'];
const TENS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const HUNDREDS = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];
const below100 = n => n < 20 ? UNITS[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ' e ' + UNITS[n % 10] : '');
const below1000 = n => n === 100 ? 'cem' : [HUNDREDS[Math.floor(n / 100)], n % 100 ? below100(n % 100) : ''].filter(Boolean).join(' e ');
function intWords(n) {
  if (n === 0) return 'zero';
  const mi = Math.floor(n / 1e6), th = Math.floor(n / 1000) % 1000, rest = n % 1000, parts = [];
  if (mi) parts.push(mi === 1 ? 'um milhão' : intWords(mi) + ' milhões');
  if (th) parts.push(th === 1 ? 'mil' : below1000(th) + ' mil');
  if (rest) parts.push(((mi || th) && (rest < 100 || rest % 100 === 0) ? 'e ' : '') + below1000(rest));
  return parts.join(' ');
}
// Valor por extenso em euros (pt-PT), p. ex. 1234,56 → «mil duzentos e trinta e quatro euros e cinquenta e seis cêntimos».
export function euroWords(value) {
  const cents = Math.round(Math.abs(Number(value) || 0) * 100), e = Math.floor(cents / 100), c = cents % 100;
  const eurosText = e === 1 ? 'um euro' : intWords(e) + (e >= 1e6 && e % 1e6 === 0 ? ' de euros' : ' euros');
  if (!c) return eurosText;
  const centsText = c === 1 ? 'um cêntimo' : below100(c) + ' cêntimos';
  return e ? eurosText + ' e ' + centsText : centsText;
}

export function payslipDocument(emp, doc, calc, y, m) {
  const work = calc.rows.filter(r => r.working);
  const storeCount = new Map();
  for (const r of work) for (const e of r.entries) storeCount.set(e.storeId, (storeCount.get(e.storeId) || 0) + 1);
  const mainStore = [...storeCount].sort((a, b) => b[1] - a[1])[0]?.[0] || storesView()[0]?.id || '';
  const co = legalCompany(mainStore);
  const fixed = doc.mode === 'fixed';
  const places = [...new Set(work.flatMap(r => r.entries.map(e => e.store)))];
  const lines = work.map(r => `<tr${dayRowClass(y, m, r.day)}><td class="doc-day">${pad2(r.day)}</td><td class="doc-wday">${esc(r.weekday)}</td><td>${esc(r.workplace)}</td>
    <td class="money">${fixed ? '<span class="doc-empty">—</span>' : r.base === null ? '<span class="doc-empty">por preencher</span>' : money(r.base)}</td>
    <td class="money">${r.billed === null ? '<span class="doc-empty">—</span>' : money(r.billed)}</td><td class="money">${money(r.commission)}</td></tr>`).join('');
  const lastDay = daysIn(y, m);
  return `<article class="sheet-a4 portrait payslip">
    <header class="doc-band">
      <div class="doc-band-main"><div class="kicker">${esc(co.name)} · NIPC ${esc(co.nipc)}</div><h1>Folha de vencimento</h1><p class="sub">${HEADQUARTERS.map(esc).join(' · ')}</p></div>
      <div class="doc-month"><small>Referente a</small><strong>${MONTHS[m - 1]}</strong><span>${y}</span></div>
    </header>
    <div class="doc-person-card">
      <div class="doc-avatar">${esc(initials(emp.name))}</div>
      <div class="doc-person-text"><strong>${esc(emp.name)}</strong><span>${esc(emp.role || 'Colaborador')} · Período de 01/${pad2(m)}/${y} a ${pad2(lastDay)}/${pad2(m)}/${y}</span></div>
    </div>
    <div class="doc-info cols-3">
      <div><small>Modelo de remuneração</small><span>${fixed ? 'Base fixa mensal' : 'Valor ao dia'}</span></div>
      <div><small>Dias de trabalho</small><span>${calc.days}</span></div>
      <div><small>Locais de trabalho</small><span>${places.length ? places.map(esc).join(' · ') : '—'}</span></div>
    </div>
    <table class="doc-table doc-grid"><thead><tr><th class="doc-day">Dia</th><th class="doc-wday">Sem.</th><th>Local de trabalho</th><th class="money">Vencimento base</th><th class="money">Faturado</th><th class="money">Comissão 2%</th></tr></thead>
      <tbody>${lines || '<tr><td colspan="6" class="doc-empty" style="text-align:center;padding:4mm">Sem dias de trabalho registados neste mês.</td></tr>'}</tbody></table>
    <div class="pay-summary">
      <div class="pay-lines">
        <div><span>Ordenado base${fixed ? ' (fixo mensal)' : ` (${calc.days} ${calc.days === 1 ? 'dia' : 'dias'})`}</span><b>${money(calc.base)}</b></div>
        <div><span>Comissões (2% de ${money(calc.billed)} faturados)</span><b>${money(calc.commission)}</b></div>
        <div class="minus"><span>Descontos</span><b>− ${money(calc.deductions)}</b></div>
      </div>
      <div class="pay-total"><small>Total a receber</small><strong>${money(calc.net)}</strong></div>
    </div>
    <div class="pay-declaration">
      <p>Declaro que recebi a quantia de <b>${money(calc.net)}</b> (${esc(euroWords(calc.net))}), referente ao vencimento do mês de <b>${MONTHS[m - 1]} de ${y}</b>, nada mais tendo a receber relativamente a este período.</p>
      <p class="pay-place">Local e data: ______________________, ____ de ____________________ de ________</p>
      <div class="doc-sign">
        <div><span class="line"></span><small>Assinatura do colaborador · ${esc(emp.name)}</small></div>
        <div><span class="line"></span><small>Pela entidade empregadora · ${esc(co.name)}</small></div>
      </div>
    </div>
    <div class="doc-foot"><span>Documento interno de apuramento de vencimento.</span><span>Gerado a ${generatedOn()} · Miriam 360</span></div>
  </article>`;
}

export function revenueDocument(store, y, m) {
  const values = revenueValues(store.id, y, m), t = totalize(values), states = storeDayStates(store.id, y, m);
  const lines = values.map((v, i) => `<tr${weekendClass(y, m, i + 1)}><td>${i + 1}</td><td>${DAYS_SHORT[weekday(y, m, i + 1)]}</td><td>${STORE_STATES[states[i]]}</td><td class="money">${money(v)}</td></tr>`).join('');
  return `<article class="sheet-a4">
    <div class="doc-head"><div><div class="kicker">Miriam 360 · Faturação</div><h1>Faturação mensal</h1><p class="sub">${esc(store.name)}</p></div><div class="right"><strong>${MONTHS[m - 1]} ${y}</strong><span>${esc(store.city)}</span></div></div>
    <table class="doc-table"><thead><tr><th style="width:12mm">Dia</th><th style="width:16mm">Semana</th><th>Estado da loja</th><th class="money">Faturação (€)</th></tr></thead><tbody>${lines}</tbody></table>
    <div class="doc-summary"><span>Dias de funcionamento<b>${states.filter(s => s === 'open').length}</b></span><span>Total faturado<b>${money(t.total)}</b></span><span>Média por dia faturado<b>${money(t.average)}</b></span></div>
    <div class="doc-foot"><span>${esc(store.name)} · ${MONTHS[m - 1]} ${y}</span><span>Gerado a ${new Date().toLocaleDateString('pt-PT')} · Miriam 360</span></div>
  </article>`;
}

export function salesDocument(rows, { annual, readable, storeFilter }) {
  const byId = new Map(rows.map(r => [r.id, r.total]));
  const grand = rows.reduce((s, r) => s + r.total, 0);
  const stores = storesView();
  const cities = orderedCities(stores).filter(c => !storeFilter || stores.some(s => s.id === storeFilter && s.city === c));
  const groups = cities.map(city => {
    const members = storesInCity(stores, city).filter(s => !storeFilter || s.id === storeFilter);
    const total = members.reduce((s, st) => s + (byId.get(st.id) || 0), 0);
    const lines = members.map(st => {
      const amount = byId.get(st.id) || 0;
      return `<tr><td>${esc(st.name)}</td><td class="money">${money(amount)}</td><td class="money">${total ? percent(100 * amount / total) : '—'}</td></tr>`;
    }).join('');
    return `<div class="doc-group-title"><h2>${esc(city)}</h2><strong>Total ${esc(city)}: ${money(total)}</strong></div>
      <table class="doc-table"><thead><tr><th>Loja / Evento</th><th class="money">Total (€)</th><th class="money">Peso na área</th></tr></thead><tbody>${lines}</tbody></table>`;
  }).join('');
  return `<article class="sheet-a4">
    <div class="doc-head"><div><div class="kicker">Miriam 360 · Lojas &amp; Pessoas</div><h1>${annual ? 'Vendas Totais Lojas' : 'Acumulado Mensal Lojas'}</h1><p class="sub">Relatório consolidado por localidade</p></div><div class="right"><strong>${esc(readable)}</strong></div></div>
    <div class="doc-total"><span>Total consolidado · ${rows.length} lojas / eventos · ${rows.filter(r => r.total !== 0).length} com movimentos</span><strong>${money(grand)}</strong></div>
    ${groups}
    <div class="doc-foot"><span>Fonte: Faturação Lojas · ${esc(readable)}</span><span>Gerado a ${new Date().toLocaleDateString('pt-PT')} · Miriam 360</span></div>
  </article>`;
}
