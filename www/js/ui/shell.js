import { h, $, $$, popover, iconButton, toast, sheet, field, button } from '../core/dom.js';
import { icon } from './icons.js';
import { CATEGORIES, MODULES, resolveModule, ROLES, RH_MODULE_KIND } from '../domain/catalog.js';
import { state, on, canAccess, isAdmin, syncNow, pendingCount, stopSync, clearLocal, storesView, employeesSorted, put, remove } from '../core/store.js';
import { signOut, changePassword } from '../core/api.js';
import { initials, normalize } from '../core/format.js';
import { CONFIG } from '../config.js';

export const moduleInfo = id => {
  const m = MODULES.find(x => x.id === id);
  return m ? resolveModule(m, state.menus[id]) : null;
};
export const modulesIn = category => MODULES.filter(m => m.category === category).map(m => resolveModule(m, state.menus[m.id])).sort((a, b) => a.order - b.order);
export const isLocked = id => Boolean(RH_MODULE_KIND[id]) && !canAccess(id);

// ─── Tema ─────────────────────────────────────────────────────────────────
const THEME_KEY = 'miriam360.theme';
const media = window.matchMedia('(prefers-color-scheme: dark)');
export function applyTheme() {
  const pref = localStorage.getItem(THEME_KEY) || 'system';
  const dark = pref === 'dark' || (pref === 'system' && media.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0c101c' : '#e4e8f3');
}
media.addEventListener('change', () => { applyTheme(); if (els.themeBtn) renderThemeButton(); });
export function setTheme(value) { localStorage.setItem(THEME_KEY, value); applyTheme(); }

// ─── Instalação PWA ───────────────────────────────────────────────────────
let installPrompt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; renderNav(); });

// ─── Estrutura ────────────────────────────────────────────────────────────
let els = {};
let currentHash = '#/';

