// Models are too large for localStorage. Whatever goes wrong here, they are only gone after a reload.
// It stays open: when somebody leaves the page, there is no time left to open it
let db: IDBDatabase | undefined
const ask = <T>(how: IDBTransactionMode, what: (s: IDBObjectStore) => IDBRequest<T>) => new Promise<T | undefined>((done) => {
  const go = () => { const t = db!.transaction("past", how), r = what(t.objectStore("past")); t.oncomplete = () => done(r.result); t.onerror = t.onabort = () => done(undefined) }
  try { if (db) { go(); return } } catch { db = undefined } // the browser has closed it
  try {
    const q = indexedDB.open("flock", 1)
    q.onupgradeneeded = () => q.result.createObjectStore("past")
    q.onerror = q.onblocked = () => done(undefined)
    q.onsuccess = () => { db = q.result; db.onclose = () => (db = undefined); db.onversionchange = () => { db?.close(); db = undefined }; try { go() } catch { done(undefined) } }
  } catch { done(undefined) }
})
export const put = (key: string, value: unknown) => ask("readwrite", (s) => (value === undefined ? s.delete(key) : s.put(value, key)) as IDBRequest<unknown>)
export const take = <T>(key: string) => ask<T>("readonly", (s) => s.get(key))
export const drop = (key: string) => ask("readwrite", (s) => s.delete(key))
export const every = async <T>(prefix: string) => (await ask<T[]>("readonly", (s) => s.getAll(IDBKeyRange.bound(prefix, `${prefix}\uffff`)))) ?? []
