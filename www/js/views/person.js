// Horário ao Colaborador: mapa individual gerado a partir das escalas das lojas e dos eventos.
import { h, options, toast, emptyState } from '../core/dom.js';
import { icon } from '../ui/icons.js';
import { state, setData, employeesSorted } from '../core/store.js';
import { setHeader, pageEl, moduleInfo, button } from '../ui/shell.js';
import { searchBox, periodPicker, monthNavigation, previewPdf, summaryChips } from '../ui/widgets.js';
import { MONTHS, normalize, initials, today } from '../core/format.js';
import { personRows, personDayKey, PERSON_DAY_TYPES } from '../domain/logic.js';
import { personDocument } from '../domain/documents.js';
import { backLink, parsePeriod, periodLabel, downloadCSV } from './common.js';

const MOD = 'horario-colaborador';
const base = `#/modulo/${MOD}`;
let query = '';

export function render({ employeeId, year, month } = {}) {
  const info = moduleInfo(MOD);
  const emp = employeeId ? state.employees.find(e => e.id === employeeId) : null;
  if (!emp) return renderList(info);
  const period = parsePeriod(year, month);
  if (!period) {
    setHeader({ title: emp.name, eyebrow: info.name, lead: 'Escolhe o mês do horário individual.' });
    pageEl().replaceChildren(backLink(base, 'Todos os colaboradores'), periodPicker({ hrefFor: (y, m) => `${base}/pessoa/${encodeURIComponent(emp.id)}/${y}/${m}` }));
    return;
  }
  renderMonth(info, emp, period.year, period.month);
}

function renderList(info) {
  setHeader({ title: info.name, eyebrow: 'Horários Lojas & Colaboradores', lead: info.description });
  const list = h('div');
  const draw = () => {
    const q = normalize(query);
    const items = employeesSorted().filter(e => !q || normalize(e.name + ' ' + e.role).includes(q));
    if (!items.length) { list.replaceChildren(h('div', { class: 'card' }, emptyState('users', state.employees.length ? 'Sem resultados' : 'Ainda não há colaboradores', state.employees.length ? 'Nenhum colaborador corresponde à pesquisa.' : 'Adiciona a equipa no módulo Colaboradores.'))); return; }
    list.replaceChildren(h('div', { class: 'list' }, items.map(emp => h('a', { class: 'list-item', href: `${base}/pessoa/${encodeURIComponent(emp.id)}` },
      h('span', { class: 'avatar soft', text: initials(emp.name) }),
      h('span', { class: 'li-text' }, h('strong', { text: emp.name }), h('span', { text: emp.role || 'Colaborador' })),
      h('span', { class: 'li-end', html: icon('chevron', 18, 2) })))));
  };
  draw();
  pageEl().replaceChildren(h('div', { class: 'toolbar' }, h('div', { class: 'grow' }, searchBox('Pesquisar colaborador', query, v => { query = v; draw(); }))), list);
}

