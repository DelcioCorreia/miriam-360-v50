// Colaboradores: lista única para todas as lojas.
import { h, sheet, field, options, toast, confirmSheet, iconButton, emptyState } from '../core/dom.js';
import { EMPLOYEE_ROLES } from '../domain/catalog.js';
import { icon } from '../ui/icons.js';
import { state, put, remove, employeesSorted } from '../core/store.js';
import { setHeader, pageEl, moduleInfo, button } from '../ui/shell.js';
import { searchBox, summaryChips } from '../ui/widgets.js';
import { normalize, uid, initials } from '../core/format.js';
import { downloadCSV } from './common.js';

let query = '';

export function openEmployeeSheet(emp = null, onSaved) {
  const name = h('input', { class: 'input', maxlength: '90', required: true, value: emp?.name || '', autocomplete: 'off' });
  const current = emp?.role || '';
  const choices = [['', 'Sem função definida'], ...EMPLOYEE_ROLES.map(r => [r, r])];
  if (current && !EMPLOYEE_ROLES.includes(current)) choices.push([current, current + ' (anterior)']);
  const role = options(h('select', { class: 'select' }), choices, current);
  sheet({
    title: emp ? 'Editar colaborador' : 'Novo colaborador',
    subtitle: 'Disponível em todas as lojas, turnos e eventos.', form: true,
    content: [field('Nome completo', name), field('Função', role)],
    actions: [{ label: 'Cancelar', close: true }, { label: 'Guardar', kind: 'primary', submit: true, onClick: (e, s) => {
      e.preventDefault();
      const value = name.value.trim().replace(/\s+/g, ' ');
      if (!value) return s.feedback('Indica o nome do colaborador.');
      if (state.employees.some(x => x.id !== emp?.id && normalize(x.name) === normalize(value))) return s.feedback('Já existe um colaborador com este nome.');
      const id = emp?.id || 'emp-' + uid();
      put('employee|' + id, { name: value, role: role.value.trim() });
      s.close();
      toast(emp ? 'Colaborador atualizado.' : 'Colaborador adicionado.');
      onSaved?.(id);
    } }]
  });
}

export function render() {
  const info = moduleInfo('colaboradores');
  setHeader({
    title: info.name, eyebrow: 'Processos RH', lead: info.description,
    actions: [button('Novo colaborador', { kind: 'primary', icon: 'plus', onClick: () => openEmployeeSheet(null, () => render()) }),
      button('Exportar CSV', { icon: 'download', onClick: () => downloadCSV([['Nome', 'Função'], ...employeesSorted().map(e => [e.name, e.role])], 'Miriam360-Colaboradores.csv') })]
  });
  const list = h('div');
  const draw = () => {
    const q = normalize(query);
    const items = employeesSorted().filter(e => !q || normalize(e.name + ' ' + e.role).includes(q));
    if (!state.employees.length) {
      list.replaceChildren(h('div', { class: 'card' }, emptyState('users', 'Ainda não há colaboradores', 'Adiciona a equipa uma única vez; os nomes ficam disponíveis em todas as lojas.',
        button('Adicionar colaborador', { kind: 'primary', icon: 'plus', onClick: () => openEmployeeSheet(null, () => render()) }))));
      return;
    }
    if (!items.length) { list.replaceChildren(h('div', { class: 'card' }, emptyState('search', 'Sem resultados', 'Nenhum colaborador corresponde à pesquisa.'))); return; }
    list.replaceChildren(h('div', { class: 'list' }, items.map(emp => h('div', { class: 'list-item', role: 'button', tabindex: '0', onclick: e => { if (!e.target.closest('button')) openEmployeeSheet(emp, () => render()); } },
      h('span', { class: 'avatar soft', text: initials(emp.name) }),
      h('span', { class: 'li-text' }, h('strong', { text: emp.name }), h('span', { text: emp.role || 'Colaborador' })),
      h('span', { class: 'li-end' },
        h('a', { class: 'btn btn-sm btn-tonal hide-mobile', href: '#/modulo/horario-colaborador/pessoa/' + encodeURIComponent(emp.id), text: 'Horário' }),
        iconButton('trash', 'Remover ' + emp.name, async () => {
          if (!await confirmSheet({ title: 'Remover colaborador', message: `Remover ${emp.name} da lista? Os registos antigos mantêm-se nos horários, mas o nome deixa de estar disponível para novas atribuições.`, confirm: 'Remover', danger: true })) return;
          remove('employee|' + emp.id);
          toast('Colaborador removido.');
          render();
        }))))));
  };
  draw();
  pageEl().replaceChildren(
    summaryChips([['Colaboradores', state.employees.length, true], ['Com função definida', state.employees.filter(e => e.role).length]]),
    h('div', { class: 'toolbar' }, h('div', { class: 'grow' }, searchBox('Pesquisar colaborador', query, v => { query = v; draw(); }))),
    list,
    h('p', { class: 'muted', style: { fontSize: '13px', margin: '0 4px', display: 'flex', gap: '6px', alignItems: 'center' }, html: icon('info', 14, 2) + '<span>A lista é única: qualquer colaborador pode ser escalado em qualquer loja, turno ou evento.</span>' }));
}
