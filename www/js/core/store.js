// Estado da aplicação + sincronização com o Supabase.
//
// • Dados operacionais (lojas, colaboradores, horários, faturação…) ficam em
//   IndexedDB e funcionam offline. Cada alteração entra numa fila e é enviada
//   em lote com a revisão base (controlo otimista). O servidor recusa o lote
//   inteiro se houver conflito ou trabalho em dias de férias aprovadas.
// • Dados RH (vencimentos, contratos, férias, recrutamento, pedidos) existem
//   apenas em memória e exigem ligação: nunca são guardados no dispositivo.
import { rpc, getSession, ApiError } from './api.js';
import { idb } from './idb.js';
import { CONFIG } from '../config.js';
import { DEFAULT_STORES } from '../domain/stores.js';
import { RH_KINDS } from '../domain/catalog.js';

export const DATA_KINDS = ['shifts', 'slotAssignments', 'slotConfigurations', 'workplaces', 'monthRoster', 'employeeDayStatuses', 'eventDays', 'eventMonths', 'dailyRevenue'];

const server = new Map();   // key → { value, revision, deleted }
const pending = new Map();  // key → { value, deleted, baseRevision }
let cursor = 0;

export const state = {
  ready: false,
  dataVersion: 0,
  me: null,
  stores: [],
  employees: [],
  menus: {},
  data: Object.fromEntries(DATA_KINDS.map(k => [k, {}])),
  records: { faturacao: [] },
  meta: {},
  rh: Object.fromEntries(RH_KINDS.map(k => [k, []])),
  rhRevisions: Object.fromEntries(RH_KINDS.map(k => [k, new Map()])),
  rhLoadedAt: 0,
  leave: [],
  leaveAt: 0,
  sync: { status: 'idle', message: '', pending: 0, lastSync: null, conflicts: [] }
};

// ─── Eventos ──────────────────────────────────────────────────────────────
const listeners = new Map();
export function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
  return () => listeners.get(event)?.delete(fn);
}
export function emit(event, detail) {
  for (const fn of listeners.get(event) || []) {
    try { fn(detail); } catch (error) { console.error('[Miriam 360]', error); }
  }
}

// ─── Estado derivado ──────────────────────────────────────────────────────
function effective(key) {
  if (pending.has(key)) { const p = pending.get(key); return p.deleted ? undefined : p.value; }
  const s = server.get(key);
  return s && !s.deleted ? s.value : undefined;
}
const byOrder = (a, b) => (a.order ?? 9999) - (b.order ?? 9999) || String(a.name).localeCompare(String(b.name), 'pt');

function applyKey(key) {
  state.dataVersion++;
  const value = effective(key);
  const [type, sub, ...rest] = key.split('|');
  if (type === 'store') {
    state.stores = state.stores.filter(s => s.id !== sub);
    if (value && typeof value === 'object') state.stores.push({ ...value, id: sub });
    state.stores.sort(byOrder);
  } else if (type === 'employee') {
    state.employees = state.employees.filter(e => e.id !== sub);
    if (value && typeof value === 'object' && value.name) state.employees.push({ id: sub, name: String(value.name), role: String(value.role || '') });
  } else if (type === 'menu') {
    if (value && typeof value === 'object') state.menus[sub] = value; else delete state.menus[sub];
  } else if (type === 'data' && DATA_KINDS.includes(sub)) {
    const id = rest.join('|');
    if (value === undefined || value === null) delete state.data[sub][id]; else state.data[sub][id] = value;
  } else if (type === 'record' && sub === 'faturacao') {
    const id = rest.join('|');
    state.records.faturacao = state.records.faturacao.filter(r => r.id !== id);
    if (value && typeof value === 'object') state.records.faturacao.push({ ...value, id });
  } else if (type === 'meta') {
    if (value === undefined) delete state.meta[sub]; else state.meta[sub] = value;
  }
}
function rebuild() {
  state.dataVersion++;
  state.stores = []; state.employees = []; state.menus = {}; state.meta = {};
  state.data = Object.fromEntries(DATA_KINDS.map(k => [k, {}]));
  state.records = { faturacao: [] };
  for (const key of new Set([...server.keys(), ...pending.keys()])) applyKey(key);
  state.stores.sort(byOrder);
}
export const storesView = () => state.stores.length ? state.stores : DEFAULT_STORES;
export const employeesSorted = () => state.employees.slice().sort((a, b) => a.name.localeCompare(b.name, 'pt'));