function renderMonth(info, emp, y, m) {
  const hrefFor = (yy, mm) => `${base}/pessoa/${encodeURIComponent(emp.id)}/${yy}/${mm}`;
  const rows = personRows(emp, y, m);
  const again = () => renderMonth(info, emp, y, m);
  setHeader({ title: emp.name, eyebrow: `${info.name} · ${periodLabel(y, m)}`, lead: 'Gerado automaticamente a partir dos mapas de turnos, horários previstos e eventos.',
    actions: [monthNavigation(y, m, hrefFor),
      button('PDF', { kind: 'primary', icon: 'print', onClick: () => previewPdf('Horário mensal ao colaborador', personDocument(emp, y, m), `Horário ${emp.name} ${MONTHS[m - 1]} ${y}`) }),
      button('CSV', { icon: 'download', onClick: () => exportCSV(emp, rows, y, m) })] });
  const work = rows.filter(r => r.entries.length).length;
  const holidays = rows.filter(r => !r.entries.length && r.status === 'Férias').length;
  const off = s => rows.filter(r => !r.entries.length && !r.approvedVacation && r.status === s).length;
  const sick = off('Baixa Médica'), justified = off('Falta Justificada'), unjustified = off('Falta Injustificada');
  const conflicts = rows.filter(r => r.priorConflict).length;
  const todayIso = today();
  const body = h('tbody', {}, rows.map(r => {
    let status;
    if (r.entries.length) status = h('span', { class: 'badge info', text: 'Trabalho' + (r.entries.length > 1 ? ` (${r.entries.length})` : '') });
    else if (r.approvedVacation) status = h('span', { class: 'badge ok', text: r.priorConflict ? 'Férias aprovadas · rever escala' : 'Férias aprovadas' });
    else {
      status = options(h('select', { class: 'select status-select' + (r.status === 'Férias' ? ' is-holiday' : r.status === 'Baixa Médica' || r.status === 'Falta Injustificada' ? ' is-sick' : r.status === 'Falta Justificada' ? ' is-justified' : ''), 'aria-label': 'Situação do dia ' + r.day }), PERSON_DAY_TYPES.map(t => [t, t]), r.status);
      status.addEventListener('change', () => {
        setData('employeeDayStatuses', personDayKey(emp.id, r.date), status.value === 'Folga' ? undefined : status.value);
        toast('Situação do dia guardada.');
        again();
      });
    }
    return h('tr', { class: [r.weekend ? 'weekend' : '', r.date === todayIso ? 'is-today' : ''].join(' ').trim() || null },
      h('td', { class: 'day' }, h('b', { text: String(r.day).padStart(2, '0') }), h('span', { text: r.weekday })),
      h('td', {}, r.entries.length ? r.entries.map(e => h('div', { class: 'work-item' }, h('strong', { text: e.store }), h('div', { class: 'muted', style: { fontSize: '12.5px' }, text: e.turn }))) : h('span', { class: 'muted', text: '—' })),
      h('td', { class: 'nowrap' }, r.entries.length ? r.entries.map(e => h('div', { class: 'work-item', text: e.start && e.end ? e.start + ' – ' + e.end : 'Horas por definir' })) : h('span', { class: 'muted', text: '—' })),
      h('td', {}, status));
  }));
  pageEl().replaceChildren(...[
    backLink(`${base}/pessoa/${encodeURIComponent(emp.id)}`, 'Mudar de mês'),
    summaryChips([['Dias de trabalho', work, true], ['Folgas', rows.length - work - holidays - sick - justified - unjustified], ['Férias', holidays], ['Baixa Médica', sick], ['Faltas justificadas', justified], ['Faltas injustificadas', unjustified], ['Várias atribuições', rows.filter(r => r.entries.length > 1).length]]),
    conflicts ? h('div', { class: 'notice warn' }, h('span', { html: icon('alert', 20, 2), style: { display: 'contents' } }), h('span', { text: `${conflicts} ${conflicts === 1 ? 'dia tem' : 'dias têm'} trabalho atribuído em férias aprovadas. Revê as escalas das lojas.` })) : null,
    h('div', { class: 'table-wrap' }, h('table', { class: 'table person-table' },
      h('thead', {}, h('tr', {}, h('th', { text: 'Dia' }), h('th', { text: 'Loja / Evento / Local' }), h('th', { text: 'Horário' }), h('th', { text: 'Situação' }))), body))].filter(Boolean));
}

function exportCSV(emp, rows, y, m) {
  const out = [['Data', 'Dia', 'Loja / Evento', 'Horário', 'Turno', 'Situação']];
  for (const r of rows) {
    if (r.entries.length) for (const e of r.entries) out.push([r.date, r.weekday, e.store, e.start && e.end ? e.start + ' – ' + e.end : 'Horas por definir', e.turn, 'Trabalho']);
    else out.push([r.date, r.weekday, '', '', '', r.approvedVacation ? 'Férias aprovadas' : r.status]);
  }
  downloadCSV(out, `Miriam360-Horario-${emp.name}-${y}-${String(m).padStart(2, '0')}.csv`);
}
