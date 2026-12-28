// Backoffice (apenas administradores): contas, lojas, menus e cópia de segurança.
import { h, sheet, field, options, toast, confirmSheet, iconButton, emptyState, activatable } from '../core/dom.js';
import { icon } from '../ui/icons.js';
import { state, put, remove, isAdmin, backupJSON, storesView } from '../core/store.js';
import { rpc, fn } from '../core/api.js';
import { paintAvatar, openPhotoSheet, setHeader, pageEl, button, modulesIn } from '../ui/shell.js';
import { locIcon } from '../ui/widgets.js';
import { ROLES, CATEGORIES, TONES, ICONS, MODULES } from '../domain/catalog.js';
import { initials, uid, normalize } from '../core/format.js';
import { segmented, loading, downloadBlob } from './common.js';
import { CITY_ORDER } from '../domain/stores.js';

const TABS = [['contas', 'Contas'], ['lojas', 'Lojas'], ['menus', 'Menus'], ['dados', 'Dados']];

export function render({ tab = 'contas' } = {}) {
  setHeader({ title: 'Backoffice', eyebrow: 'Plataforma', lead: 'Gestão de acessos, lojas, menus e cópias de segurança.' });
  if (!isAdmin()) {
    pageEl().replaceChildren(h('div', { class: 'card' }, emptyState('lock', 'Acesso reservado', 'O backoffice está disponível apenas para administradores.')));
    return;
  }
  if (!TABS.some(([id]) => id === tab)) tab = 'contas';
  const body = h('div', { style: { display: 'grid', gap: '18px' } });
  pageEl().replaceChildren(h('div', { class: 'toolbar' }, segmented(TABS, tab, id => { location.hash = '#/backoffice/' + id; }, 'Secções')), body);
  ({ contas: accounts, lojas: stores, menus: menus, dados: data })[tab](body);
}

// ─── Contas ───────────────────────────────────────────────────────────────
async function accounts(body) {
  const redraw = () => accounts(body);
  body.replaceChildren(loading('A obter contas…'));
  if (!navigator.onLine) { body.replaceChildren(h('div', { class: 'card' }, emptyState('cloud', 'Sem ligação', 'A gestão de contas exige ligação à internet.'))); return; }
  let users;
  try { users = await rpc('miriam_admin_users'); }
  catch (error) { body.replaceChildren(h('div', { class: 'notice danger', text: error.message })); return; }
  const me = state.me?.user?.id;
  body.replaceChildren(
    h('div', { class: 'card' }, h('div', { class: 'card-head', style: { marginBottom: 0 } },
      h('div', {}, h('h3', { text: 'Contas de acesso' }), h('p', { text: 'Contas novas ficam ativas de imediato. Contas criadas fora da app aguardam ativação aqui.' })),
      button('Nova conta', { kind: 'primary', icon: 'plus', onClick: () => createAccount(redraw) }))),
    h('div', { class: 'list' }, users.map(u => h('div', { class: 'list-item', role: 'button', ...activatable(() => editAccount(u, redraw)) },
      paintAvatar(h('span', { class: 'avatar' + (u.active ? '' : ' soft') }), u.id, initials(u.email.split('@')[0].replace(/[._-]+/g, ' '))),
      h('span', { class: 'li-text' }, h('strong', { text: u.email + (u.id === me ? ' (tu)' : '') }),
        h('span', { text: (ROLES[u.role] || u.role) + (u.lastSignIn ? ' · último acesso ' + new Date(u.lastSignIn).toLocaleDateString('pt-PT') : ' · sem acessos') })),
      h('span', { class: 'li-end' }, h('span', { class: 'badge ' + (u.active ? 'ok' : 'warn'), text: u.active ? 'Ativa' : 'Por ativar' }), h('span', { html: icon('chevron', 18, 2), style: { display: 'flex' } }))))),
    h('div', { class: 'card' }, h('h3', { text: 'Perfis' }), h('div', { class: 'summary-list', style: { marginTop: '12px' } },
      [['Administrador', 'Tudo, incluindo backoffice e lojas.'], ['Administrador de RH', 'Operação + todos os módulos RH.'], ['Gestor de RH', 'Operação + férias, recrutamento e pedidos.'], ['Operador', 'Horários, faturação e colaboradores. No mapa de férias só cria pedidos.']]
        .map(([k, v]) => h('div', { class: 'summary-row' }, h('span', { text: k }), h('strong', { style: { fontWeight: 500, textAlign: 'right' }, text: v }))))));
}

function roleSelect(value) {
  return options(h('select', { class: 'select' }), Object.entries(ROLES), value);
}
function passwordPair() {
  const a = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', minlength: '12' });
  const b = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', minlength: '12' });
  const check = s => {
    if (a.value.length < 12) { s.feedback('A palavra-passe deve ter pelo menos 12 caracteres.'); return null; }
    if (a.value !== b.value) { s.feedback('As palavras-passe não coincidem.'); return null; }
    return a.value;
  };
  return { fields: [field('Palavra-passe temporária', a), field('Repetir palavra-passe', b)], check, clear: () => { a.value = ''; b.value = ''; } };
}