// ─── Persistência local (granular por chave) ──────────────────────────────
const dirtyServer = new Set();
const dirtyPending = new Set();
let dirtyCursor = false;
let persistTimer = null;
function persistSoon() {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(persist, 250);
}
export async function persist() {
  clearTimeout(persistTimer);
  if (!dirtyServer.size && !dirtyPending.size && !dirtyCursor) return;
  const sKeys = [...dirtyServer], pKeys = [...dirtyPending], saveCursor = dirtyCursor;
  dirtyServer.clear(); dirtyPending.clear(); dirtyCursor = false;
  const serverPut = [], serverDel = [], pendingPut = [], pendingDel = [];
  for (const k of sKeys) { if (server.has(k)) serverPut.push([k, server.get(k)]); else serverDel.push(k); }
  for (const k of pKeys) { if (pending.has(k)) pendingPut.push([k, pending.get(k)]); else pendingDel.push(k); }
  const meta = saveCursor ? { cursor } : {};
  try {
    await idb.applyOps({ serverPut, serverDel, pendingPut, pendingDel, meta });
  } catch (error) {
    for (const k of sKeys) dirtyServer.add(k);
    for (const k of pKeys) dirtyPending.add(k);
    if (saveCursor) dirtyCursor = true;
    console.warn('[Miriam 360] Falha ao guardar localmente', error);
    setSync('error', 'Não foi possível guardar neste dispositivo.');
  }
}

export async function loadLocal(userId) {
  const owner = await idb.get('owner');
  if (owner && owner !== userId) await idb.clear();
  await idb.set('owner', userId);
  // Migração automática v1 (arrays monolíticos em kv) → v2 (stores granulares server/pending).
  const [legacyServer, legacyPending] = await Promise.all([idb.get('server'), idb.get('pending')]);
  if (Array.isArray(legacyServer) || Array.isArray(legacyPending)) {
    await idb.applyOps({
      serverPut: Array.isArray(legacyServer) ? legacyServer : [],
      pendingPut: Array.isArray(legacyPending) ? legacyPending : [],
      metaDel: ['server', 'pending']
    });
  }
  server.clear(); pending.clear();
  dirtyServer.clear(); dirtyPending.clear(); dirtyCursor = false;
  const [serverEntries, pendingEntries] = await Promise.all([idb.entries('server'), idb.entries('pending')]);
  for (const [k, v] of serverEntries || []) server.set(k, v);
  for (const [k, v] of pendingEntries || []) pending.set(k, v);
  cursor = Number(await idb.get('cursor')) || 0;
  state.leave = (await idb.get('leave')) || [];
  rebuild();
  updatePendingCount();
  state.ready = true;
  emit('data', { origin: 'load' });
}

export async function clearLocal() {
  clearTimeout(persistTimer);
  server.clear(); pending.clear();
  dirtyServer.clear(); dirtyPending.clear(); dirtyCursor = false;
  cursor = 0;
  state.me = null;
  clearRh();
  await idb.clear();
  rebuild();
}

// ─── Mutação ──────────────────────────────────────────────────────────────
function stage(key, value, deleted) {
  const known = server.get(key);
  const base = pending.has(key) ? pending.get(key).baseRevision : (known?.revision || 0);
  if (deleted && !known && pending.has(key)) pending.delete(key);       // nunca existiu no servidor
  else if (deleted && !known && !pending.has(key)) return;              // nada a apagar
  else pending.set(key, { value: deleted ? null : structuredClone(value), deleted, baseRevision: base });
  dirtyPending.add(key);
  applyKey(key);
}
let batchDepth = 0, batchKeys = [];
export function put(key, value) {
  stage(key, value, false);
  changed([key]);
}
export function remove(key) {
  stage(key, null, true);
  changed([key]);
}
export function batch(fn) {
  batchDepth++;
  try { fn(); } finally {
    batchDepth--;
    if (!batchDepth && batchKeys.length) { const keys = batchKeys; batchKeys = []; changed(keys, true); }
  }
}
function changed(keys, flush = false) {
  if (batchDepth && !flush) { batchKeys.push(...keys); return; }
  updatePendingCount();
  persistSoon();
  emit('data', { origin: 'local', keys });
  schedulePush();
}
export const setData = (kind, id, value) => value === undefined || value === null ? remove(`data|${kind}|${id}`) : put(`data|${kind}|${id}`, value);
export const getData = (kind, id) => state.data[kind]?.[id];

function updatePendingCount() {
  state.sync.pending = pending.size;
  emit('sync', state.sync);
}
function setSync(status, message = '') {
  state.sync.status = status;
  state.sync.message = message;
  if (status === 'ok') state.sync.lastSync = new Date();
  emit('sync', state.sync);
}

