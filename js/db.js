// IndexedDB：项目、二进制文件、PDF 全文都存在本机浏览器里
// IndexedDB: projects, binaries and PDF text all stay in this browser

let dbp;
function open() {
  dbp ||= new Promise((resolve, reject) => {
    const r = indexedDB.open('paper-writing', 1);
    r.onupgradeneeded = () => {
      for (const s of ['projects', 'blobs', 'kv']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s);
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbp;
}
async function run(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode); const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req && req.result);
    tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
  });
}
export const get = (s, k) => run(s, 'readonly', (o) => o.get(k));
export const put = (s, k, v) => run(s, 'readwrite', (o) => o.put(v, k));
export const del = (s, k) => run(s, 'readwrite', (o) => o.delete(k));
export const keys = (s) => run(s, 'readonly', (o) => o.getAllKeys());
export const all = (s) => run(s, 'readonly', (o) => o.getAll());
export async function delPrefix(s, prefix) {
  await run(s, 'readwrite', (o) => o.delete(IDBKeyRange.bound(prefix, prefix + '\uffff')));
}
