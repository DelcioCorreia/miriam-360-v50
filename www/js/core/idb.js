// Armazenamento local persistente (IndexedDB v2) com registos individuais e recurso a memória se indisponível.
// Stores:
//   kv      → metadados pequenos (owner, cursor, leave)
//   server  → registos operacionais confirmados na nuvem (1 chave = 1 registo)
//   pending → fila de alterações locais por enviar (1 chave = 1 registo)
// Dados RH NUNCA são escritos aqui.
const DB_NAME = 'miriam360';
const DB_VERSION = 2;
const STORES = ['kv', 'server', 'pending'];

let dbPromise = null;
const memory = { kv: new Map(), server: new Map(), pending: new Map() };

function open() {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = new Promise(resolve => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        for (const name of STORES) {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    });
  }
  return dbPromise;
}

function run(storeNames, mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    if (!db) return resolve(fn(null));
    const tx = db.transaction(storeNames, mode);
    const result = fn(tx);
    tx.oncomplete = () => resolve(typeof result === 'function' ? result() : result?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

export const idb = {
  async get(key) {
    const db = await open();
    if (!db) return memory.kv.get(key);
    return run('kv', 'readonly', tx => tx.objectStore('kv').get(key));
  },
  async set(key, value) {
    const db = await open();
    if (!db) { memory.kv.set(key, value); return; }
    return run('kv', 'readwrite', tx => tx.objectStore('kv').put(value, key));
  },
  async del(key) {
    const db = await open();
    if (!db) { memory.kv.delete(key); return; }
    return run('kv', 'readwrite', tx => tx.objectStore('kv').delete(key));
  },
  async entries(storeName) {
    if (!STORES.includes(storeName)) return [];
    const db = await open();
    if (!db) return Array.from(memory[storeName].entries());
    return run(storeName, 'readonly', tx => {
      const st = tx.objectStore(storeName);
      const keysReq = st.getAllKeys();
      const valsReq = st.getAll();
      return () => {
        const keys = keysReq.result || [];
        const vals = valsReq.result || [];
        return keys.map((k, i) => [k, vals[i]]);
      };
    });
  },
  async applyOps({ serverPut = [], serverDel = [], pendingPut = [], pendingDel = [], meta = {}, metaDel = [] } = {}) {
    const db = await open();
    if (!db) {
      for (const [k, v] of serverPut) memory.server.set(k, v);
      for (const k of serverDel) memory.server.delete(k);
      for (const [k, v] of pendingPut) memory.pending.set(k, v);
      for (const k of pendingDel) memory.pending.delete(k);
      for (const [k, v] of Object.entries(meta)) memory.kv.set(k, v);
      for (const k of metaDel) memory.kv.delete(k);
      return;
    }
    return run(STORES, 'readwrite', tx => {
      const s = tx.objectStore('server');
      const p = tx.objectStore('pending');
      const kv = tx.objectStore('kv');
      for (const [k, v] of serverPut) s.put(v, k);
      for (const k of serverDel) s.delete(k);
      for (const [k, v] of pendingPut) p.put(v, k);
      for (const k of pendingDel) p.delete(k);
      for (const [k, v] of Object.entries(meta)) kv.put(v, k);
      for (const k of metaDel) kv.delete(k);
    });
  },
  async clear() {
    for (const name of STORES) memory[name].clear();
    const db = await open();
    if (!db) return;
    return run(STORES, 'readwrite', tx => {
      for (const name of STORES) tx.objectStore(name).clear();
    });
  }
};