// ─── Envio ────────────────────────────────────────────────────────────────
let pushTimer = null, pushing = false, retryDelay = 2000;
function schedulePush(delay = 400) {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(pushNow, delay);
}
export async function pushNow() {
  if (pushing || !pending.size || !getSession() || !state.me?.user?.active) return;
  if (!navigator.onLine) { setSync('offline', pending.size + ' alterações por enviar'); return; }
  pushing = true;
  setSync('busy', 'A enviar alterações…');
  try {
    while (pending.size) {
      const entries = Array.from(pending.entries()).slice(0, 100);
      const snapshot = new Map(entries.map(([k, p]) => [k, JSON.stringify(p)]));
      const changes = entries.map(([id, p]) => ({ kind: 'operational', id, value: p.deleted ? null : p.value, deleted: p.deleted, baseRevision: p.baseRevision }));
      const result = await rpc('miriam_push', { p_changes: changes });
      if (result?.ok) {
        for (const row of result.saved || []) {
          const sent = entries.find(([k]) => k === row.id)?.[1];
          server.set(row.id, { value: sent?.deleted ? null : sent?.value, revision: row.revision, deleted: Boolean(sent?.deleted) });
          dirtyServer.add(row.id);
          if (pending.has(row.id)) {
            if (JSON.stringify(pending.get(row.id)) === snapshot.get(row.id)) pending.delete(row.id);
            else pending.get(row.id).baseRevision = row.revision;
            dirtyPending.add(row.id);
          }
        }
        updatePendingCount();
        persistSoon();
        continue;
      }
      if (result?.error === 'leave') {
        const blocked = entries.filter(([key, p]) => !p.deleted && workDates(key, p.value).some(w => w.employeeId === result.employeeId && w.date === result.date));
        for (const [key] of blocked) { pending.delete(key); dirtyPending.add(key); applyKey(key); }
        updatePendingCount();
        persistSoon();
        emit('data', { origin: 'remote', keys: blocked.map(([k]) => k) });
        emit('notice', result.message || 'Este colaborador tem férias aprovadas nessa data.');
        if (!blocked.length) throw new ApiError(result.message, 422);
        continue;
      }
      if (result?.error === 'conflict') {
        await pull({ silent: true });
        // Soma automática calculada em dois aparelhos ao mesmo tempo: fica a da nuvem, sem incomodar ninguém.
        for (const { id } of result.conflicts) {
          const mine = pending.get(id);
          if (!mine || !id.startsWith('data|dailyRevenue|') || !(mine.deleted || mine.value?.auto)) continue;
          pending.delete(id); dirtyPending.add(id); applyKey(id);
        }
        updatePendingCount();
        persistSoon();
        state.sync.conflicts = result.conflicts.map(c => c.id).filter(id => pending.has(id));
        if (!state.sync.conflicts.length) continue;
        setSync('conflict', state.sync.conflicts.length + ' registos alterados noutro dispositivo');
        emit('conflict', state.sync.conflicts);
        return;
      }
      throw new ApiError('Resposta inesperada do servidor.');
    }
    retryDelay = 2000;
    setSync('ok', 'Sincronizado');
  } catch (error) {
    if (error.details?.offline) setSync('offline', pending.size + ' alterações por enviar');
    else {
      setSync('error', error.message || 'Erro de sincronização');
      clearTimeout(pushTimer);
      pushTimer = setTimeout(pushNow, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 60000);
    }
  } finally {
    pushing = false;
  }
}

// Resolução de conflitos: manter a versão local ou adotar a da nuvem.
export function resolveConflicts(keepLocal) {
  const keys = state.sync.conflicts || [];
  for (const key of keys) {
    if (!pending.has(key)) continue;
    if (keepLocal) pending.get(key).baseRevision = server.get(key)?.revision || 0;
    else { pending.delete(key); applyKey(key); }
    dirtyPending.add(key);
  }
  state.sync.conflicts = [];
  updatePendingCount();
  persistSoon();
  emit('data', { origin: 'remote', keys });
  pushNow();
}

