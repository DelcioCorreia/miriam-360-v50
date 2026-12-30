// Servidor local de testes: serve www/ e imita Auth/RPC/Functions do Supabase em memória (sem dados reais).
// Uso: node tools/mock-server.mjs www 5360
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';

const root = process.argv[2] || 'www';
const port = Number(process.argv[3] || 5360);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json'
};

// Lê versão e anos diretamente de www/js/config.js para nunca ficar dessincronizado.
let appVersion = '50.0.40';
let appYears = '[2027, 2028, 2029, 2030]';
try {
  const cfg = readFileSync(join(root, 'js', 'config.js'), 'utf8');
  appVersion = cfg.match(/version:\s*'([^']+)'/)?.[1] || appVersion;
  appYears = cfg.match(/years:\s*(\[[^\]]+\])/)?.[1] || appYears;
} catch { /* usa valores por omissão */ }

const users = new Map(); // email → { id, email, password, role, active }
const records = new Map(); // kind|id → { kind, id, value, deleted, revision, seq }
let seq = 0;
const RH = ['salarios', 'ferias', 'contratos', 'recrutamento', 'pedidos'];
const tokenUser = new Map();

const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
const body = req => new Promise(r => { let d = ''; req.on('data', c => d += c); req.on('end', () => { try { r(d ? JSON.parse(d) : {}); } catch { r({}); } }); });
const issue = u => { const t = 'tok-' + Math.random().toString(36).slice(2); tokenUser.set(t, u.email); return { access_token: t, refresh_token: 'ref-' + t, expires_in: 3600, user: { id: u.id, email: u.email } }; };
const caller = req => { const t = (req.headers.authorization || '').replace(/^Bearer\s+/i, ''); const e = tokenUser.get(t); return e ? users.get(e) : null; };

function canRead(kind, role) {
  if (!role) return false;
  if (kind === 'operational') return true;
  if (kind === 'salarios' || kind === 'contratos') return role === 'admin' || role === 'rh-admin';
  if (kind === 'ferias') return true;
  if (kind === 'recrutamento' || kind === 'pedidos') return role === 'admin' || role === 'rh-admin' || role === 'rh-gestor';
  return false;
}

function modules(role, active) {
  const rh = active && (role === 'admin' || role === 'rh-admin');
  const gestor = active && (rh || role === 'rh-gestor');
  return {
    'vencimentos-colaboradores': rh,
    'vencimentos-totais': rh,
    'mapa-ferias': Boolean(active && role),
    'contratos': rh,
    'recrutamento': gestor,
    'pedidos-trocas-outros': gestor
  };
}

function workDates(key, value) {
  if (!key?.startsWith('data|') || value == null) return [];
  const [, sub, ...rest] = key.split('|');
  const bits = rest.join('|').split('::');
  if (sub === 'shifts') return value?.type === 'Trabalho' && /^\d{4}-\d{2}-\d{2}$/.test(bits[2] || '') ? [{ employeeId: bits[1], date: bits[2] }] : [];
  if (sub === 'slotAssignments' && typeof value === 'string' && value) {
    const month = bits.length === 3 ? bits[0] : bits.length === 4 ? bits[1] : '';
    const day = bits.length === 3 ? bits[1] : bits.length === 4 ? bits[2] : '';
    return /^\d{4}-\d{2}$/.test(month) && /^\d{1,2}$/.test(day) ? [{ employeeId: value, date: month + '-' + day.padStart(2, '0') }] : [];
  }
  if (sub === 'eventDays' && typeof value === 'object') {
    const date = bits.at(-1) || '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
    return (Array.isArray(value.employeeIds) ? value.employeeIds : []).filter(Boolean).map(employeeId => ({ employeeId, date }));
  }
  return [];
}

function approvedLeave() {
  return [...records.values()]
    .filter(r => r.kind === 'ferias' && !r.deleted && r.value?.kind === 'Férias' && r.value?.status === 'Aprovado' && r.value?.employeeId && r.value?.start && r.value?.end)
    .map(r => ({ employeeId: r.value.employeeId, start: r.value.start, end: r.value.end }));
}

