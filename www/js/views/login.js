// Ecrãs fora da aplicação: entrada, primeira configuração, conta pendente e configuração em falta.
import { h, field, button } from '../core/dom.js';
import { signIn, signOut, fn, rpc } from '../core/api.js';
import { CONFIG } from '../config.js';

function authCard(title, text, ...body) {
  return h('div', { class: 'auth' },
    h('div', { class: 'auth-card' },
      h('div', { class: 'brand' }, h('img', { src: './icons/icon.svg', alt: '' }),
        h('div', {}, h('strong', { text: 'Miriam 360' }), h('div', { class: 'muted', style: { fontSize: '13px' }, text: 'Lojas & Pessoas' }))),
      h('div', {}, h('h1', { text: title }), text ? h('p', { text }) : null),
      ...body,
      h('div', { class: 'auth-foot', text: 'Miriam 360 · v' + CONFIG.version })));
}

export function renderNotConfigured(root) {
  root.replaceChildren(authCard('Configuração em falta',
    'Esta instalação ainda não está ligada ao servidor. Preenche o endereço e a chave pública do Supabase em js/config.js e volta a publicar.'));
}

export async function renderLogin(root, onSignedIn) {
  let needsSetup = false;
  try { needsSetup = (await rpc('miriam_needs_setup', {}, { anon: true })) === true; } catch { /* offline: mostra entrada normal */ }
  const email = h('input', { class: 'input', type: 'email', autocomplete: 'username', required: true, inputmode: 'email' });
  const password = h('input', { class: 'input', type: 'password', autocomplete: needsSetup ? 'new-password' : 'current-password', required: true, minlength: needsSetup ? '12' : null });
  const repeat = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', required: true, minlength: '12' });
  const feedback = h('p', { class: 'form-feedback', role: 'alert', hidden: true });
  const submit = button(needsSetup ? 'Criar administrador' : 'Entrar', { kind: 'primary', type: 'submit', attrs: { class: 'btn btn-primary btn-block' } });
  const say = (msg, kind = 'error') => { feedback.textContent = msg; feedback.dataset.kind = kind; feedback.hidden = !msg; };
  const form = h('form', { style: { display: 'grid', gap: '14px' }, novalidate: true },
    field('Email', email), field('Palavra-passe', password), needsSetup ? field('Repetir palavra-passe', repeat) : null, feedback, submit);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (!email.value.trim() || !password.value) return say('Preenche o email e a palavra-passe.');
    if (needsSetup) {
      if (password.value.length < 12) return say('A palavra-passe deve ter pelo menos 12 caracteres.');
      if (password.value !== repeat.value) return say('As palavras-passe não coincidem.');
    }
    submit.disabled = true;
    say(needsSetup ? 'A criar a conta de administrador…' : 'A entrar…', 'saving');
    try {
      if (needsSetup) await fn('miriam-admin', { action: 'bootstrap', email: email.value, password: password.value }, { anon: true });
      await signIn(email.value, password.value);
      password.value = ''; repeat.value = '';
      onSignedIn();
    } catch (error) {
      say(error.message || 'Não foi possível entrar.');
      submit.disabled = false;
    }
  });
  root.replaceChildren(needsSetup
    ? authCard('Primeira configuração', 'Ainda não existe nenhuma conta. Cria agora a conta de administrador da Miriam 360 (mínimo 12 caracteres).', form)
    : authCard('Iniciar sessão', 'Entra com a tua conta Miriam 360.', form));
  email.focus();
}

export function renderPending(root, me, onRetry) {
  root.replaceChildren(authCard('Conta a aguardar ativação',
    `A conta ${me?.user?.email || ''} foi criada, mas ainda não foi ativada por um administrador. Assim que for ativada, poderás entrar.`,
    h('div', { style: { display: 'grid', gap: '10px' } },
      button('Verificar novamente', { kind: 'primary', icon: 'sync', onClick: onRetry, attrs: { class: 'btn btn-primary btn-block' } }),
      button('Terminar sessão', { onClick: async () => { await signOut(); location.reload(); }, attrs: { class: 'btn btn-block' } }))));
}