// ─── Receção ──────────────────────────────────────────────────────────────
let pulling = null;
export function pull(opts = {}) {
  if (!pulling) pulling = doPull(opts).finally(() => { pulling = null; });
  return pulling;
}
async function doPull({ silent = false } = {}) {
  if (!getSession() || !navigator.onLine || !state.me?.user?.active) return false;
  if (!silent) setSync('busy', 'A receber alterações…');
  const keys = [];
  const startCursor = cursor;
  try {
    for (let page = 0; page < 500; page++) {
      const rows = await rpc('miriam_pull', { p_scope: 'operational', p_since: cursor, p_limit: 1000 });
      for (const row of rows || []) {
        const nextSeq = Number(row.seq) || 0;
        if (nextSeq > cursor) cursor = nextSeq;
        // Revisão já conhecida (por exemplo, enviada por este dispositivo): nada muda.
        if ((server.get(row.id)?.revision || 0) >= row.revision) continue;
        server.set(row.id, { value: row.value, revision: row.revision, deleted: row.deleted });
        dirtyServer.add(row.id);
        keys.push(row.id);
      }
      if (!rows || rows.length < 1000) break;
    }
    if (cursor !== startCursor) dirtyCursor = true;
    if (dirtyServer.size || dirtyCursor) persistSoon();
    if (keys.length) {
      for (const key of keys) applyKey(key);
      state.stores.sort(byOrder);
      emit('data', { origin: 'remote', keys });
    }
    if (!pending.size && state.sync.status !== 'conflict') setSync('ok', 'Sincronizado');
    return true;
  } catch (error) {
    if (error.details?.offline) setSync('offline', pending.size ? pending.size + ' alterações por enviar' : 'Offline');
    else setSync('error', error.message);
    return false;
  }
}

export async function syncNow() {
  await pull();
  await pushNow();
  await reloadLeave(true);
}

// Primeira instalação: o administrador semeia as lojas por omissão.
export function seedDefaults() {
  if (!state.me?.backoffice) return;
  const hasStores = [...server.keys(), ...pending.keys()].some(k => k.startsWith('store|'));
  if (hasStores) return;
  batch(() => { for (const s of DEFAULT_STORES) put('store|' + s.id, { name: s.name, city: s.city, order: s.order }); });
}

// ─── Sessão / perfil ──────────────────────────────────────────────────────
export async function loadMe() {
  const prevRole = state.me?.user?.role || null;
  const me = await rpc('miriam_me');
  state.me = me;
  if (prevRole && prevRole !== me?.user?.role) rhCursor = 0;
  emit('me', me);
  return me;
}
export const canAccess = moduleId => {
  const rule = state.me?.modules?.[moduleId];
  return rule === undefined ? true : rule === true;
};
export const isAdmin = () => state.me?.backoffice === true;

// ─── RH (apenas online, em memória, com sincronização incremental) ────────
let rhCursor = 0;
export function clearRh() {
  for (const k of RH_KINDS) { state.rh[k] = []; state.rhRevisions[k] = new Map(); }
  rhCursor = 0;
  state.rhLoadedAt = 0;
  emit('rh', {});
}
export async function loadRh({ full = false } = {}) {
  if (!navigator.onLine) throw new ApiError('Os módulos RH só estão disponíveis online.', 0, { offline: true });
  const incremental = !full && rhCursor > 0;
  const rows = [];
  let since = incremental ? rhCursor : 0;
  for (let page = 0; page < 200; page++) {
    const chunk = await rpc('miriam_pull', { p_scope: 'rh', p_since: since, p_limit: 1000 });
    rows.push(...(chunk || []));
    if (!chunk || chunk.length < 1000) break;
    since = Number(chunk[chunk.length - 1].seq);
  }
  if (incremental) {
    let changed = false;
    for (const row of rows) {
      rhCursor = Math.max(rhCursor, Number(row.seq) || 0);
      if (!state.rh[row.kind]) continue;
      const prevRev = state.rhRevisions[row.kind].get(row.id) || 0;
      if (row.revision < prevRev) continue;
      state.rhRevisions[row.kind].set(row.id, row.revision);
      const list = state.rh[row.kind];
      const idx = list.findIndex(r => r.id === row.id);
      const nextItem = !row.deleted && row.value && typeof row.value === 'object' ? { ...row.value, id: row.id } : null;
      if (nextItem) {
        if (idx >= 0) {
          if (JSON.stringify(list[idx]) !== JSON.stringify(nextItem)) { list[idx] = nextItem; changed = true; }
        } else {
          list.push(nextItem);
          changed = true;
        }
      } else if (idx >= 0) {
        list.splice(idx, 1);
        changed = true;
      }
    }
    state.rhLoadedAt = Date.now();
    if (changed) emit('rh', {});
    return true;
  }
  const next = Object.fromEntries(RH_KINDS.map(k => [k, []]));
  const revisions = Object.fromEntries(RH_KINDS.map(k => [k, new Map()]));
  let maxSeq = 0;
  for (const row of rows) {
    maxSeq = Math.max(maxSeq, Number(row.seq) || 0);
    if (!next[row.kind]) continue;
    revisions[row.kind].set(row.id, row.revision);
    if (!row.deleted && row.value && typeof row.value === 'object') next[row.kind].push({ ...row.value, id: row.id });
  }
  const before = JSON.stringify(state.rh);
  state.rh = next;
  state.rhRevisions = revisions;
  rhCursor = maxSeq;
  state.rhLoadedAt = Date.now();
  if (before !== JSON.stringify(next)) emit('rh', {});
  return true;
}
export async function rhWrite({ kind, id, value, deleted = false }) {
  const baseRevision = state.rhRevisions[kind]?.get(id) || 0;
  const result = await rpc('miriam_push', { p_changes: [{ kind, id, value: deleted ? null : value, deleted, baseRevision }] });
  if (result?.error === 'conflict') throw new ApiError('Conflito: o registo foi alterado noutro dispositivo. Atualiza os dados.', 409);
  if (!result?.ok) throw new ApiError(result?.message || 'A gravação não foi confirmada.', 422);
  const saved = result.saved?.find(r => r.kind === kind && r.id === id);
  if (!saved) throw new ApiError('A gravação não foi confirmada pela nuvem.');
  state.rhRevisions[kind].set(id, saved.revision);
  state.rh[kind] = state.rh[kind].filter(r => r.id !== id);
  if (!deleted) state.rh[kind].push({ ...value, id });
  emit('rh', { kind });
  if (kind === 'ferias') reloadLeave(true);
  return saved;
}

