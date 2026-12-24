// Servidor local de testes: serve www/ e imita Auth/RPC/Functions do Supabase em memória (sem dados reais).
// Uso: node tools/mock-server.mjs www 5360
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';

const root = process.argv[2];
const port = Number(process.argv[3] || 5360);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

const users = new Map(); // email → { id, email, password, role, active }
const records = new Map(); // kind|id → { kind, id, value, deleted, revision, seq }
let seq = 0;
const RH = ['salarios', 'ferias', 'contratos', 'recrutamento', 'pedidos'];
const tokenUser = new Map();

const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
const body = req => new Promise(r => { let d = ''; req.on('data', c => d += c); req.on('end', () => { try { r(d ? JSON.parse(d) : {}); } catch { r({}); } }); });
const issue = u => { const t = 'tok-' + Math.random().toString(36).slice(2); tokenUser.set(t, u.email); return { access_token: t, refresh_token: 'ref-' + t, expires_in: 3600, user: { id: u.id, email: u.email } }; };
const caller = req => { const t = (req.headers.authorization || '').replace('Bearer ', ''); const e = tokenUser.get(t); return e ? users.get(e) : null; };

function modules(role) {
  const rh = role === 'admin' || role === 'rh-admin';
  const gestor = rh || role === 'rh-gestor';
  return { 'vencimentos-colaboradores': rh, 'vencimentos-totais': rh, 'mapa-ferias': !!role, 'contratos': rh, 'recrutamento': gestor, 'pedidos-trocas-outros': gestor };
}

async function rpc(name, args, u, res) {
  if (name === 'miriam_needs_setup') return json(res, 200, users.size === 0);
  if (!u) return json(res, 401, { message: 'JWT expired' });
  switch (name) {
    case 'miriam_me': return json(res, 200, { user: { id: u.id, email: u.email, role: u.role, active: u.active }, modules: modules(u.role), backoffice: u.role === 'admin' && u.active });
    case 'miriam_clock': return json(res, 200, seq);
    case 'miriam_approved_leave': return json(res, 200, [...records.values()].filter(r => r.kind === 'ferias' && !r.deleted && r.value?.kind === 'Férias' && r.value?.status === 'Aprovado' && r.value?.employeeId).map(r => ({ employeeId: r.value.employeeId, start: r.value.start, end: r.value.end })));
    case 'miriam_pull': {
      const rh = args.p_scope === 'rh';
      const rows = [...records.values()].filter(r => (rh ? RH.includes(r.kind) : r.kind === 'operational') && r.seq > (args.p_since || 0)).sort((a, b) => a.seq - b.seq).slice(0, args.p_limit || 1000);
      return json(res, 200, rows);
    }
    case 'miriam_push': {
      const conflicts = [];
      if (u.role === 'operador') for (const c of args.p_changes) if (c.kind === 'ferias' && (records.has(c.kind + '|' + c.id) || c.deleted || c.value?.status !== 'Planeado')) return json(res, 403, { message: 'O perfil Operador só pode criar pedidos de férias.' });
      for (const c of args.p_changes) { const cur = records.get(c.kind + '|' + c.id); if ((cur?.revision || 0) !== (c.baseRevision || 0)) conflicts.push({ kind: c.kind, id: c.id, revision: cur?.revision || 0 }); }
      if (conflicts.length) return json(res, 200, { ok: false, error: 'conflict', conflicts });
      const saved = [];
      for (const c of args.p_changes) {
        const k = c.kind + '|' + c.id, cur = records.get(k);
        const row = { kind: c.kind, id: c.id, value: c.deleted ? null : c.value, deleted: Boolean(c.deleted), revision: (cur?.revision || 0) + 1, seq: ++seq };
        records.set(k, row);
        saved.push({ kind: c.kind, id: c.id, revision: row.revision });
      }
      return json(res, 200, { ok: true, saved });
    }
    case 'miriam_admin_users': return json(res, 200, [...users.values()].map(x => ({ id: x.id, email: x.email, role: x.role, active: x.active, createdAt: new Date().toISOString(), lastSignIn: new Date().toISOString() })));
    case 'miriam_admin_update_user': { const t = [...users.values()].find(x => x.id === args.p_user); Object.assign(t, { role: args.p_role, active: args.p_active }); return json(res, 200, { ok: true }); }
  }
  return json(res, 404, { message: 'RPC desconhecida: ' + name });
}

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  if (url.pathname.startsWith('/auth/v1/token')) {
    const b = await body(req), grant = url.searchParams.get('grant_type');
    if (grant === 'password') { const u = users.get(b.email); if (!u || u.password !== b.password) return json(res, 400, { error_description: 'Invalid login credentials' }); return json(res, 200, issue(u)); }
    const old = String(b.refresh_token).replace('ref-', '');
    const e = tokenUser.get(old);
    if (!e) return json(res, 400, { error_description: 'Invalid Refresh Token: Already Used' });
    if (globalThis.usedRefresh?.has(old)) { for (const [t, m] of tokenUser) if (m === e) tokenUser.delete(t); globalThis.refreshReuse = (globalThis.refreshReuse || 0) + 1; return json(res, 400, { error_description: 'Invalid Refresh Token: Already Used' }); }
    (globalThis.usedRefresh ||= new Set()).add(old);
    globalThis.refreshCount = (globalThis.refreshCount || 0) + 1;
    return json(res, 200, issue(users.get(e)));
  }
  if (url.pathname === '/auth/v1/logout') return json(res, 204, {});
  if (url.pathname === '/__stats') return json(res, 200, { refreshes: globalThis.refreshCount || 0, reuse: globalThis.refreshReuse || 0 });
  if (url.pathname === '/auth/v1/user') { await body(req); return json(res, 200, {}); }
  if (url.pathname.startsWith('/rest/v1/rpc/')) return rpc(url.pathname.slice(13), await body(req), caller(req), res);
  if (url.pathname === '/functions/v1/miriam-admin') {
    const b = await body(req);
    if (b.action === 'bootstrap') { if (users.size) return json(res, 409, { error: 'Já existe' }); users.set(b.email.trim().toLowerCase(), { id: crypto.randomUUID(), email: b.email.trim().toLowerCase(), password: b.password, role: 'admin', active: true }); return json(res, 201, {}); }
    if (b.action === 'create') { const id = crypto.randomUUID(); users.set(b.email, { id, email: b.email, password: b.password, role: b.role, active: true }); return json(res, 201, { user: { id } }); }
    return json(res, 200, { ok: true });
  }
  // Ficheiros estáticos (config.js substituído para apontar para este servidor).
  if (url.pathname === '/js/config.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(`export const CONFIG = Object.freeze({ supabaseUrl: 'http://localhost:${port}', supabaseKey: 'local-test-key', appName: 'Miriam 360', version: '50.0.1', years: [2027, 2028, 2029, 2030], pollMs: 15000 });`);
  }
  const path = normalize(join(root, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)));
  if (!path.startsWith(normalize(root))) { res.writeHead(403); return res.end(); }
  try { const data = await readFile(path); res.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(data); }
  catch { res.writeHead(404); res.end('404'); }
}).listen(port, 'localhost', () => console.log('Miriam 360 (teste) em http://localhost:' + port));
