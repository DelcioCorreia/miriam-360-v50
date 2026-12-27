// Testes de integração do servidor simulado (RBAC, meta|photo-*, conflitos, férias aprovadas e MIME .woff2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';

const PORT = 5377;
const BASE = `http://localhost:${PORT}`;
const PKG_VERSION = JSON.parse(readFileSync('package.json', 'utf8')).version;

function startServer() {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ['tools/mock-server.mjs', 'www', String(PORT)], { stdio: ['ignore', 'pipe', 'pipe'] });
    const timer = setTimeout(() => { proc.kill(); reject(new Error('Timeout ao arrancar mock-server')); }, 5000);
    proc.stdout.on('data', chunk => {
      if (String(chunk).includes('http://localhost:')) { clearTimeout(timer); resolve(proc); }
    });
    proc.on('exit', code => { clearTimeout(timer); reject(new Error('mock-server terminou com código ' + code)); });
  });
}

async function api(path, { body, token } = {}) {
  const res = await fetch(BASE + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: 'Bearer ' + token } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  let data = text;
  try { data = text ? JSON.parse(text) : null; } catch { /* texto simples */ }
  return { status: res.status, headers: res.headers, data };
}

test('mock-server: RBAC, meta|photo-*, conflitos serverRevision, bloqueio de férias e MIME .woff2', async () => {
  const proc = await startServer();
  try {
    // 1. Estáticos e config.js com versão atual
    const font = await fetch(BASE + '/fonts/inter.woff2');
    assert.equal(font.status, 200);
    assert.equal(font.headers.get('content-type'), 'font/woff2');

    const cfg = await api('/js/config.js');
    assert.equal(cfg.status, 200);
    assert.ok(cfg.data.includes(`version: '${PKG_VERSION}'`));

    // 2. Bootstrap admin + criar operador
    assert.equal((await api('/rest/v1/rpc/miriam_needs_setup', { body: {} })).data, true);
    assert.equal((await api('/functions/v1/miriam-admin', { body: { action: 'bootstrap', email: 'admin@miriam.pt', password: 'PasswordSegura123' } })).status, 201);
    const adminLogin = await api('/auth/v1/token?grant_type=password', { body: { email: 'admin@miriam.pt', password: 'PasswordSegura123' } });
    assert.equal(adminLogin.status, 200);
    const adminTok = adminLogin.data.access_token;
    const adminId = adminLogin.data.user.id;

    const opCreate = await api('/functions/v1/miriam-admin', { token: adminTok, body: { action: 'create', email: 'op@miriam.pt', password: 'PasswordSegura123', role: 'operador' } });
    assert.equal(opCreate.status, 201);
    const opId = opCreate.data.user.id;
    const opLogin = await api('/auth/v1/token?grant_type=password', { body: { email: 'op@miriam.pt', password: 'PasswordSegura123' } });
    const opTok = opLogin.data.access_token;

    // 3. Segurança meta|photo-* (operador só edita a própria foto; bloqueia foto de outro utilizador)
    const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
    const crossWrite = await api('/rest/v1/rpc/miriam_push', {
      token: opTok,
      body: { p_changes: [{ kind: 'operational', id: 'meta|photo-' + adminId, value: tinyPng, deleted: false, baseRevision: 0 }] }
    });
    assert.equal(crossWrite.status, 403);

    const ownWrite = await api('/rest/v1/rpc/miriam_push', {
      token: opTok,
      body: { p_changes: [{ kind: 'operational', id: 'meta|photo-' + opId, value: tinyPng, deleted: false, baseRevision: 0 }] }
    });
    assert.equal(ownWrite.status, 200);
    assert.equal(ownWrite.data.ok, true);

    // 4. Conflito devolve serverRevision
    const conflict = await api('/rest/v1/rpc/miriam_push', {
      token: opTok,
      body: { p_changes: [{ kind: 'operational', id: 'meta|photo-' + opId, value: tinyPng, deleted: false, baseRevision: 0 }] }
    });
    assert.equal(conflict.data.ok, false);
    assert.equal(conflict.data.error, 'conflict');
    assert.equal(conflict.data.conflicts[0].serverRevision, 1);

    // 5. Férias aprovadas bloqueiam trabalho no servidor
    const leaveSave = await api('/rest/v1/rpc/miriam_push', {
      token: adminTok,
      body: { p_changes: [{ kind: 'ferias', id: 'fer-1', value: { employeeId: 'emp-1', kind: 'Férias', status: 'Aprovado', start: '2027-02-10', end: '2027-02-12' }, deleted: false, baseRevision: 0 }] }
    });
    assert.equal(leaveSave.data.ok, true);

    const blockedWork = await api('/rest/v1/rpc/miriam_push', {
      token: opTok,
      body: { p_changes: [{ kind: 'operational', id: 'data|slotAssignments|2027-02::11::1', value: 'emp-1', deleted: false, baseRevision: 0 }] }
    });
    assert.equal(blockedWork.data.ok, false);
    assert.equal(blockedWork.data.error, 'leave');

    // 6. Operador bloqueado no backoffice
    assert.equal((await api('/rest/v1/rpc/miriam_admin_users', { token: opTok, body: {} })).status, 403);

    // 7. Sincronização incremental de RH (p_since devolve apenas alterações novas)
    const rhFull = await api('/rest/v1/rpc/miriam_pull', { token: adminTok, body: { p_scope: 'rh', p_since: 0, p_limit: 1000 } });
    assert.equal(rhFull.status, 200);
    assert.equal(rhFull.data.length, 1);
    const lastSeq = rhFull.data[0].seq;
    const rhDeltaEmpty = await api('/rest/v1/rpc/miriam_pull', { token: adminTok, body: { p_scope: 'rh', p_since: lastSeq, p_limit: 1000 } });
    assert.equal(rhDeltaEmpty.data.length, 0);
    await api('/rest/v1/rpc/miriam_push', {
      token: adminTok,
      body: { p_changes: [{ kind: 'pedidos', id: 'ped-1', value: { store: 'obidos-loja-2', person: 'Ana', kind: 'Troca de turno', start: '2027-02-15', status: 'Pendente' }, deleted: false, baseRevision: 0 }] }
    });
    const rhDeltaNew = await api('/rest/v1/rpc/miriam_pull', { token: adminTok, body: { p_scope: 'rh', p_since: lastSeq, p_limit: 1000 } });
    assert.equal(rhDeltaNew.data.length, 1);
    assert.equal(rhDeltaNew.data[0].id, 'ped-1');
  } finally {
    proc.kill();
  }
});
