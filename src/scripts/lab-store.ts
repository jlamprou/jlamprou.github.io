// Older versions of a model are too large for localStorage. Whatever goes wrong here, they are only gone after a reload
const ask = <T>(how: IDBTransactionMode, what: (s: IDBObjectStore) => IDBRequest<T>) => new Promise<T | undefined>((done) => {
  try {
    const q = indexedDB.open("flock", 1)
    q.onupgradeneeded = () => q.result.createObjectStore("past")
    q.onerror = q.onblocked = () => done(undefined)
    q.onsuccess = () => { const db = q.result, t = db.transaction("past", how), r = what(t.objectStore("past")); t.oncomplete = () => { done(r.result); db.close() }; t.onerror = t.onabort = () => { done(undefined); db.close() } }
  } catch { done(undefined) }
})
export const put = (key: string, value: unknown) => ask("readwrite", (s) => (value === undefined ? s.delete(key) : s.put(value, key)) as IDBRequest<unknown>)
export const take = <T>(key: string) => ask<T>("readonly", (s) => s.get(key))
