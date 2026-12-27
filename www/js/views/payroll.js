// Vencimentos Colaboradores (detalhe diário) e Vencimentos Totais (resumo do mês).
import { h, options, confirmSheet, emptyState, toast, activatable } from '../core/dom.js';
import { icon } from '../ui/icons.js';
import { state, employeesSorted, rhWrite, loadRh, setData, batch } from '../core/store.js';
import { setHeader, pageEl, moduleInfo, button } from '../ui/shell.js';
import { MONTHS, money, monthKey, initials, euro } from '../core/format.js';
import { payrollFind, payrollEmpty, payrollCalculate, payrollDocId, COMMISSION, syncStaffRevenue } from '../domain/logic.js';
import { payslipDocument } from '../domain/documents.js';
import { previewPdf } from '../ui/widgets.js';
import { defaultPeriod, segmented, downloadCSV } from './common.js';
import { rhReady } from './rh.js';
import { CONFIG } from '../config.js';

const view = { year: null, month: null };
let draft = null, dirty = false, busy = false, saveTimer = null, statusEl = null;
export const payrollDirty = () => dirty;

const periodKey = () => monthKey(view.year, view.month);
const docFor = emp => (draft && draft.employeeId === emp.id && draft.month === periodKey()) ? draft : { ...payrollEmpty(emp, periodKey()), ...(payrollFind(emp.id, periodKey()) || {}) };
const validMoney = n => Number.isFinite(n) && n >= 0 && n <= 10000000;
const say = (text, kind = '') => { if (statusEl) { statusEl.textContent = text; statusEl.dataset.kind = kind; } };

export function render({ moduleId, employeeId }) {
  if (!view.year) Object.assign(view, defaultPeriod());
  const totals = moduleId === 'vencimentos-totais';
  const info = moduleInfo(moduleId);
  setHeader({ title: info.name, eyebrow: 'Vencimentos Colaboradores · ' + MONTHS[view.month - 1] + ' ' + view.year,
    lead: totals ? 'Resumo automático de todos os colaboradores.' : 'Seleciona um colaborador. Os locais de trabalho são lidos dos horários de cada dia.' });
  const redraw = () => render({ moduleId, employeeId });
  if (!rhReady(moduleId, redraw)) return;
  const periodCard = h('div', { class: 'card' }, h('div', { style: { display: 'grid', gap: '12px' } },
    segmented(CONFIG.years.map(y => [y, String(y)]), view.year, y => navigate(() => { view.year = y; }, redraw), 'Ano'),
    h('div', { class: 'pill-row' }, MONTHS.map((name, i) => h('button', { type: 'button', class: view.month === i + 1 ? 'active' : '', text: name, onclick: () => navigate(() => { view.month = i + 1; }, redraw) })))));
  if (totals) return renderTotals(periodCard);
  const emp = employeeId ? state.employees.find(e => e.id === employeeId) : null;
  if (!emp) return renderList(periodCard);
  renderDetail(periodCard, emp, redraw);
}

async function navigate(change, redraw) {
  if (dirty) await commit();
  if (dirty && !await confirmSheet({ title: 'Alterações por guardar', message: 'Existem valores ainda não guardados na nuvem. Mudar de período e descartar?', confirm: 'Descartar', danger: true })) return;
  draft = null; dirty = false;
  change();
  redraw();
}

function renderList(periodCard) {
  const emps = employeesSorted();
  pageEl().replaceChildren(periodCard, emps.length
    ? h('div', { class: 'list' }, emps.map(emp => {
      const saved = payrollFind(emp.id, periodKey());
      return h('a', { class: 'list-item', href: '#/modulo/vencimentos-colaboradores/pessoa/' + encodeURIComponent(emp.id) },
        h('span', { class: 'avatar soft', text: initials(emp.name) }),
        h('span', { class: 'li-text' }, h('strong', { text: emp.name }), h('span', { text: saved ? 'Remuneração do mês registada' : 'Consultar vencimentos' })),
        h('span', { class: 'li-end' }, saved ? h('span', { class: 'badge ok', text: 'Registado' }) : null, h('span', { html: icon('chevron', 18, 2), style: { display: 'flex' } })));
    }))
    : h('div', { class: 'card' }, emptyState('users', 'Sem colaboradores', 'Adiciona primeiro colaboradores no módulo Colaboradores.')));
}