export function mountShell(root) {
  els.navScroll = h('nav', { class: 'nav-scroll', 'aria-label': 'Módulos' });
  els.navFoot = h('div', { class: 'nav-foot' });
  els.userAvatar = h('span', { class: 'avatar', 'aria-hidden': 'true' });
  els.userName = h('b');
  els.userRole = h('small');
  els.nav = h('aside', { class: 'nav', id: 'app-nav', 'aria-label': 'Navegação principal' },
    h('div', { class: 'nav-panel' },
      h('div', { class: 'user-card' }, els.userAvatar, h('div', {}, els.userName, els.userRole),
        iconButton('close', 'Fechar menu', e => { e.preventDefault(); setNav(false); }, { class: 'btn btn-icon nav-close' })),
      els.navScroll, els.navFoot));
  els.scrim = h('div', { class: 'nav-scrim', onclick: () => setNav(false) });
  els.title = h('div', { class: 'appbar-title' });
  els.syncDot = h('span', { class: 'sync-dot', 'data-state': 'idle' });
  els.syncText = h('span', { class: 'hide-mobile', text: 'A verificar…' });
  els.syncBtn = h('button', { class: 'chip-btn', type: 'button', title: 'Estado da sincronização', onclick: openSyncInfo }, els.syncDot, els.syncText);
  els.avatar = h('button', { class: 'avatar', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': 'Conta', onclick: openAccount });
  els.crumbs = h('div', { class: 'crumbs' });
  els.themeBtn = h('button', { class: 'top-ico', type: 'button', onclick: () => { setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); renderThemeButton(); } });
  els.appbar = h('header', { class: 'appbar' },
    iconButton('menu', 'Abrir menu', () => setNav(true), { class: 'btn btn-icon menu-btn', 'aria-controls': 'app-nav' }),
    h('a', { class: 'top-brand', href: '#/', 'aria-label': 'RH 360 by MS — painel principal' }, h('span', { class: 'logo' }, h('img', { src: './icons/rh360-192.png', alt: '' })), h('b', { text: 'RH 360' }), h('span', { text: 'by MS' })),
    els.title, els.crumbs,
    h('div', { class: 'appbar-actions' },
      h('a', { class: 'top-gemini', href: '#/gemini', 'aria-label': 'Assistente Gemini', title: 'Assistente Gemini', html: icon('sparkle', 17, 2) + '<span>Gemini</span>' }),
      h('button', { class: 'top-search', type: 'button', 'aria-label': 'Pesquisar', onclick: openSearch, html: icon('search', 17, 2) + '<span>Pesquisar</span>' }),
      els.syncBtn, els.themeBtn, els.avatar));
  els.eyebrow = h('span', { class: 'eyebrow' });
  els.h1 = h('h1');
  els.lead = h('p');
  els.heroActions = h('div', { class: 'hero-actions' });
  els.hero = h('section', { class: 'hero-title' }, els.eyebrow, els.h1, els.lead, els.heroActions);
  els.page = h('main', { class: 'page', id: 'page', tabindex: '-1' });
  els.dock = h('nav', { class: 'dock', 'aria-label': 'Navegação rápida' },
    dockLink('#/', 'home', 'Início', 'home'),
    dockLink('#/modulo/horario-lojas', 'calendar', 'Horários', 'horario-lojas'),
    dockLink('#/gemini', 'sparkle', 'Gemini', 'gemini'),
    h('button', { type: 'button', 'aria-label': 'Menu', onclick: () => setNav(true), html: icon('grid', 20) + '<span>Menu</span>' }));
  const main = h('div', { class: 'main' }, h('div', { class: 'panel' }, els.hero, els.page));
  root.replaceChildren(h('div', { class: 'shell' }, els.appbar, els.nav, els.scrim, main, els.dock));
  if (!$('#print-root')) document.body.append(h('div', { id: 'print-root', 'aria-hidden': 'true' }));

  new IntersectionObserver(([entry]) => els.appbar.classList.toggle('is-scrolled', !entry.isIntersecting), { rootMargin: '-60px 0px 0px 0px' }).observe(els.h1);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') setNav(false); });
  on('sync', renderSync);
  on('me', () => { renderNav(); renderAvatar(); });
  on('data', d => { if (d.keys?.some(k => k.startsWith('menu|') || k.startsWith('store|'))) renderNav(); if (d.origin === 'load' || d.keys?.some(k => k.startsWith('meta|photo-'))) renderAvatar(); });
  renderAvatar();
  renderThemeButton();
  renderSync(state.sync);
  return els;
}

function dockLink(href, iconName, label, tab) {
  return h('a', { href, dataset: { tab }, 'aria-label': label, html: icon(iconName, 20) + `<span>${label}</span>` });
}
function setNav(open) {
  document.body.classList.toggle('nav-open', open);
  if (open) els.nav.querySelector('.nav-close')?.focus();
}

export function setHeader({ title, eyebrow = '', lead = '', actions = [], compact = false }) {
  els.hero.classList.toggle('is-compact', compact);
  els.crumbs.replaceChildren(h('span', { text: CONFIG.appName }), h('i', { html: icon('chevron', 14, 2) }), h('b', { text: title }));
  els.h1.textContent = title;
  els.title.textContent = title;
  els.eyebrow.textContent = eyebrow;
  els.eyebrow.hidden = !eyebrow;
  els.lead.textContent = lead;
  els.lead.hidden = !lead;
  els.heroActions.replaceChildren(...actions);
  els.heroActions.hidden = !actions.length;
  document.title = title === 'Painel principal' ? CONFIG.appName : title + ' · ' + CONFIG.appName;
}
export const pageEl = () => els.page;

export function setRoute(hash) {
  currentHash = hash;
  setNav(false);
  renderNav();
  const id = hash.startsWith('#/gemini') ? 'gemini' : (hash.split('/')[2] || 'home');
  for (const a of $$('.dock a')) {
    const active = hash === '#/' ? a.dataset.tab === 'home' : a.dataset.tab === id;
    if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}

export function renderNav() {
  if (!els.navScroll) return;
  const hash = currentHash;
  const activeId = hash.startsWith('#/modulo/') ? hash.split('/')[2] : hash.startsWith('#/backoffice') ? 'backoffice' : hash.startsWith('#/gemini') ? 'gemini' : 'home';
  const items = [
    navLink('#/', 'home', 'Painel principal', activeId === 'home', 'blue')
  ];
  for (const cat of CATEGORIES) {
    items.push(h('div', { class: 'nav-label', text: cat.short }));
    for (const m of modulesIn(cat.id)) {
      const link = navLink('#/modulo/' + m.id, m.icon, m.name, m.id === activeId, m.tone);
      if (isLocked(m.id)) link.append(h('span', { class: 'nav-lock', html: icon('lock', 14, 2) }));
      items.push(link);
    }
  }
  items.push(h('div', { class: 'nav-label', text: 'Plataforma' }));
  items.push(navLink('#/gemini', 'sparkle', 'Assistente Gemini', activeId === 'gemini', 'blue'));
  if (isAdmin()) items.push(navLink('#/backoffice', 'settings', 'Backoffice', activeId === 'backoffice', 'violet'));
  if (installPrompt) items.push(h('button', { class: 'nav-link', type: 'button', style: { width: '100%', border: 0, background: 'transparent' }, onclick: async () => { installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null; renderNav(); } },
    h('span', { class: 'ico tone-green', style: { background: 'var(--tb)', color: 'var(--t)' }, html: icon('download', 19) }), 'Instalar RH365'));
  els.navScroll.replaceChildren(...items);
  els.navFoot.replaceChildren(h('span', { text: 'Developed by Délcio Correia' }), h('span', { text: 'v' + CONFIG.version }));
}
function navLink(href, iconName, label, active, tone) {
  return h('a', { class: 'nav-link', href, 'aria-current': active ? 'page' : null, onclick: () => setNav(false) },
    h('span', { class: 'ico tone-' + tone, style: { background: 'var(--tb)', color: 'var(--t)' }, html: icon(iconName, 19) }),
    h('span', { text: label }));
}

// Foto de perfil (opcional): guardada na nuvem em «meta|photo-<conta>»; sem foto, mostra as iniciais.
export function paintAvatar(el, userId, text) {
  const photo = state.meta['photo-' + userId];
  if (typeof photo === 'string' && /^data:image\/(webp|jpeg|png);base64,/.test(photo)) el.replaceChildren(h('img', { src: photo, alt: '' }));
  else el.textContent = text;
  return el;
}
function renderAvatar() {
  const me = state.me?.user || {};
  const name = (me.email || '').split('@')[0].replace(/[._-]+/g, ' ');
  for (const el of [els.avatar, els.userAvatar]) paintAvatar(el, me.id, initials(name));
  els.userName.textContent = name.replace(/(^|\s)\S/g, c => c.toUpperCase()) || 'Conta';
  els.userRole.textContent = ROLES[me.role] || 'Perfil por definir';
}
function renderThemeButton() {
  const dark = document.documentElement.dataset.theme === 'dark';
  els.themeBtn.innerHTML = icon(dark ? 'sun' : 'moon', 18, 1.9);
  els.themeBtn.setAttribute('aria-label', dark ? 'Mudar para tema claro' : 'Mudar para tema escuro');
}

// Pesquisa rápida: só navegação (módulos, lojas e colaboradores); não altera dados.
function openSearch() {
  const results = h('div', { class: 'list search-results' });
  let dialog;
  const entries = [
    ...CATEGORIES.flatMap(c => modulesIn(c.id)).map(m => [m.name, 'Módulo', '#/modulo/' + m.id, m.icon]),
    ...storesView().map(s => [s.name, 'Horário da loja · ' + s.city, '#/modulo/horario-lojas/loja/' + encodeURIComponent(s.id), 'store']),
    ...employeesSorted().map(e => [e.name, 'Horário do colaborador', '#/modulo/horario-colaborador/pessoa/' + encodeURIComponent(e.id), 'user'])
  ];
  const draw = q => {
    const found = entries.filter(([name]) => normalize(name).includes(normalize(q))).slice(0, q ? 12 : MODULES.length);
    results.replaceChildren(...found.length ? found.map(([name, sub, href, ic]) => h('a', { class: 'list-item', href, onclick: () => dialog?.close() },
      h('span', { html: icon(ic, 18), style: { display: 'contents' } }), h('span', { class: 'li-text' }, h('strong', { text: name }), h('span', { text: sub })))) : [h('div', { class: 'empty', text: 'Nada encontrado.' })]);
  };
  const input = h('input', { class: 'input', type: 'search', autocomplete: 'off', placeholder: 'Módulo, loja ou colaborador', 'aria-label': 'Pesquisar', oninput: () => draw(input.value) });
  draw('');
  dialog = sheet({ title: 'Pesquisar', content: [h('label', { class: 'search' }, h('span', { html: icon('search', 19), style: { display: 'contents' } }), input), results], actions: [{ label: 'Fechar', close: true }] });
  input.focus();
}

function renderSync(s) {
  if (!els.syncDot) return;
  const pending = pendingCount();
  let label = 'Sincronizado', dot = 'ok';
  if (s.status === 'busy') { label = 'A sincronizar…'; dot = 'busy'; }
  else if (s.status === 'offline' || !navigator.onLine) { label = pending ? `Offline · ${pending} por enviar` : 'Offline'; dot = 'offline'; }
  else if (s.status === 'error') { label = 'Erro de sincronização'; dot = 'error'; }
  else if (s.status === 'conflict') { label = 'Conflito por resolver'; dot = 'error'; }
  else if (pending) { label = `${pending} por enviar`; dot = 'busy'; }
  else if (s.status === 'idle') { label = 'A verificar…'; dot = 'idle'; }
  els.syncDot.dataset.state = dot;
  els.syncText.textContent = label;
  els.syncBtn.title = s.message || label;
}

function openSyncInfo() {
  const s = state.sync;
  const rows = [
    ['Estado', els.syncText.textContent],
    ['Alterações por enviar', String(pendingCount())],
    ['Última sincronização', s.lastSync ? s.lastSync.toLocaleTimeString('pt-PT') : '—'],
    ['Ligação', navigator.onLine ? 'Online' : 'Offline']
  ];
  sheet({
    title: 'Sincronização',
    subtitle: 'Os dados operacionais ficam guardados neste dispositivo e são enviados automaticamente. Os dados RH só existem online.',
    content: [h('div', { class: 'summary-list' }, rows.map(([k, v]) => h('div', { class: 'summary-row' }, h('span', { text: k }), h('strong', { text: v })))),
      s.message && s.status === 'error' ? h('div', { class: 'notice danger', text: s.message }) : null],
    actions: [{ label: 'Fechar', close: true }, { label: 'Sincronizar agora', kind: 'primary', icon: 'sync', onClick: async (_, sh) => { sh.busy(true); await syncNow(); sh.close(); toast('Sincronização concluída.'); } }]
  });
}

function openAccount() {
  const me = state.me?.user || {};
  const pref = localStorage.getItem(THEME_KEY) || 'system';
  const themeBtn = (value, label, iconName) => h('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(pref === value), onclick: () => { setTheme(value); renderThemeButton(); } },
    h('span', { html: icon(iconName, 20), style: { display: 'contents' } }), label, pref === value ? h('span', { html: icon('check', 18, 2.4), style: { marginLeft: 'auto', color: 'var(--primary)', display: 'flex' } }) : null);
  popover(els.avatar, [
    h('div', { class: 'popover-head' }, paintAvatar(h('span', { class: 'avatar lg' }), me.id, els.avatar.textContent),
      h('div', {}, h('strong', { text: me.email || 'Sem sessão' }), h('small', { text: ROLES[me.role] || 'Perfil por definir' }))),
    h('hr'),
    themeBtn('system', 'Tema automático', 'layout'), themeBtn('light', 'Tema claro', 'sun'), themeBtn('dark', 'Tema escuro', 'moon'),
    h('hr'),
    isAdmin() ? h('a', { href: '#/backoffice', html: icon('settings', 20) + '<span>Backoffice</span>' }) : null,
    h('button', { type: 'button', onclick: syncNow, html: icon('sync', 20) + '<span>Sincronizar agora</span>' }),
    me.id ? h('button', { type: 'button', onclick: () => openPhotoSheet(me.id, me.email), html: icon('user', 20) + '<span>Foto de perfil</span>' }) : null,
    h('button', { type: 'button', onclick: openPasswordSheet, html: icon('key', 20) + '<span>Alterar palavra-passe</span>' }),
    h('button', { type: 'button', onclick: confirmSignOut, html: icon('logout', 20) + '<span>Terminar sessão</span>' })
  ]);
}

async function compressAvatar(file) {
  if (!file || !/^image\/(png|jpeg|webp)$/i.test(file.type)) {
    throw new Error('Escolhe uma imagem PNG, JPEG ou WebP.');
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Não foi possível ler a imagem selecionada.'));
      el.src = url;
    });
    const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
    const sx = Math.floor(((img.naturalWidth || img.width) - side) / 2);
    const sy = Math.floor(((img.naturalHeight || img.height) - side) / 2);
    const canvas = document.createElement('canvas');
    for (const [size, mime, quality] of [[160, 'image/webp', 0.82], [160, 'image/jpeg', 0.82], [128, 'image/jpeg', 0.7]]) {
      canvas.width = size; canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
      const dataUrl = canvas.toDataURL(mime, quality);
      if (/^data:image\/(webp|jpeg|png);base64,/.test(dataUrl) && dataUrl.length <= 55000) return dataUrl;
    }
    throw new Error('A imagem é demasiado grande mesmo após compressão. Tenta outra foto.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function openPhotoSheet(userId, email = '', onChanged) {
  if (!userId) return;
  const fallback = initials((email || '').split('@')[0].replace(/[._-]+/g, ' '));
  let selected = state.meta['photo-' + userId] || '';
  const hasInitial = Boolean(selected);
  const preview = h('span', { class: 'avatar', 'aria-hidden': 'true' });
  const paint = () => {
    if (selected) preview.replaceChildren(h('img', { src: selected, alt: '' }));
    else preview.textContent = fallback;
  };
  paint();
  const input = h('input', { class: 'input', type: 'file', accept: 'image/png,image/jpeg,image/webp' });
  let api = null;
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    api?.feedback('A preparar a imagem…', 'saving');
    try {
      selected = await compressAvatar(file);
      paint();
      api?.feedback('');
    } catch (error) {
      api?.feedback(error.message);
    }
  });
  api = sheet({
    title: 'Foto de perfil',
    subtitle: email || 'Mostrada no avatar da conta em todos os dispositivos.',
    form: true,
    content: [
      h('div', { class: 'photo-preview' }, preview, h('div', {}, h('strong', { text: 'Avatar da conta' }), h('div', { class: 'muted', style: { fontSize: '13px' }, text: 'Recortada automaticamente em quadrado (WebP/JPEG até 55 KB).' }))),
      field('Escolher imagem (PNG, JPEG ou WebP)', input)
    ],
    actions: [
      { label: 'Remover foto', kind: 'danger', icon: 'trash', hidden: !hasInitial, onClick: (_, s) => {
        remove('meta|photo-' + userId);
        renderAvatar();
        onChanged?.();
        s.close();
        toast('Foto de perfil removida.');
      } },
      'spacer',
      { label: 'Cancelar', close: true },
      { label: 'Guardar', kind: 'primary', submit: true, onClick: (e, s) => {
        e.preventDefault();
        if (!selected) return s.feedback('Escolhe primeiro uma imagem.');
        put('meta|photo-' + userId, selected);
        renderAvatar();
        onChanged?.();
        s.close();
        toast('Foto de perfil atualizada.');
      } }
    ]
  });
}