function createAccount(redraw) {
  const email = h('input', { class: 'input', type: 'email', autocomplete: 'off', required: true });
  const role = roleSelect('operador');
  const pw = passwordPair();
  sheet({ title: 'Nova conta', subtitle: 'Comunica a palavra-passe temporária à pessoa por um canal seguro; ela deve alterá-la no primeiro acesso.', form: true,
    content: [field('Email', email), field('Perfil', role), ...pw.fields],
    actions: [{ label: 'Cancelar', close: true }, { label: 'Criar conta', kind: 'primary', submit: true, onClick: async (e, s) => {
      e.preventDefault();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.value.trim())) return s.feedback('Indica um email válido.');
      const password = pw.check(s);
      if (!password) return;
      s.busy(true); s.feedback('A criar conta…', 'saving');
      try { await fn('miriam-admin', { action: 'create', email: email.value.trim(), password, role: role.value }); pw.clear(); s.close(); toast('Conta criada e ativa.'); redraw(); }
      catch (error) { s.feedback(error.message); s.busy(false); }
    } }] });
}

function editAccount(u, redraw) {
  const role = roleSelect(u.role);
  const active = h('input', { type: 'checkbox', checked: u.active, style: { width: '22px', height: '22px' } });
  sheet({ title: u.email, subtitle: 'Perfil e estado da conta.', form: true,
    content: [field('Perfil', role), h('label', { class: 'toolbar', style: { alignItems: 'center', gap: '12px', cursor: 'pointer' } }, active, h('span', { text: 'Conta ativa (pode entrar na RH 360 by MS)' }))],
    actions: [
      { label: 'Foto de perfil', icon: 'user', onClick: (e, s) => { s.close(); openPhotoSheet(u.id, u.email, redraw); } },
      { label: 'Redefinir palavra-passe', icon: 'key', onClick: (e, s) => { s.close(); resetPassword(u); } },
      'spacer',
      { label: 'Cancelar', close: true },
      { label: 'Guardar', kind: 'primary', submit: true, onClick: async (e, s) => {
        e.preventDefault();
        s.busy(true); s.feedback('A guardar…', 'saving');
        try { await rpc('miriam_admin_update_user', { p_user: u.id, p_role: role.value, p_active: active.checked }); s.close(); toast('Conta atualizada.'); redraw(); }
        catch (error) { s.feedback(error.message); s.busy(false); }
      } }] });
}

function resetPassword(u) {
  const pw = passwordPair();
  sheet({ title: 'Redefinir palavra-passe', subtitle: u.email + ' · as sessões abertas desta conta serão terminadas.', form: true, content: pw.fields,
    actions: [{ label: 'Cancelar', close: true }, { label: 'Redefinir', kind: 'primary', submit: true, onClick: async (e, s) => {
      e.preventDefault();
      const password = pw.check(s);
      if (!password) return;
      s.busy(true); s.feedback('A guardar…', 'saving');
      try { await fn('miriam-admin', { action: 'set-password', userId: u.id, password }); pw.clear(); s.close(); toast('Palavra-passe redefinida.'); }
      catch (error) { s.feedback(error.message); s.busy(false); }
    } }] });
}

// ─── Lojas ────────────────────────────────────────────────────────────────
function stores(body) {
  const redraw = () => stores(body);
  const list = storesView();
  body.replaceChildren(
    h('div', { class: 'card' }, h('div', { class: 'card-head', style: { marginBottom: 0 } },
      h('div', {}, h('h3', { text: 'Lojas e eventos' }), h('p', { text: 'O identificador de cada loja é permanente: horários e faturação dependem dele.' })),
      button('Nova loja', { kind: 'primary', icon: 'plus', onClick: () => editStore(null, redraw) }))),
    h('div', { class: 'list' }, list.map(s => h('div', { class: 'list-item', role: 'button', ...activatable(() => editStore(s, redraw)) },
      locIcon(s), h('span', { class: 'li-text' }, h('strong', { text: s.name }), h('span', { text: s.city + ' · ordem ' + (s.order ?? '—') + ' · ' + s.id })),
      h('span', { class: 'li-end' }, iconButton('trash', 'Remover ' + s.name, async () => {
        if (!await confirmSheet({ title: 'Remover loja', message: `Remover «${s.name}»? Os registos de horários e faturação ficam guardados, mas a loja deixa de aparecer.`, confirm: 'Remover', danger: true })) return;
        remove('store|' + s.id); toast('Loja removida.'); redraw();
      }))))));
}
function editStore(s, redraw) {
  const name = h('input', { class: 'input', maxlength: '90', required: true, value: s?.name || '' });
  const city = h('input', { class: 'input', maxlength: '60', required: true, value: s?.city || '', list: 'bo-cities' });
  const order = h('input', { class: 'input', type: 'number', min: '1', max: '999', value: String(s?.order ?? storesView().length + 1) });
  const cities = h('datalist', { id: 'bo-cities' }, [...new Set([...CITY_ORDER, ...storesView().map(x => x.city)])].map(c => h('option', { value: c })));
  sheet({ title: s ? 'Editar loja' : 'Nova loja', subtitle: s ? 'Identificador: ' + s.id : 'A localidade «Eventos» ativa o mapa de eventos.', form: true,
    content: [cities, field('Nome', name), field('Localidade', city), field('Ordem', order)],
    actions: [{ label: 'Cancelar', close: true }, { label: 'Guardar', kind: 'primary', submit: true, onClick: (e, sh) => {
      e.preventDefault();
      if (!name.value.trim() || !city.value.trim()) return sh.feedback('Preenche o nome e a localidade.');
      const id = s?.id || (normalize(city.value + '-' + name.value).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'loja') + '-' + uid().slice(-4);
      put('store|' + id, { name: name.value.trim(), city: city.value.trim(), order: Number(order.value) || 999 });
      sh.close(); toast('Loja guardada.'); redraw();
    } }] });
}