function summary(rows) {
  return h('div', { class: 'summary-list' }, rows.map(([k, v, cls]) => h('div', { class: 'summary-row' + (cls ? ' ' + cls : '') }, h('span', { text: k }), h('strong', { text: v }))));
}

function renderDetail(periodCard, emp, redraw) {
  const doc = docFor(emp);
  statusEl = h('span', { class: 'saved-flag', text: dirty ? 'Alterações por guardar na nuvem…' : '' });
  const summaryBox = h('div');
  const updateSummary = () => {
    const c = payrollCalculate(emp, docFor(emp), view.year, view.month);
    summaryBox.replaceChildren(summary([
      ['TOTAL DE DIAS DE TRABALHO', String(c.days)], ['ORDENADO BASE', money(c.base)], ['TOTAL FATURADO', money(c.billed)],
      ['COMISSÕES (2%)', money(c.commission)], ['DESCONTOS', money(c.deductions), 'discount'], ['A RECEBER', money(c.net), 'final'],
      ['ORDENADO POR DIA', c.days ? money(c.average) : '—']]));
    return c;
  };
  const calc = updateSummary();
  const modeSel = options(h('select', { class: 'select', 'aria-label': 'Modelo de remuneração' }), [['daily', 'Valor ao Dia'], ['fixed', 'Base Fixo']], doc.mode === 'fixed' ? 'fixed' : 'daily');
  modeSel.addEventListener('change', () => { change('mode', modeSel.value); redraw(); });
  const fixed = h('input', { class: 'input num-input', type: 'number', min: '0', step: '0.01', inputmode: 'decimal', value: String(Number(doc.fixedBase || 0)) });
  fixed.addEventListener('change', () => { change('fixedBase', fixed.value); updateSummary(); });
  const deductions = h('input', { class: 'input num-input', type: 'number', min: '0', step: '0.01', inputmode: 'decimal', value: String(Number(doc.deductions || 0)) });
  deductions.addEventListener('change', () => { change('deductions', deductions.value); updateSummary(); });

  function change(fieldName, value) {
    const next = { ...docFor(emp) };
    if (fieldName === 'mode') { if (value !== 'fixed' && value !== 'daily') return; next.mode = value; }
    else { const n = Number(value); if (!validMoney(n)) return say('Insere um valor em euros válido.', 'error'); next[fieldName] = n; }
    draft = next; dirty = true; queueSave();
  }
  function editDay(fieldName, day, input, commissionCell) {
    const raw = input.value.trim(), amount = raw === '' ? null : Number(raw);
    if (amount !== null && !validMoney(amount)) return say('Valor inválido em euros.', 'error');
    const current = docFor(emp);
    const next = { ...current, [fieldName]: { ...(current[fieldName] || {}) } };
    if (amount === null) delete next[fieldName][day]; else next[fieldName][day] = amount;
    draft = next; dirty = true;
    if (commissionCell) commissionCell.textContent = money(Math.round((amount || 0) * COMMISSION * 100) / 100);
    updateSummary();
    queueSave();
  }

  const body = h('tbody', {}, calc.rows.map(row => {
    const commissionCell = h('td', { class: 'money', text: money(row.commission) });
    const num = (fieldName, value, label) => {
      const input = h('input', { class: 'input num-input', type: 'number', min: '0', step: '0.01', inputmode: 'decimal', placeholder: '€', value: value === null ? '' : String(value), 'aria-label': label });
      input.addEventListener('change', () => editDay(fieldName, row.day, input, fieldName === 'billed' ? commissionCell : null));
      return input;
    };
    const uniqueStores = row.working ? [...new Set(row.entries.map(e => e.store))] : [];
    return h('tr', { class: row.working ? null : 'row-off' },
      h('td', { class: 'nowrap' }, h('strong', { text: String(row.day).padStart(2, '0') }), ' ', h('span', { class: 'muted', text: row.weekday })),
      h('td', {}, row.working ? row.workplace : row.reason,
        row.working && row.base === null && doc.mode !== 'fixed' ? h('span', { class: 'unfilled', text: 'Vencimento do dia por preencher' }) : null,
        uniqueStores.length > 1 ? h('span', { class: 'unfilled', text: `Várias lojas · faturado somado em ${uniqueStores[0]}` }) : null),
      h('td', { class: 'money' }, row.working ? (doc.mode === 'fixed' ? h('span', { class: 'muted', text: 'Base fixa mensal' }) : num('dailyBase', row.base, 'Vencimento base do dia ' + row.day)) : '—'),
      h('td', { class: 'money' }, row.working ? num('billed', row.billed, 'Faturado do dia ' + row.day) : '—'),
      commissionCell,
      h('td', { class: 'money', text: row.working ? '2,0%' : '—' }));
  }));

  pageEl().replaceChildren(periodCard,
    h('div', { class: 'card' },
      h('div', { class: 'card-head' },
        h('div', {}, h('a', { class: 'back-link', href: '#/modulo/vencimentos-colaboradores', html: icon('back', 18, 2.2) + '<span>Todos os colaboradores</span>' }), h('h2', { text: emp.name }), h('p', { text: MONTHS[view.month - 1] + ' ' + view.year })),
        h('div', { class: 'toolbar' }, statusEl,
          button('Folha de vencimento', { kind: 'primary', icon: 'print', small: true, onClick: () => {
            const current = docFor(emp);
            previewPdf('Folha de vencimento', payslipDocument(emp, current, payrollCalculate(emp, current, view.year, view.month), view.year, view.month), `Vencimento ${emp.name} ${MONTHS[view.month - 1]} ${view.year}`, { portrait: true });
          } }),
          button('Recarregar', { icon: 'sync', small: true, onClick: async () => {
          if (busy) return;
          if (dirty && !await confirmSheet({ title: 'Recarregar da nuvem', message: 'Descartar os valores ainda não guardados e recuperar os valores atuais?', confirm: 'Recarregar', danger: true })) return;
          clearTimeout(saveTimer); draft = null; dirty = false;
          await loadRh({ full: true }); redraw(); say('Valores recarregados da nuvem.', 'ok');
        } }))),
      h('div', { class: 'form-grid' },
        h('div', { class: 'field' }, h('label', { text: 'Vencimento / Dia' }), modeSel),
        doc.mode === 'fixed' ? h('div', { class: 'field' }, h('label', { text: 'Base fixa mensal (€)' }), fixed) : null,
        h('div', { class: 'field' }, h('label', { text: 'Descontos (€)' }), deductions))),
    summaryBox,
    h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, ['Dia', 'Local de trabalho', 'Vencimento base', 'Faturado', 'Comissão', 'Taxa'].map((t, i) => h('th', { class: i >= 2 ? 'money' : null, text: t })))),
      body)));
}

