// Processos RH (Mapa de Férias, Contratos, Recrutamento, Pedidos): registos guardados apenas na nuvem.
import { h, sheet, field, options, toast, confirmSheet, emptyState, iconButton } from '../core/dom.js';
import { state, storesView, employeesSorted, rhWrite } from '../core/store.js';
import { setHeader, pageEl, moduleInfo, button } from '../ui/shell.js';
import { searchBox, summaryChips } from '../ui/widgets.js';
import { FORM_SCHEMA, STATUS_TONE } from '../domain/catalog.js';
import { normalize, ptDate, uid } from '../core/format.js';
import { storeLabel, storeById } from '../domain/logic.js';
import { downloadCSV } from './common.js';
import { rhReady } from './rh.js';

const filters = {};

// O Operador só cria pedidos de férias («Planeado»); a decisão fica com os perfis de RH (regra validada no servidor).
const createOnly = moduleId => moduleId === 'mapa-ferias' && state.me?.user?.role === 'operador';

export function render({ moduleId }) {
  const schema = FORM_SCHEMA[moduleId], info = moduleInfo(moduleId);
  const redraw = () => render({ moduleId });
  const limited = createOnly(moduleId);
  setHeader({ title: info.name, eyebrow: 'Processos RH', lead: limited ? 'Cria pedidos de férias ou ausência. A aprovação é feita pelos Recursos Humanos.' : schema.intro,
    actions: [button('Novo registo', { kind: 'primary', icon: 'plus', onClick: () => openRecord(moduleId, null, redraw) })] });
  if (!rhReady(moduleId, redraw)) return;
  const f = filters[moduleId] ||= { query: '', status: '' };
  const statusField = schema.fields.find(x => x[0] === 'status');
  const all = state.rh[schema.key].slice().sort((a, b) => String(b.start || '').localeCompare(String(a.start || '')));
  const display = (rec, key) => {
    const type = schema.fields.find(x => x[0] === key)?.[2];
    const v = rec[key];
    if (type === 'store') return storeLabel(storeById(v)) || v || '—';
    if (type === 'date' || type === 'date-optional') return v ? ptDate(v) : '—';
    return v || '—';
  };
  const table = h('div');
  const draw = () => {
    const q = normalize(f.query);
    const rows = all.filter(r => (!f.status || r.status === f.status) && (!q || normalize(schema.cols.map(([k]) => display(r, k)).join(' ') + ' ' + (r.note || '')).includes(q)));
    if (!all.length) { table.replaceChildren(h('div', { class: 'card' }, emptyState('file', 'Ainda não há registos', 'Os registos ficam guardados apenas na nuvem, com acesso controlado pelo servidor.', button('Novo registo', { kind: 'primary', icon: 'plus', onClick: () => openRecord(moduleId, null, redraw) })))); return; }
    if (!rows.length) { table.replaceChildren(h('div', { class: 'card' }, emptyState('search', 'Sem resultados', 'Nenhum registo corresponde aos filtros.'))); return; }
    table.replaceChildren(h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, schema.cols.map(([, label]) => h('th', { text: label })), h('th', { class: 'actions', text: '' }))),
      h('tbody', {}, rows.map(r => h('tr', limited ? {} : { class: 'clickable', onclick: e => { if (!e.target.closest('button')) openRecord(moduleId, r, redraw); } },
        schema.cols.map(([k]) => h('td', {}, k === 'status' ? h('span', { class: 'badge ' + (STATUS_TONE[r.status] || ''), text: r.status || '—' }) : display(r, k))),
        h('td', { class: 'actions' }, limited ? null : iconButton('trash', 'Eliminar registo', async () => {
          if (!await confirmSheet({ title: 'Eliminar registo', message: 'Eliminar este registo de forma definitiva da nuvem?', confirm: 'Eliminar', danger: true })) return;
          try { await rhWrite({ kind: schema.key, id: r.id, deleted: true }); toast('Registo eliminado.'); redraw(); }
          catch (error) { toast(error.message); }
        }))))))));
  };
  draw();
  const statusSel = statusField ? options(h('select', { class: 'select', 'aria-label': 'Filtrar estado' }), [['', 'Todos os estados'], ...statusField[3].map(s => [s, s])], f.status) : null;
  statusSel?.addEventListener('change', () => { f.status = statusSel.value; draw(); });
  const counts = statusField ? statusField[3].map(s => [s, all.filter(r => r.status === s).length]).filter(([, n]) => n) : [];
  pageEl().replaceChildren(
    summaryChips([['Registos', all.length, true], ...counts.slice(0, 3)]),
    h('div', { class: 'toolbar' }, h('div', { class: 'grow' }, searchBox('Pesquisar registos', f.query, v => { f.query = v; draw(); })), statusSel ? h('div', { style: { minWidth: '200px' } }, statusSel) : null,
      button('CSV', { icon: 'download', onClick: () => downloadCSV([[...schema.cols.map(c => c[1]), 'Observações'], ...all.map(r => [...schema.cols.map(([k]) => display(r, k)), r.note || ''])], `Miriam360-${schema.key}.csv`) })),
    table);
}

