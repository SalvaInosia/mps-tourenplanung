// Bluetooth-Empfänger MBWBLUE (laut Betreiber auch der Sontex 637). Er sendet nichts von selbst: Jedes Telegramm wird einzeln abgefragt.
// Aufbau: 01 FE Länge Befehl [Daten] Prüfsumme(2). Die Länge zählt alles mit.
import { crc, rahmenFest } from './funk.js';
const summe = (b, bis) => crc(b, 0, bis) ^ 0xffff, LESEN = 0x10, VERSION = 0x09;
export function befehl(cd, daten = []) { const b = [1, 0xfe, daten.length + 6, cd, ...daten], s = summe(b, b.length); return Uint8Array.from([...b, s >> 8, s & 255]); }
// Zerlegt den Datenstrom in Antworten { cd, daten, roh }. Nach einem Übertragungsfehler geht es beim nächsten gültigen Anfang weiter.
export class Antworten {
  constructor() { this.b = new Uint8Array(0); }
  leeren() { this.b = new Uint8Array(0); }
  gib(neu) {
    let b = new Uint8Array(this.b.length + neu.length); b.set(this.b); b.set(neu, this.b.length); const aus = [];
    for (let i = 0; ; ) {
      while (i < b.length && !(b[i] === 1 && (i + 1 >= b.length || b[i + 1] === 0xfe))) i++;
      if (b.length - i < 4) { b = b.slice(i); break; }
      const n = b[i + 3] === 0x40 ? 0x128 : b[i + 2]; if (n < 6) { i++; continue; } if (b.length - i < n) { b = b.slice(i); break; }
      const r = b.slice(i, i + n); if (summe(r, n - 2) !== (r[n - 2] << 8 | r[n - 1])) { i++; continue; }
      aus.push({ cd: r[3], daten: r.slice(4, n - 2), roh: r }); i += n;
    }
    this.b = b; return aus;
  }
}
// Antwort auf „Telegramm lesen“: Länge, 5 Zeitbytes, Akku-Kennzeichen, Empfangsstärke, Telegramm. FF oder 0 am Anfang = gerade nichts da.
export function telegramm(a) {
  if (a.cd !== LESEN) return null; const d = a.daten, n = d[0]; if (n === 0xff || n < 20 || n > d.length) return null;
  return { t: rahmenFest(d.slice(8, n)), akkuLeer: d[6] === 0xfe, staerke: d[7] };
}
export const version = a => a.cd === VERSION && a.daten.length === 5 ? { v: a.daten[0] + '.' + [...a.daten.slice(1, 4)].join(''), mhz: a.daten[4] === 0x51 ? 434 : 868 } : null;
// Fragt den Empfänger laufend ab. sende(bytes) schreibt, laeuft() sagt, ob die Verbindung noch steht.
export function abfrage({ sende, laeuft, melde, pause = 250, frist = 1500 }) {
  const strom = new Antworten(); let warte = null, kennt = false, leer = 0;
  const frage = async cd => { const ok = new Promise(f => { warte = { cd, f }; }); await sende(befehl(cd)); let uhr; const r = await Promise.race([ok, new Promise(f => { uhr = setTimeout(() => f(null), frist); })]); clearTimeout(uhr); warte = null; if (!r) strom.leeren(); return r; };
  const ruhe = ms => new Promise(f => setTimeout(f, ms));
  (async () => {
    while (laeuft()) {
      if (!kennt) { const r = await frage(VERSION), v = r && version(r); if (v) { kennt = true; leer = 0; melde({ version: v }); } else { if (++leer === 3) melde({ stumm: true }); await ruhe(leer < 3 ? 300 : 5000); } continue; }
      const r = await frage(LESEN); if (!laeuft()) break;
      if (!r) { if (++leer >= 5) { kennt = false; leer = 0; } continue; } leer = 0;
      const t = telegramm(r); if (t) melde({ ...t, roh: r.roh }); else await ruhe(pause);
    }
  })().catch(e => melde({ fehler: e }));
  // true, sobald der Empfänger das Protokoll spricht: dann braucht es die allgemeine Suche im Datenstrom nicht mehr
  return b => { for (const a of strom.gib(b)) if (warte && a.cd === warte.cd) warte.f(a); return kennt; };
}
