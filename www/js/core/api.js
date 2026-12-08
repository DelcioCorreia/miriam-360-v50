// Cliente Supabase mínimo (Auth + RPC + Edge Functions) sem dependências.
import { CONFIG } from '../config.js';

const SESSION_KEY = 'miriam360.session';
const base = CONFIG.supabaseUrl.replace(/\/+$/, '');
const listeners = new Set();
let session = readSession();
let refreshing = null;

export class ApiError extends Error {
  constructor(message, status = 0, details = {}) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

function readSession() {
  try {
    const value = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    return value && value.access_token && value.refresh_token ? value : null;
  } catch { return null; }
}
function writeSession(value) {
  session = value;
  try {
    if (value) localStorage.setItem(SESSION_KEY, JSON.stringify(value));
    else localStorage.removeItem(SESSION_KEY);
  } catch { /* armazenamento indisponível */ }
  for (const fn of listeners) fn(session);
}
function storeTokens(data) {
  writeSession({
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: data.expires_at || Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
    user: { id: data.user?.id, email: data.user?.email }
  });
}

// Várias janelas/separadores partilham a mesma sessão: quando outra janela renova ou termina a sessão,
// esta adota logo o novo estado (evita reutilizar um código de renovação já gasto, que o servidor trata
// como suspeito e responde terminando a sessão em todas as janelas).
const sameTokens = (a, b) => (a?.refresh_token || null) === (b?.refresh_token || null);
function adoptStored() {
  const stored = readSession();
  if (sameTokens(stored, session)) return false;
  session = stored;
  for (const fn of listeners) fn(session);
  return true;
}
try { window.addEventListener('storage', e => { if (e.key === SESSION_KEY || e.key === null) adoptStored(); }); } catch { /* sem janela */ }

export const isConfigured = () => !/YOUR-PROJECT|YOUR-PUBLISHABLE/.test(CONFIG.supabaseUrl + CONFIG.supabaseKey);
export const getSession = () => session;
export const onSessionChange = fn => { listeners.add(fn); return () => listeners.delete(fn); };

async function request(path, { method = 'POST', body, auth = true, headers = {} } = {}) {
  if (!navigator.onLine) throw new ApiError('Sem ligação à internet.', 0, { offline: true });
  const token = auth ? await accessToken() : null;
  let response;
  try {
    response = await fetch(base + path, {
      method,
      headers: {
        apikey: CONFIG.supabaseKey,
        // As chaves publicáveis (sb_publishable_…) não são JWT: só se envia Authorization com sessão.
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...headers
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store'
    });
  } catch {
    throw new ApiError('Não foi possível contactar o servidor.', 0, { offline: true });
  }
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) {
    const message = data?.msg || data?.message || data?.error_description || data?.error || 'Erro ' + response.status;
    throw new ApiError(translate(message), response.status, data || {});
  }
  return data;
}

function translate(message) {
  const text = String(message);
  if (/Invalid login credentials/i.test(text)) return 'Email ou palavra-passe incorretos.';
  if (/Email not confirmed/i.test(text)) return 'O email ainda não foi confirmado.';
  if (/JWT expired/i.test(text)) return 'A sessão expirou. Inicia sessão novamente.';
  if (/rate limit/i.test(text)) return 'Demasiadas tentativas. Aguarda um pouco e tenta de novo.';
  if (/Password should be/i.test(text)) return 'A palavra-passe não cumpre os requisitos mínimos.';
  return text;
}

const expiresSoon = s => !s || s.expires_at * 1000 - Date.now() < 60_000;

async function accessToken() {
  adoptStored();
  if (!session) return null;
  if (expiresSoon(session)) await refresh();
  return session?.access_token || null;
}

// Só uma janela renova de cada vez (Web Locks); as outras esperam e usam o resultado.
const withRefreshLock = job => (navigator.locks?.request ? navigator.locks.request('miriam360-refresh', job) : job());

export async function refresh({ force = false } = {}) {
  if (!session?.refresh_token) return null;
  if (!refreshing) {
    const used = session.refresh_token;
    refreshing = withRefreshLock(async () => {
      try {
        // Outra janela pode ter renovado enquanto esperávamos: usar essa sessão.
        adoptStored();
        if (!session) return;
        if (session.refresh_token !== used && !expiresSoon(session)) return;
        if (!force && !expiresSoon(session)) return;
        const data = await request('/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: session.refresh_token }, auth: false });
        storeTokens(data);
      } catch (error) {
        if (error.status === 400 || error.status === 401) {
          // Só termina a sessão se nenhuma outra janela tiver entretanto obtido uma válida.
          if (!adoptStored() || expiresSoon(session)) writeSession(null);
        } else throw error;
      }
    }).finally(() => { refreshing = null; });
  }
  await refreshing;
  return session;
}

export async function signIn(email, password) {
  const data = await request('/auth/v1/token?grant_type=password', { body: { email: email.trim().toLowerCase(), password }, auth: false });
  storeTokens(data);
  return session;
}

export async function signOut() {
  try { if (session && navigator.onLine) await request('/auth/v1/logout', { body: {} }); } catch { /* sessão já inválida */ }
  writeSession(null);
}

export async function changePassword(password) {
  return request('/auth/v1/user', { method: 'PUT', body: { password } });
}

export async function rpc(name, args = {}, { anon = false } = {}) {
  try {
    return await request('/rest/v1/rpc/' + name, { body: args, auth: !anon });
  } catch (error) {
    if (error.status === 401 && !anon && session) {
      await refresh({ force: true });
      if (session) return request('/rest/v1/rpc/' + name, { body: args });
    }
    throw error;
  }
}

export async function fn(name, body, { anon = false } = {}) {
  return request('/functions/v1/' + name, { body, auth: !anon });
}
