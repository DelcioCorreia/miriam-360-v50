// Miriam 360 · arranque e navegação.
import { h, sheet, toast, button } from './core/dom.js';
import { isConfigured, getSession, onSessionChange } from './core/api.js';
import { state, on, loadLocal, loadMe, seedDefaults, startSync, stopSync, syncNow, resolveConflicts, persist } from './core/store.js';
import { applyTheme, mountShell, setRoute, setHeader, pageEl } from './ui/shell.js';
import { icon } from './ui/icons.js';
import { renderLogin, renderPending, renderNotConfigured } from './views/login.js';
import { MODULES, FORM_SCHEMA } from './domain/catalog.js';
import * as dashboard from './views/dashboard.js';
import * as schedule from './views/schedule.js';
import * as person from './views/person.js';
import * as overview from './views/overview.js';
import * as people from './views/people.js';
import * as revenue from './views/revenue.js';
import * as analytics from './views/analytics.js';
import * as payroll from './views/payroll.js';
import * as records from './views/records.js';
import * as backoffice from './views/backoffice.js';
import * as gemini from './views/gemini.js';

const root = document.getElementById('app');
let mounted = false;

function splash(text = 'A preparar a RH 360 by MS…') {
  root.replaceChildren(h('div', { class: 'splash' }, h('img', { src: './icons/rh360-192.png', alt: '' }), h('span', { text })));
}

// ─── Rotas ────────────────────────────────────────────────────────────────
//  #/                                          painel
//  #/gemini                                    assistente Gemini
//  #/modulo/<id>                               módulo
//  #/modulo/<id>/loja/<loja>[/<ano>/<mês>]     horários / faturação
//  #/modulo/<id>/pessoa/<id>[/<ano>/<mês>]     horário individual / vencimentos
//  #/backoffice[/<secção>]
function parse(hash) {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(p => { try { return decodeURIComponent(p); } catch { return p; } });
  if (parts[0] === 'backoffice') return { view: 'backoffice', tab: parts[1] };
  if (parts[0] === 'gemini') return { view: 'gemini' };
  if (parts[0] !== 'modulo' || !parts[1]) return { view: 'home' };
  const route = { view: 'module', moduleId: parts[1] };
  if (parts[2] === 'loja') Object.assign(route, { storeId: parts[3], year: parts[4], month: parts[5] });
  if (parts[2] === 'pessoa') Object.assign(route, { employeeId: parts[3], year: parts[4], month: parts[5] });
  if (parts[2] === 'periodo') Object.assign(route, { year: parts[3], month: parts[4] });
  return route;
}

function renderRoute({ keepScroll = false } = {}) {
  if (!mounted) return;
  const hash = location.hash || '#/';
  const r = parse(hash);
  const y = window.scrollY;
  setRoute(hash);
  try {
    if (r.view === 'backoffice') backoffice.render({ tab: r.tab });
    else if (r.view === 'gemini') gemini.render();
    else if (r.view === 'home') dashboard.render();
    else if (!MODULES.some(m => m.id === r.moduleId)) { location.replace('#/'); return; }
    else switch (r.moduleId) {
      case 'horario-lojas': schedule.render(r); break;
      case 'horario-colaborador': person.render(r); break;
      case 'resumo-horarios': overview.render(r); break;
      case 'colaboradores': people.render(); break;
      case 'faturacao-lojas': revenue.render(r); break;
      case 'acumulado-mensal-lojas': case 'vendas-totais-lojas': analytics.render(r); break;
      case 'vencimentos-colaboradores': case 'vencimentos-totais': payroll.render(r); break;
      default: if (FORM_SCHEMA[r.moduleId]) records.render(r);
    }
  } catch (error) {
    console.error(error);
    setHeader({ title: 'Ocorreu um erro', lead: 'Não foi possível abrir esta página.' });
    pageEl().replaceChildren(h('div', { class: 'notice danger', text: String(error.message || error) }));
  }
  if (keepScroll) requestAnimationFrame(() => window.scrollTo({ top: y, behavior: 'instant' }));
}

// Atualizações remotas: nunca redesenhar enquanto o utilizador está a escrever.
let deferred = false;
function editing() {
  const el = document.activeElement;
  return Boolean(el && pageEl()?.contains(el) && el.matches('input, select, textarea')) || document.querySelector('dialog[open]') || payroll.payrollDirty();
}
function refreshFromRemote() {
  if (editing()) { deferred = true; return; }
  deferred = false;
  renderRoute({ keepScroll: true });
}
document.addEventListener('focusout', () => setTimeout(() => { if (deferred && !editing()) refreshFromRemote(); }, 150));
document.addEventListener('close', () => setTimeout(() => { if (deferred && !editing()) refreshFromRemote(); }, 150), true);

