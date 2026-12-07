// Armazenamento local persistente (IndexedDB) com recurso a memória se indisponível.
const DB_NAME = 'miriam360';
const STORE = 'kv';
let dbPromise = null;
const memory = new Map();

function open() {
  if (!('indexedDB' in window)) return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = new Promise(resolve => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    });
  }
  return dbPromise;
}

function run(mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    if (!db) return resolve(fn(null));
    const tx = db.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    const request = fn(store);
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

export const idb = {
  async get(key) {
    const db = await open();
    if (!db) return memory.get(key);
    return run('readonly', store => store.get(key));
  },
  async set(key, value) {
    const db = await open();
    if (!db) { memory.set(key, value); return; }
    return run('readwrite', store => store.put(value, key));
  },
  async clear() {
    memory.clear();
    const db = await open();
    if (!db) return;
    return run('readwrite', store => store.clear());
  }
};
