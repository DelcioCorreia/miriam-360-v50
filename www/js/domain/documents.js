// Documentos A4 horizontais. Todo o texto variável é escapado.
import { esc } from '../core/dom.js';
import { MONTHS, DAYS_SHORT, cellDate, daysIn, weekday, money, pad2, formatClock, percent } from '../core/format.js';
import { approvedLeaveOn, storesView } from '../core/store.js';
import { legalCompany, legalWorktime, HEADQUARTERS, enabledTurns, turnLabel, orderedCities, storesInCity } from './stores.js';
import { slotSettings, getSlot, employeeName, workplaceData, eventMonthData, eventDayData, eventShiftHours, eventShiftLabel, labelStore, personRows, revenueValues, totalize, EVENT_MAX, STORE_CLOSED, STORE_CLOSED_LABEL } from './logic.js';

const weekendClass = (y, m, d) => { const w = weekday(y, m, d); return w === 0 || w === 6 ? ' class="weekend"' : ''; };

export function slotsDocument(storeId, y, m) {
  const config = slotSettings(storeId, y, m), days = daysIn(y, m);
  const wp = workplaceData(storeId), co = legalCompany(storeId);
  const turns = enabledTurns(storeId).filter(t => Array.from({ length: days }, (_, i) => i + 1).some(d => {
    const a = getSlot(storeId, y, m, d, t);
    return Boolean(String(a || '').trim() && String(employeeName(a) || '').trim());
  }));
  const rows = Array.from({ length: days }, (_, i) => {
    const d = i + 1;
    const cells = turns.map(t => {
      const ref = getSlot(storeId, y, m, d, t);
      if (ref === STORE_CLOSED) return `<td class="closed">${STORE_CLOSED_LABEL}</td>`;
      return `<td>${ref ? (approvedLeaveOn(ref, cellDate(y, m, d)) ? 'Férias aprovadas — rever' : esc(employeeName(ref))) : ''}</td>`;
    }).join('');
    return `<tr${weekendClass(y, m, d)}><td>${pad2(d)}</td><td>${DAYS_SHORT[weekday(y, m, d)]}</td>${cells}</tr>`;
  }).join('');
  const heads = turns.map(t => `<th>${turnLabel(storeId, t)} · ${formatClock(config[t - 1].start)}–${formatClock(config[t - 1].end)}</th>`).join('');
  const address = [wp.street, wp.postcode].filter(Boolean).map(esc).join('<br>') || '<em>Morada por preencher</em>';
  return `<article class="sheet-a4">
    <div class="doc-head"><div><div class="kicker">${esc(co.name)}</div><h1>Horário mensal · ${esc(wp.name)}</h1><p class="sub">NIPC ${esc(co.nipc)} · ${esc(co.shortActivity)}</p></div>
      <div class="right"><strong>${MONTHS[m - 1]} ${y}</strong><span>${esc(wp.city)}</span></div></div>
    <div class="doc-details">
      <div><h3>Sede</h3><p>${HEADQUARTERS.map(esc).join('<br>')}</p></div>
      <div><h3>Local de trabalho</h3><p>${esc(wp.name)}<br>${address}</p></div>
      <div><h3>Identificação e atividade</h3><p><b>${esc(co.name)} — NIPC ${esc(co.nipc)}</b><br>CAE ${esc(co.cae)} — ${esc(co.activity)}</p></div>
    </div>
    <div class="doc-worktime"><b>Horário de trabalho:</b> ${esc(legalWorktime(storeId))}</div>
    <table class="doc-table"><thead><tr><th style="width:12mm">Dia</th><th style="width:16mm">Semana</th>${heads || '<th>Sem turnos atribuídos</th>'}</tr></thead><tbody>${rows}</tbody></table>
    <div class="doc-foot"><span>Mapa mensal de turnos · ${esc(wp.name)} · ${MONTHS[m - 1]} ${y}</span><span>Miriam 360 · Documento de planeamento</span></div>
  </article>`;
}

export function eventDocument(storeId, y, m) {
  const days = daysIn(y, m), title = labelStore(storeId), data = eventMonthData(storeId, y, m);
  const shiftText = n => { const h = eventShiftHours(storeId, y, m, String(n)); return 'Turno ' + n + ': ' + (h.start && h.end ? h.start + ' – ' + h.end : 'Horas por definir'); };
  const rows = Array.from({ length: days }, (_, i) => {
    const d = i + 1, rec = eventDayData(storeId, y, m, d);
    const cells = Array.from({ length: EVENT_MAX }, (_, idx) => {
      const id = rec.employeeIds[idx];
      if (!id) return '<td></td>';
      if (approvedLeaveOn(id, cellDate(y, m, d))) return '<td>Férias aprovadas — rever</td>';
      return `<td>${esc(employeeName(id))}<div class="shift">${esc(eventShiftLabel(rec.employeeShifts[id] || ''))}</div></td>`;
    }).join('');
    return `<tr${weekendClass(y, m, d)}><td>${pad2(d)}</td><td>${DAYS_SHORT[weekday(y, m, d)]}</td>${cells}</tr>`;
  }).join('');
  return `<article class="sheet-a4">
    <div class="doc-head"><div><div class="kicker">Miriam 360 · Planeamento</div><h1>Mapa mensal de eventos</h1><p class="sub">${esc(title)}</p></div><div class="right"><strong>${MONTHS[m - 1]} ${y}</strong><span>Horário de eventos</span></div></div>
    <div class="doc-meta"><div><small>Nome do evento</small><strong>${esc(data.eventName) || '—'}</strong></div><div><small>Local do evento</small><strong>${esc(data.location) || '—'}</strong></div>
      <div><small>Turno 1</small><strong>${esc(shiftText(1))}</strong></div><div><small>Turno 2</small><strong>${esc(shiftText(2))}</strong></div></div>
    <table class="doc-table"><thead><tr><th style="width:12mm">Dia</th><th style="width:16mm">Semana</th><th>Col. 1</th><th>Col. 2</th><th>Col. 3</th><th>Col. 4</th><th>Col. 5</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="doc-foot"><span>${esc(title)} · ${MONTHS[m - 1]} ${y}</span><span>Miriam 360</span></div>
  </article>`;
}