function openRecord(moduleId, rec, redraw) {
  const schema = FORM_SCHEMA[moduleId];
  if (!navigator.onLine) return toast('Os registos de RH só podem ser alterados online.');
  const controls = {};
  const content = h('div', { class: 'form-grid' }, schema.fields.map(([key, label, type, choices]) => {
    let control;
    if (type === 'store') control = options(h('select', { class: 'select', required: true }), [['', 'Selecionar loja…'], ...storesView().map(s => [s.id, storeLabel(s)])], rec?.store || '');
    else if (type === 'person') {
      const emps = employeesSorted();
      const list = [['', 'Selecionar colaborador…'], ...emps.map(e => [e.id, e.name])];
      if (rec?.employeeId && !emps.some(e => e.id === rec.employeeId)) list.push([rec.employeeId, (rec.person || rec.employeeId) + ' (removido)']);
      else if (rec && !rec.employeeId && rec.person) list.push(['legacy:' + rec.person, rec.person + ' (registo antigo)']);
      control = options(h('select', { class: 'select', required: true }), list, rec ? (rec.employeeId || (rec.person ? 'legacy:' + rec.person : '')) : '');
    } else if (type === 'select' && key === 'status' && createOnly(moduleId)) control = options(h('select', { class: 'select', disabled: true }), [['Planeado', 'Planeado (aguarda aprovação)']], 'Planeado');
    else if (type === 'select') control = options(h('select', { class: 'select' }), choices.map(c => [c, c]), rec?.[key] || choices[0]);
    else if (type === 'textarea') control = h('textarea', { class: 'input textarea', rows: '3', maxlength: '2000' }, rec?.[key] || '');
    else control = h('input', { class: 'input', type: type.startsWith('date') ? 'date' : 'text', maxlength: '500', required: type !== 'date-optional', value: rec?.[key] || '' });
    controls[key] = { control, type, label };
    return field(label, control, type === 'textarea' ? 'wide' : '');
  }));
  sheet({ title: rec ? 'Editar registo' : 'Novo registo', subtitle: schema.name, form: true, content: [content],
    actions: [{ label: 'Cancelar', close: true }, { label: 'Guardar', kind: 'primary', submit: true, onClick: async (e, s) => {
      e.preventDefault();
      const value = {};
      for (const [key, { control, type, label }] of Object.entries(controls)) {
        const v = control.value.trim();
        if (!v && type !== 'textarea' && type !== 'date-optional') return s.feedback(`Preenche o campo «${label}».`);
        if (type === 'person') {
          if (v.startsWith('legacy:')) value.person = v.slice(7);
          else { value.employeeId = v; value.person = state.employees.find(x => x.id === v)?.name || rec?.person || v; }
        } else value[key] = v;
      }
      if (value.end && value.start && value.end < value.start) return s.feedback('A data de fim não pode ser anterior à data de início.');
      s.busy(true); s.feedback('A guardar na nuvem…', 'saving');
      try {
        await rhWrite({ kind: schema.key, id: rec?.id || schema.key + '-' + uid(), value });
        s.close(); toast('Registo guardado.'); redraw();
      } catch (error) { s.feedback(error.message); s.busy(false); }
    } }] });
}