// ─── Férias aprovadas ─────────────────────────────────────────────────────
export async function reloadLeave(force = false) {
  if (!getSession() || !navigator.onLine || !state.me?.user?.active) return false;
  if (!force && Date.now() - state.leaveAt < 30000) return true;
  try {
    const ranges = await rpc('miriam_approved_leave');
    const changedLeave = JSON.stringify(ranges) !== JSON.stringify(state.leave);
    state.leave = Array.isArray(ranges) ? ranges : [];
    state.leaveAt = Date.now();
    idb.set('leave', state.leave);
    if (changedLeave) emit('leave', state.leave);
    return true;
  } catch { return false; }
}
export const approvedLeaveOn = (employeeId, date) => state.leave.some(r => r.employeeId === employeeId && r.start <= date && date <= r.end);
export async function ensureWorkAllowed(employeeId, date) {
  if (navigator.onLine) await reloadLeave(false);
  if (approvedLeaveOn(employeeId, date)) {
    emit('notice', 'Férias aprovadas neste dia. Não é possível atribuir trabalho ao colaborador.');
    return false;
  }
  return true;
}

// Mesma regra do servidor: datas de trabalho criadas por uma alteração.
export function workDates(key, value) {
  if (!key.startsWith('data|') || value == null) return [];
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

// ─── Ciclo de sincronização ───────────────────────────────────────────────
let pollTimer = null;
export function startSync() {
  stopSync();
  const tick = async () => {
    if (document.hidden || !navigator.onLine || !getSession() || !state.me?.user?.active) return;
    try {
      const clock = Number(await rpc('miriam_clock')) || 0;
      if (clock > cursor) await pull({ silent: true });
      if (pending.size) await pushNow();
      reloadLeave(false);
    } catch (error) {
      if (error.details?.offline) setSync('offline', pending.size ? pending.size + ' alterações por enviar' : 'Offline');
    }
  };
  pollTimer = setInterval(tick, CONFIG.pollMs);
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  document.addEventListener('visibilitychange', onVisible);
}
export function stopSync() {
  clearInterval(pollTimer);
  window.removeEventListener('online', onOnline);
  window.removeEventListener('offline', onOffline);
  document.removeEventListener('visibilitychange', onVisible);
}
function onOnline() { syncNow(); }
function onOffline() {
  setSync('offline', pending.size ? pending.size + ' alterações por enviar' : 'Offline');
  clearRh();
}
function onVisible() { if (!document.hidden && navigator.onLine) { pull({ silent: true }).then(pushNow); reloadLeave(false); } }

export const pendingCount = () => pending.size;

// Exportação de cópia de segurança (dados operacionais).
export function backupJSON() {
  return {
    app: 'Miriam 360', version: 50, exportedAt: new Date().toISOString(),
    stores: state.stores, employees: state.employees, menus: state.menus,
    data: state.data, records: state.records, meta: state.meta
  };
}
