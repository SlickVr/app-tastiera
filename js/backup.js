// File di backup dei brani dell'utente: un unico JSON con i file MIDI in base64
// e le assegnazioni delle parti alle mani. Funzioni pure, testabili senza browser.

export const BACKUP_FORMAT = 'app-tastiera-backup';
export const BACKUP_VERSION = 1;

export function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

export function fromBase64(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

// songs: [{ id, title, added, data: ArrayBuffer }], roles: { [id]: string[] }
export function buildBackup(songs, roles, now = new Date()) {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exported: now.toISOString(),
    songs: songs.map((s) => ({
      id: s.id,
      title: s.title,
      added: s.added,
      data: toBase64(s.data),
      roles: roles[s.id] || null,
    })),
  };
}

// Restituisce [{ id, title, added, data: ArrayBuffer, roles }] o lancia un errore leggibile.
export function parseBackup(text) {
  let obj;
  try { obj = JSON.parse(text); } catch { throw new Error('il file non è un backup valido'); }
  if (!obj || obj.format !== BACKUP_FORMAT || !Array.isArray(obj.songs)) {
    throw new Error('il file non è un backup di questa app');
  }
  if (obj.version > BACKUP_VERSION) throw new Error('backup creato da una versione più recente dell\'app');
  return obj.songs
    .filter((s) => s && typeof s.id === 'string' && typeof s.title === 'string' && typeof s.data === 'string')
    .map((s) => ({
      id: s.id,
      title: s.title,
      added: Number(s.added) || Date.now(),
      data: fromBase64(s.data),
      roles: Array.isArray(s.roles) ? s.roles : null,
    }));
}

export function backupFileName(now = new Date()) {
  const d = now.toISOString().slice(0, 10);
  return `brani-tastiera-${d}.json`;
}