// Soma o faturado de cada colaborador na loja onde trabalhou nesse dia (Faturação Lojas).
function applyStaffRevenue(period) {
  const [y, m] = String(period).split('-').map(Number);
  if (!y || !m) return 0;
  const changes = syncStaffRevenue(y, m);
  if (changes.length) batch(() => { for (const [key, value] of changes) setData('dailyRevenue', key, value); });
  return changes.length;
}

function queueSave() {
  clearTimeout(saveTimer);
  say('Alterações por guardar na nuvem…');
  saveTimer = setTimeout(commit, 650);
}
async function commit() {
  clearTimeout(saveTimer);
  if (busy || !dirty || !draft) return;
  if (!navigator.onLine) return say('Offline. Não é possível guardar vencimentos até restabelecer a ligação.', 'error');
  const snapshot = JSON.stringify(draft), payload = { ...draft };
  const current = payrollFind(payload.employeeId, payload.month);
  const id = current?.id || payrollDocId(payload.employeeId, payload.month);
  delete payload.id;
  busy = true;
  try {
    await rhWrite({ kind: 'salarios', id, value: payload });
    const filled = applyStaffRevenue(payload.month);
    if (JSON.stringify(draft) === snapshot) { dirty = false; draft = null; say('✓ Guardado na nuvem' + (filled ? ' · faturação das lojas atualizada' : ''), 'ok'); }
  } catch (error) {
    say(error.status === 409 ? 'Conflito com outra edição. Os valores introduzidos permanecem no ecrã. Recarrega depois de rever.' : 'Falha ao guardar: ' + error.message + '. Os valores não foram eliminados.', 'error');
  } finally {
    busy = false;
    if (dirty && draft && JSON.stringify(draft) !== snapshot) queueSave();
  }
}

