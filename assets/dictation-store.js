// Recovery audio stays in this browser's origin storage, never public assets,
// analytics or application logs. Cleared explicitly or after seven days.
export async function openDictationStore(workspace, indexedDB = globalThis.indexedDB) {
  if (!indexedDB) throw new Error('This browser cannot retain dictation for recovery. Enable site storage first.');
  const db = await new Promise((resolve, reject) => {
    const r = indexedDB.open(`nova-dictation-${workspace}`, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('parts');
    r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
  });
  const run = (mode, action) => new Promise((resolve, reject) => {
    const tx = db.transaction('parts', mode); const req = action(tx.objectStore('parts'));
    tx.oncomplete = () => resolve(req?.result); tx.onerror = tx.onabort = () => reject(tx.error || new Error('Dictation could not be saved locally.'));
  });
  const store = {get: key => run('readonly', s => s.get(key)), put: (key, value) => run('readwrite', s => s.put(value, key)), clear: () => run('readwrite', s => s.clear())};
  const meta = await store.get('meta');
  if (meta && Date.now() - meta.createdAt > 7 * 86400000) await store.clear();
  return store;
}