// ─── Menus ────────────────────────────────────────────────────────────────
function menus(body) {
  const redraw = () => menus(body);
  body.replaceChildren(
    h('div', { class: 'card' }, h('h3', { text: 'Menus e módulos' }), h('p', { class: 'muted', style: { margin: '4px 0 0' }, text: 'Personaliza o nome, a descrição, a cor, o ícone e a ordem de cada módulo. As rotas e permissões não mudam.' })),
    ...CATEGORIES.map(cat => h('section', {},
      h('div', { class: 'section-title' }, h('h2', { text: cat.label })),
      h('div', { class: 'list', style: { marginTop: '10px' } }, modulesIn(cat.id).map(m => h('button', { type: 'button', class: 'list-item', onclick: () => editMenu(m, redraw) },
        h('span', { class: 'icon-tile sm tone-' + m.tone, html: icon(m.icon) }),
        h('span', { class: 'li-text' }, h('strong', { text: m.name }), h('span', { text: m.description })),
        h('span', { class: 'li-end' }, state.menus[m.id] ? h('span', { class: 'badge info', text: 'Personalizado' }) : null, h('span', { html: icon('edit', 18, 2), style: { display: 'flex' } }))))))));
}
function editMenu(m, redraw) {
  const original = MODULES.find(x => x.id === m.id);
  const name = h('input', { class: 'input', maxlength: '90', value: m.name });
  const description = h('textarea', { class: 'input textarea', maxlength: '300', rows: '2' }, m.description);
  const tone = options(h('select', { class: 'select' }), Object.entries(TONES), m.tone);
  const ico = options(h('select', { class: 'select' }), Object.entries(ICONS), m.icon);
  const order = h('input', { class: 'input', type: 'number', min: '1', max: '99', value: String(m.order) });
  sheet({ title: 'Editar módulo', subtitle: original.name + ' · ' + m.id, form: true,
    content: [h('div', { class: 'form-grid' }, field('Nome', name, 'wide'), field('Descrição', description, 'wide'), field('Cor', tone), field('Ícone', ico), field('Ordem no menu', order))],
    actions: [
      { label: 'Repor original', hidden: !state.menus[m.id], onClick: (e, s) => { remove('menu|' + m.id); s.close(); toast('Módulo reposto.'); redraw(); } },
      'spacer',
      { label: 'Cancelar', close: true },
      { label: 'Guardar', kind: 'primary', submit: true, onClick: (e, s) => {
        e.preventDefault();
        const n = Number(order.value);
        if (!Number.isInteger(n) || n < 1 || n > 99) return s.feedback('A ordem deve ser um número entre 1 e 99.');
        put('menu|' + m.id, { name: name.value.trim() || original.name, description: description.value.trim(), tone: tone.value, icon: ico.value, order: n });
        s.close(); toast('Módulo atualizado.'); redraw();
      } }] });
}

// ─── Dados ────────────────────────────────────────────────────────────────
function data(body) {
  const counts = [['Lojas', state.stores.length], ['Colaboradores', state.employees.length],
    ['Turnos atribuídos', Object.keys(state.data.slotAssignments).length], ['Registos de horário', Object.keys(state.data.shifts).length],
    ['Dias de faturação', Object.keys(state.data.dailyRevenue).length]];
  body.replaceChildren(
    h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('div', {}, h('h3', { text: 'Cópia de segurança' }), h('p', { text: 'Exporta os dados operacionais (sem dados RH) num ficheiro JSON.' })),
      button('Exportar JSON', { kind: 'primary', icon: 'download', onClick: () => downloadBlob(JSON.stringify(backupJSON(), null, 2), `Miriam360-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json') })),
      h('div', { class: 'summary-list' }, counts.map(([k, v]) => h('div', { class: 'summary-row' }, h('span', { text: k }), h('strong', { text: String(v) }))))));
}