// ─── Arranque ─────────────────────────────────────────────────────────────
async function start() {
  applyTheme();
  if (!isConfigured()) return renderNotConfigured(root);
  const session = getSession();
  if (!session) return renderLogin(root, start);
  splash();
  await loadLocal(session.user.id);
  try {
    await loadMe();
  } catch (error) {
    if (!getSession()) return renderLogin(root, start);
    if (!error.details?.offline) toast(error.message);
    // Offline: continua com os dados locais (perfil desconhecido até haver ligação).
    state.me ||= { user: { id: session.user.id, email: session.user.email, active: true, role: null }, modules: {}, backoffice: false, offline: true };
  }
  if (state.me?.user && !state.me.user.active) return renderPending(root, state.me, start);
  if (!mounted) {
    mountShell(root);
    mounted = true;
    window.addEventListener('hashchange', () => { renderRoute(); window.scrollTo({ top: 0, behavior: 'instant' }); });
    on('data', d => { if (d.origin === 'remote') refreshFromRemote(); });
    on('rh', refreshFromRemote);
    on('leave', refreshFromRemote);
    on('me', () => renderRoute({ keepScroll: true }));
    on('notice', msg => toast(msg));
    on('conflict', showConflicts);
  }
  renderRoute();
  if (!state.me?.offline) {
    await syncNow();
    seedDefaults();
  }
  startSync();
}

function showConflicts(keys) {
  if (!keys?.length) return;
  sheet({ title: 'Alterações em conflito', subtitle: `${keys.length} ${keys.length === 1 ? 'registo foi alterado' : 'registos foram alterados'} noutro dispositivo enquanto editavas aqui.`,
    content: [h('p', { class: 'muted', style: { margin: 0 }, text: 'Escolhe a versão a manter. «Manter a minha» envia as tuas alterações por cima das da nuvem; «Usar a da nuvem» descarta as tuas alterações destes registos.' })],
    actions: [
      { label: 'Usar a da nuvem', onClick: (e, s) => { resolveConflicts(false); s.close(); toast('Versão da nuvem aplicada.'); } },
      { label: 'Manter a minha', kind: 'primary', onClick: (e, s) => { resolveConflicts(true); s.close(); toast('As tuas alterações vão ser enviadas.'); } }] });
}

let sessionUser = getSession()?.user?.id || null;
onSessionChange(async session => {
  const user = session?.user?.id || null;
  const switched = Boolean(session && sessionUser && user !== sessionUser);
  if (session) sessionUser = user;
  // Outra janela entrou com outra conta: recarregar para não misturar dados.
  if (switched && mounted) { stopSync(); location.hash = '#/'; location.reload(); return; }
  if (session || !mounted) return;
  // Sessão expirada: os dados locais (incluindo alterações por enviar) ficam guardados
  // para o mesmo utilizador; o encerramento explícito de sessão já os apagou.
  stopSync();
  location.hash = '#/';
  location.reload();
});

// ─── Atualizações automáticas da PWA (Chrome Windows e Android) ────────────
let updateShown = false;
function showUpdateBanner(reg) {
  if (updateShown) return;
  updateShown = true;
  document.getElementById('update-modal')?.remove();
  let reloading = false;
  const action = button('Atualizar agora', {
    kind: 'primary',
    icon: 'sync',
    onClick: async () => {
      if (reloading) return;
      reloading = true;
      action.disabled = true;
      if (action.lastChild?.nodeType === 3) action.lastChild.textContent = 'A atualizar…';
      await persist();
      if (reg?.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      location.reload();
    }
  });
  const modal = h('dialog', {
    id: 'update-modal',
    class: 'update-modal',
    role: 'alertdialog',
    'aria-modal': 'true',
    'aria-labelledby': 'um-title',
    'aria-describedby': 'um-desc'
  }, h('div', { class: 'um-body' },
    h('div', { class: 'um-ico', 'aria-hidden': 'true', html: icon('sync') }),
    h('h2', { id: 'um-title', text: 'Nova versão disponível' }),
    h('p', { id: 'um-desc', text: 'Existe uma atualização pronta. Atualiza agora para continuar a usar a RH 360 by MS.' }),
    h('div', { class: 'um-actions' }, action)));
  modal.addEventListener('cancel', e => e.preventDefault());
  document.body.append(modal);
  modal.showModal();
}

if ('serviceWorker' in navigator && location.protocol === 'https:' && !window.__TAURI_INTERNALS__ && !window.Capacitor) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let swReg = null;
  let lastSwCheck = Date.now();
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) showUpdateBanner(swReg);
  });
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(reg => {
    swReg = reg;
    if (reg.waiting) showUpdateBanner(reg);
    reg.addEventListener('updatefound', () => {
      const worker = reg.installing;
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) showUpdateBanner(reg);
      });
    });
    const checkUpdate = () => {
      if (updateShown || !navigator.onLine || document.hidden || Date.now() - lastSwCheck < 60_000) return;
      lastSwCheck = Date.now();
      reg.update().catch(() => undefined);
    };
    setInterval(checkUpdate, 60_000);
    document.addEventListener('visibilitychange', checkUpdate);
    window.addEventListener('online', () => { lastSwCheck = 0; checkUpdate(); });
  }).catch(() => undefined);
}

start();
