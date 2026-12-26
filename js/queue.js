// Warteschlange in IndexedDB: Runden bleiben offline und nach einem Neustart erhalten.
let dbp = null;
const memory = new Map();   // Notnagel, falls der Speicher des Browsers gesperrt oder voll ist

function open() {
  dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('sponsorenlauf', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('queue', { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => { dbp = null; rej(r.error); };
  });
  return dbp;
}
async function tx(mode, fn) {
  const d = await open();
  return new Promise((res, rej) => {
    const t = d.transaction('queue', mode);
    const req = fn(t.objectStore('queue'));
    t.oncomplete = () => res(req.result);
    t.onerror = t.onabort = () => rej(t.error);
  });
}

// Gibt zurück, wie sicher die Runde gespeichert ist: 'ok' | 'no_photo' | 'memory'
export async function add(item) {
  try { await tx('readwrite', (s) => s.put(item)); memory.delete(item.id); return 'ok'; } catch { /* weiter unten */ }
  if (item.image) {
    const slim = { ...item, image: null, thumb: null };
    try { await tx('readwrite', (s) => s.put(slim)); return 'no_photo'; } catch { /* weiter unten */ }
  }
  memory.set(item.id, item);
  return 'memory';
}
export async function remove(id) {
  memory.delete(id);
  try { await tx('readwrite', (s) => s.delete(id)); } catch { /* erneutes Senden ist harmlos */ }
}
export async function all() {
  let rows = [];
  try { rows = await tx('readonly', (s) => s.getAll()); } catch { /* nur Arbeitsspeicher */ }
  return [...rows, ...memory.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
