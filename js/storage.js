// Brani caricati dall'utente, salvati sul dispositivo in IndexedDB.

const DB_NAME = 'app-tastiera';
const STORE = 'songs';
let dbPromise = null;

function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function run(mode, fn) {
  return db().then((d) => new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req && req.result);
    tx.onerror = () => reject(tx.error);
  }));
}

export const listSongs = () =>
  run('readonly', (s) => s.getAll()).then((all) =>
    all.map(({ id, title, added }) => ({ id, title, added })).sort((a, b) => a.title.localeCompare(b.title)));
export const getSong = (id) => run('readonly', (s) => s.get(id));
export const getAllSongs = () => run('readonly', (s) => s.getAll());
export const putSong = (rec) => run('readwrite', (s) => s.put(rec));
export const deleteSong = (id) => run('readwrite', (s) => s.delete(id));

// Chiede al browser di non cancellare questi dati quando il dispositivo è a corto di spazio.
// Restituisce true (garantita), false (non concessa) o null (non supportata).
export async function requestPersistence() {
  if (!navigator.storage || !navigator.storage.persist) return null;
  try {
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