export function personDocument(emp, y, m) {
  const rows = personRows(emp, y, m);
  const work = rows.filter(r => r.entries.length).length;
  const holidays = rows.filter(r => !r.entries.length && r.status === 'Férias').length;
  const rest = rows.length - work - holidays;
  const multi = rows.filter(r => r.entries.length > 1).length;
  const body = rows.map(r => {
    const places = r.entries.length ? r.entries.map(e => `<div>${esc(e.store)}</div>`).join('') : '—';
    const hours = r.entries.length ? r.entries.map(e => `<div>${e.start && e.end ? esc(e.start) + ' – ' + esc(e.end) : 'Horas por definir'}${e.source === 'event' ? ' · ' + esc(e.turn) : ''}</div>`).join('') : '—';
    const status = r.entries.length ? `<span class="doc-tag-work">Trabalho${r.entries.length > 1 ? ' (' + r.entries.length + ' atribuições)' : ''}</span>`
      : r.approvedVacation ? '<span class="doc-tag-holiday">Férias aprovadas</span>'
        : r.status === 'Férias' ? '<span class="doc-tag-holiday">Férias</span>'
          : r.status === 'Outra ausência' ? '<span class="doc-tag-rest">Outra ausência</span>' : '<span class="doc-tag-rest">Folga</span>';
    return `<tr${r.weekend ? ' class="weekend"' : ''}><td>${pad2(r.day)}</td><td>${esc(r.weekday)}</td><td>${places}</td><td>${hours}</td><td>${status}</td></tr>`;
  }).join('');
  const stats = [[work, 'Dias de trabalho'], [rest, 'Folgas'], [holidays, 'Férias'], [multi, 'Várias atribuições']].map(([n, l]) => `<div><span>${l}</span><strong>${n}</strong></div>`).join('');
  return `<article class="sheet-a4">
    <div class="doc-head"><div><div class="kicker">Miriam 360 · Lojas &amp; Pessoas</div><h1>Horário mensal ao colaborador</h1><p class="sub">Mapa de trabalho e ausências · Documento individual</p></div>
      <div class="right"><strong>${MONTHS[m - 1]} ${y}</strong><span>01/${pad2(m)}/${y} a ${pad2(rows.length)}/${pad2(m)}/${y}</span></div></div>
    <div class="doc-person"><strong>${esc(emp.name)}</strong><span>${esc(emp.role || 'Colaborador')}</span></div>
    <div class="doc-stats">${stats}</div>
    <table class="doc-table"><thead><tr><th style="width:12mm">Dia</th><th style="width:16mm">Semana</th><th>Loja / Evento / Local</th><th style="width:48mm">Horário</th><th style="width:40mm">Situação</th></tr></thead><tbody>${body}</tbody></table>
    <div class="doc-receipt"><div>Data de entrega: ____ / ____ / ______</div><div>Receção do colaborador (opcional): ______________________________</div></div>
    <div class="doc-foot"><span>Horário gerado automaticamente a partir das escalas das lojas e dos eventos. Confirma a versão atual antes da entrega.</span><span>Miriam 360</span></div>
  </article>`;
}

export function revenueDocument(store, y, m) {
  const values = revenueValues(store.id, y, m), t = totalize(values);
  const lines = values.map((v, i) => `<tr${weekendClass(y, m, i + 1)}><td>${i + 1}</td><td>${DAYS_SHORT[weekday(y, m, i + 1)]}</td><td>${v > 0 ? 'Loja aberta' : 'Loja fechada'}</td><td class="money">${money(v)}</td></tr>`).join('');
  return `<article class="sheet-a4">
    <div class="doc-head"><div><div class="kicker">Miriam 360 · Faturação</div><h1>Faturação mensal</h1><p class="sub">${esc(store.name)}</p></div><div class="right"><strong>${MONTHS[m - 1]} ${y}</strong><span>${esc(store.city)}</span></div></div>
    <table class="doc-table"><thead><tr><th style="width:12mm">Dia</th><th style="width:16mm">Semana</th><th>Estado da loja</th><th class="money">Faturação (€)</th></tr></thead><tbody>${lines}</tbody></table>
    <div class="doc-summary"><span>Dias de funcionamento<b>${t.open}</b></span><span>Total faturado<b>${money(t.total)}</b></span><span>Média por dia aberto<b>${money(t.average)}</b></span></div>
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