function openPasswordSheet() {
  const a = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', minlength: '12', required: true });
  const b = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', minlength: '12', required: true });
  sheet({
    title: 'Alterar palavra-passe', subtitle: 'Usa pelo menos 12 caracteres.', form: true,
    content: [field('Nova palavra-passe', a), field('Repetir nova palavra-passe', b)],
    actions: [{ label: 'Cancelar', close: true }, { label: 'Guardar', kind: 'primary', submit: true, onClick: async (e, s) => {
      e.preventDefault();
      if (a.value.length < 12) return s.feedback('A palavra-passe deve ter pelo menos 12 caracteres.');
      if (a.value !== b.value) return s.feedback('As palavras-passe não coincidem.');
      s.busy(true); s.feedback('A guardar…', 'saving');
      try { await changePassword(a.value); s.close(); toast('Palavra-passe alterada.'); }
      catch (error) { s.feedback(error.message); s.busy(false); }
    } }]
  });
}

async function confirmSignOut() {
  const pending = pendingCount();
  const message = pending ? `Existem ${pending} alterações ainda não enviadas. Ao terminar a sessão neste dispositivo serão perdidas. Continuar?` : 'Terminar a sessão neste dispositivo?';
  const { confirmSheet } = await import('../core/dom.js');
  if (!await confirmSheet({ title: 'Terminar sessão', message, confirm: 'Terminar sessão', danger: pending > 0 })) return;
  stopSync();
  await clearLocal();
  await signOut();
  location.hash = '#/';
  location.reload();
}

export function protectedPanel(locked) {
  return h('div', { class: 'card' },
    h('div', { class: 'empty' },
      h('span', { class: 'icon-tile lg tone-violet', html: icon(locked ? 'lock' : 'shield') }),
      h('strong', { text: locked ? 'Acesso reservado — Recursos Humanos' : 'Módulo RH disponível apenas online' }),
      h('span', { text: locked ? 'Pede acesso a este módulo ao administrador da RH 360 by MS. O acesso é validado no servidor.' : 'Para consultar ou alterar registos de RH, liga o dispositivo à internet. Os dados RH não ficam guardados offline.' })));
}
export { button };