function renderTotals(periodCard) {
  const totals = { days: 0, base: 0, billed: 0, commission: 0, deductions: 0, net: 0 };
  const emps = employeesSorted();
  const lines = emps.map(emp => {
    const doc = { ...payrollEmpty(emp, periodKey()), ...(payrollFind(emp.id, periodKey()) || {}) };
    const r = payrollCalculate(emp, doc, view.year, view.month);
    for (const k of Object.keys(totals)) totals[k] += r[k];
    const locations = [...new Set(r.rows.flatMap(row => row.working ? row.entries.map(e => e.store) : []))].join(' · ') || '—';
    return { emp, doc, r, locations };
  });
  const csv = () => downloadCSV([['Colaborador', 'Locais', 'Modelo', 'Dias', 'Base', 'Faturado', 'Comissões', 'Descontos', 'A pagar'],
    ...lines.map(l => [l.emp.name, l.locations, l.doc.mode === 'fixed' ? 'Base Fixo' : 'Valor ao Dia', l.r.days, euro.format(l.r.base), euro.format(l.r.billed), euro.format(l.r.commission), euro.format(l.r.deductions), euro.format(l.r.net)])],
    `Miriam360-VencimentosTotais-${periodKey()}.csv`);
  pageEl().replaceChildren(periodCard,
    summary([['TOTAL DE COLABORADORES', String(emps.length)], ['TOTAL DE DIAS DE TRABALHO', String(totals.days)], ['ORDENADO BASE', money(totals.base)],
      ['COMISSÕES (2%)', money(totals.commission)], ['DESCONTOS', money(totals.deductions), 'discount'], ['TOTAL A PAGAR', money(totals.net), 'final']]),
    h('div', { class: 'toolbar', style: { justifyContent: 'flex-end' } },
      button('Atualizar faturação das lojas', { icon: 'sync', small: true, onClick: () => {
        const n = applyStaffRevenue(periodKey());
        toast(n ? `Faturação das lojas atualizada (${n} ${n === 1 ? 'dia' : 'dias'}).` : 'A faturação das lojas já está atualizada.');
      } }),
      button('Folhas de vencimento (PDF)', { icon: 'print', small: true, onClick: () => {
        const docs = lines.filter(l => l.r.days || l.r.net).map(l => payslipDocument(l.emp, l.doc, l.r, view.year, view.month));
        if (!docs.length) return toast('Ainda não há vencimentos neste mês.');
        previewPdf('Folhas de vencimento', docs.join(''), `Vencimentos ${MONTHS[view.month - 1]} ${view.year}`, { portrait: true });
      } }),
      button('Exportar CSV', { icon: 'download', small: true, onClick: csv })),
    h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, ['Colaborador', 'Locais de trabalho', 'Modelo', 'Dias', 'Base', 'Faturado', 'Comissões', 'A pagar'].map((t, i) => h('th', { class: i >= 3 ? 'money' : null, text: t })))),
      h('tbody', {}, lines.map(l => h('tr', { class: 'clickable', ...activatable(() => { location.hash = '#/modulo/vencimentos-colaboradores/pessoa/' + encodeURIComponent(l.emp.id); }) },
        h('td', {}, h('strong', { text: l.emp.name })), h('td', { text: l.locations }), h('td', { text: l.doc.mode === 'fixed' ? 'Base Fixo' : 'Valor ao Dia' }),
        h('td', { class: 'money', text: String(l.r.days) }), h('td', { class: 'money', text: money(l.r.base) }), h('td', { class: 'money', text: money(l.r.billed) }),
        h('td', { class: 'money', text: money(l.r.commission) }), h('td', { class: 'money' }, h('strong', { text: money(l.r.net) }))))))));
}
