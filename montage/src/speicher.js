// Ablage auf dem Gerät (IndexedDB): Aufträge samt Eingaben, Fotos, Stammdaten. Funktioniert ohne Netz.
let db;
const auf = () => db ??= new Promise((ok, fehler) => {
  const r = indexedDB.open('mps-montage', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('auftraege', { keyPath: 'id' }); r.result.createObjectStore('fotos', { keyPath: 'f' }).createIndex('auftrag', 'auftrag'); r.result.createObjectStore('werte'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => { db = null; fehler(r.error); };
});
const tu = async (laden, art, f) => { const d = await auf(); return new Promise((ok, fehler) => { const t = d.transaction(laden, art), r = f(t.objectStore(laden)); t.oncomplete = () => ok(r?.result); t.onabort = t.onerror = () => fehler(t.error || new Error('Speichern auf dem Gerät fehlgeschlagen.')); }); };
export const alleAuftraege = () => tu('auftraege', 'readonly', s => s.getAll());
export const speichereAuftrag = a => tu('auftraege', 'readwrite', s => s.put(a));
export const wert = k => tu('werte', 'readonly', s => s.get(k));
export const setzeWert = (k, v) => tu('werte', 'readwrite', s => s.put(v, k));
export const foto = f => tu('fotos', 'readonly', s => s.get(f));
export const speichereFoto = x => tu('fotos', 'readwrite', s => s.put(x));
export const loescheFoto = f => tu('fotos', 'readwrite', s => s.delete(f));
export async function loescheAuftrag(id) {
  const d = await auf();
  return new Promise((ok, fehler) => {
    const t = d.transaction(['auftraege', 'fotos'], 'readwrite');
    t.objectStore('auftraege').delete(id);
    t.objectStore('fotos').index('auftrag').openKeyCursor(IDBKeyRange.only(id)).onsuccess = e => { const c = e.target.result; if (c) { t.objectStore('fotos').delete(c.primaryKey); c.continue(); } };
    t.oncomplete = () => ok(); t.onerror = () => fehler(t.error);
  });
}