async function rpc(name, args, u, res) {
  if (name === 'miriam_needs_setup') return json(res, 200, users.size === 0);
  if (!u) return json(res, 401, { message: 'JWT expired' });
  if (name === 'miriam_me') {
    return json(res, 200, {
      user: { id: u.id, email: u.email, role: u.role, active: u.active },
      modules: modules(u.role, u.active),
      backoffice: u.role === 'admin' && u.active
    });
  }
  if (!u.active) return json(res, 403, { message: 'Sessão sem acesso ativo.' });

  switch (name) {
    case 'miriam_clock': return json(res, 200, seq);
    case 'miriam_approved_leave': return json(res, 200, approvedLeave());
    case 'miriam_pull': {
      const rh = args.p_scope === 'rh';
      const rows = [...records.values()]
        .filter(r => (rh ? RH.includes(r.kind) : r.kind === 'operational') && canRead(r.kind, u.role) && r.seq > (args.p_since || 0))
        .sort((a, b) => a.seq - b.seq)
        .slice(0, args.p_limit || 1000);
      return json(res, 200, rows);
    }
    case 'miriam_push': {
      const conflicts = [];
      for (const c of args.p_changes || []) {
        if (c.kind === 'operational') {
          if ((c.id.startsWith('menu|') || c.id.startsWith('store|')) && u.role !== 'admin') {
            return json(res, 403, { message: 'A edição de menus e lojas requer acesso ao backoffice.' });
          }
          if (c.id.startsWith('meta|')) {
            if (c.id.startsWith('meta|photo-')) {
              const target = c.id.slice(11);
              if (u.role !== 'admin' && target !== u.id) {
                return json(res, 403, { message: 'Só podes alterar a tua própria foto de perfil.' });
              }
              if (!c.deleted && (typeof c.value !== 'string' || c.value.length > 60000 || !/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(c.value))) {
                return json(res, 400, { message: 'Foto de perfil inválida ou demasiado grande (máximo 60 KB, WebP/JPEG/PNG).' });
              }
            } else if (u.role !== 'admin') {
              return json(res, 403, { message: 'A edição de metadados requer perfil de administrador.' });
            }
          }
        } else {
          if (!canRead(c.kind, u.role)) return json(res, 403, { message: 'Acesso RH negado.' });
          if (u.role === 'operador' && c.kind === 'ferias' && (records.has(c.kind + '|' + c.id) || c.deleted || c.value?.status !== 'Planeado')) {
            return json(res, 403, { message: 'O perfil Operador só pode criar pedidos de férias no estado «Planeado».' });
          }
        }
        const cur = records.get(c.kind + '|' + c.id);
        if ((cur?.revision || 0) !== (c.baseRevision || 0)) {
          conflicts.push({ kind: c.kind, id: c.id, serverRevision: cur?.revision || 0 });
        }
      }
      if (conflicts.length) return json(res, 200, { ok: false, error: 'conflict', conflicts });

      const leaves = approvedLeave();
      for (const c of args.p_changes || []) {
        if (c.kind !== 'operational' || c.deleted) continue;
        for (const w of workDates(c.id, c.value)) {
          if (leaves.some(l => l.employeeId === w.employeeId && l.start <= w.date && w.date <= l.end)) {
            return json(res, 200, {
              ok: false, error: 'leave',
              message: 'Este colaborador tem férias aprovadas nessa data.',
              employeeId: w.employeeId, date: w.date
            });
          }
        }
      }

      const saved = [];
      for (const c of args.p_changes || []) {
        const k = c.kind + '|' + c.id, cur = records.get(k);
        const row = { kind: c.kind, id: c.id, value: c.deleted ? null : c.value, deleted: Boolean(c.deleted), revision: (cur?.revision || 0) + 1, seq: ++seq };
        records.set(k, row);
        saved.push({ kind: c.kind, id: c.id, revision: row.revision });
      }
      return json(res, 200, { ok: true, saved });
    }
    case 'miriam_admin_users':
      if (u.role !== 'admin') return json(res, 403, { message: 'A gestão de acessos requer perfil de administrador.' });
      return json(res, 200, [...users.values()].map(x => ({ id: x.id, email: x.email, role: x.role, active: x.active, createdAt: new Date().toISOString(), lastSignIn: new Date().toISOString() })));
    case 'miriam_admin_update_user': {
      if (u.role !== 'admin') return json(res, 403, { message: 'A gestão de acessos requer perfil de administrador.' });
      const t = [...users.values()].find(x => x.id === args.p_user);
      if (!t) return json(res, 404, { message: 'Conta não encontrada.' });
      if (t.active && t.role === 'admin' && (!args.p_active || args.p_role !== 'admin')
        && ![...users.values()].some(x => x.active && x.role === 'admin' && x.id !== t.id)) {
        return json(res, 400, { message: 'É necessário manter pelo menos um administrador ativo.' });
      }
      Object.assign(t, { role: args.p_role, active: args.p_active });
      return json(res, 200, { ok: true });
    }
  }
  return json(res, 404, { message: 'RPC desconhecida: ' + name });
}

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  if (url.pathname.startsWith('/auth/v1/token')) {
    const b = await body(req), grant = url.searchParams.get('grant_type');
    if (grant === 'password') {
      const u = users.get(String(b.email || '').trim().toLowerCase());
      if (!u || u.password !== b.password) return json(res, 400, { error_description: 'Invalid login credentials' });
      return json(res, 200, issue(u));
    }
    const old = String(b.refresh_token).replace('ref-', '');
    const e = tokenUser.get(old);
    if (!e) return json(res, 400, { error_description: 'Invalid Refresh Token: Already Used' });
    if (globalThis.usedRefresh?.has(old)) {
      for (const [t, m] of tokenUser) if (m === e) tokenUser.delete(t);
      globalThis.refreshReuse = (globalThis.refreshReuse || 0) + 1;
      return json(res, 400, { error_description: 'Invalid Refresh Token: Already Used' });
    }
    (globalThis.usedRefresh ||= new Set()).add(old);
    globalThis.refreshCount = (globalThis.refreshCount || 0) + 1;
    return json(res, 200, issue(users.get(e)));
  }
  if (url.pathname === '/auth/v1/logout') return json(res, 204, {});
  if (url.pathname === '/__stats') return json(res, 200, { refreshes: globalThis.refreshCount || 0, reuse: globalThis.refreshReuse || 0 });
  if (url.pathname === '/auth/v1/user') {
    const u = caller(req), b = await body(req);
    if (!u) return json(res, 401, { message: 'JWT expired' });
    if (typeof b.password === 'string' && b.password.length >= 12) u.password = b.password;
    return json(res, 200, {});
  }
  if (url.pathname.startsWith('/rest/v1/rpc/')) return rpc(url.pathname.slice(13), await body(req), caller(req), res);
  if (url.pathname === '/functions/v1/miriam-admin') {
    const b = await body(req);
    if (b.action === 'bootstrap') {
      if (users.size) return json(res, 409, { error: 'O projeto já tem um administrador. Inicia sessão.' });
      const email = String(b.email || '').trim().toLowerCase();
      users.set(email, { id: crypto.randomUUID(), email, password: b.password, role: 'admin', active: true });
      return json(res, 201, {});
    }
    const actor = caller(req);
    if (!actor || !actor.active || actor.role !== 'admin') {
      return json(res, 403, { error: 'Esta operação requer uma conta de administrador ativa.' });
    }
    if (b.action === 'create') {
      const email = String(b.email || '').trim().toLowerCase();
      if (users.has(email)) return json(res, 409, { error: 'Este email já tem uma conta.' });
      const id = crypto.randomUUID();
      users.set(email, { id, email, password: b.password, role: b.role || 'operador', active: true });
      return json(res, 201, { user: { id, email, role: b.role || 'operador', active: true } });
    }
    if (b.action === 'set-password') {
      const t = [...users.values()].find(x => x.id === b.userId);
      if (!t) return json(res, 404, { error: 'Conta não encontrada.' });
      t.password = b.password;
      return json(res, 200, { ok: true });
    }
    return json(res, 404, { error: 'Ação desconhecida.' });
  }
  if (url.pathname === '/functions/v1/miriam-gemini') {
    const actor = caller(req);
    if (!actor || !actor.active) return json(res, 401, { error: 'Inicia sessão com uma conta ativa para usar o Gemini.' });
    const b = await body(req);
    const msgs = Array.isArray(b.messages) ? b.messages.filter(m => m && (m.role === 'user' || m.role === 'model') && typeof m.text === 'string' && m.text.trim()) : [];
    if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return json(res, 400, { error: 'Escreve uma mensagem para o Gemini.' });
    const last = msgs[msgs.length - 1].text.trim();
    const hasCtx = typeof b.context === 'string' && b.context.trim().length > 0;
    return json(res, 200, {
      model: 'gemini-2.5-flash (simulado)',
      reply: `Resposta simulada em ambiente local para: **${last}**.\n\n- Contexto operacional recebido: ${hasCtx ? 'Sim' : 'Não'}\n- Em produção, esta conversa é processada pela Edge Function \`miriam-gemini\` com a chave \`GEMINI_API_KEY\` guardada no Supabase.`
    });
  }
  // Ficheiros estáticos (config.js substituído para apontar para este servidor).
  if (url.pathname === '/js/config.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(`export const CONFIG = Object.freeze({ supabaseUrl: 'http://localhost:${port}', supabaseKey: 'local-test-key', appName: 'Miriam 360', version: '${appVersion}', years: ${appYears}, pollMs: 15000 });`);
  }
  const path = normalize(join(root, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)));
  if (!path.startsWith(normalize(root))) { res.writeHead(403); return res.end(); }
  try {
    const data = await readFile(path);
    res.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  } catch {
    res.writeHead(404); res.end('404');
  }
}).listen(port, 'localhost', () => console.log('Miriam 360 (teste) em http://localhost:' + port));
