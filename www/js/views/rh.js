// Acesso aos módulos RH: validação de permissões, ligação e carregamento (só em memória).
import { h } from '../core/dom.js';
import { state, loadRh, canAccess } from '../core/store.js';
import { pageEl, protectedPanel, button } from '../ui/shell.js';
import { loading } from './common.js';

// Devolve true quando os dados RH estão prontos; caso contrário mostra o estado e volta a chamar redraw().
export function rhReady(moduleId, redraw) {
  if (!canAccess(moduleId)) { pageEl().replaceChildren(protectedPanel(true)); return false; }
  if (!navigator.onLine) { pageEl().replaceChildren(protectedPanel(false)); return false; }
  if (state.rhLoadedAt && Date.now() - state.rhLoadedAt < 60000) return true;
  if (!state.rhLoadedAt) pageEl().replaceChildren(loading('A obter dados de RH da nuvem…'));
  else { refreshQuietly(); return true; }
  loadRh().then(redraw, error => {
    pageEl().replaceChildren(h('div', { class: 'card' }, h('div', { class: 'empty' },
      h('strong', { text: error.status === 403 || /42501|reservad/i.test(error.message) ? 'Acesso reservado — Recursos Humanos' : 'Não foi possível obter os dados de RH' }),
      h('span', { text: error.message }),
      button('Tentar novamente', { kind: 'primary', icon: 'sync', onClick: () => rhReady(moduleId, redraw) }))));
  });
  return false;
}

let quiet = null;
function refreshQuietly() {
  if (!quiet) quiet = loadRh().catch(() => false).finally(() => { quiet = null; });
}
