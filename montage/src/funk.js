// Funktelegramme von Zählern und Heizkostenverteilern (Wireless M-Bus, EN 13757 / OMS) erkennen, entschlüsseln und auswerten.
// Rein rechnend, ohne Oberfläche. Schlüssel kommen als CryptoKey herein, der sich benutzen, aber nicht auslesen lässt.
export const HERSTELLER = [['QDS', 'Qundis'], ['EFE', 'Engelmann'], ['SON', 'Sontex'], ['MEH', 'Müller-electronic'], ['WEH', 'Wehrle'], ['EIE', 'Ei Electronics'], ['KAM', 'Kamstrup'], ['LUG', 'Landis+Gyr'], ['DWZ', 'Lorenz'], ['DME', 'Diehl'], ['HYD', 'Hydrometer'], ['ZRI', 'Zenner'], ['ITW', 'Itron'], ['TCH', 'Techem'], ['IST', 'ista']];
export const herstName = c => HERSTELLER.find(x => x[0] === c)?.[1] || c || '';
export const herstCode = v => String.fromCharCode(...[10, 5, 0].map(s => 64 + ((v >> s) & 31)));
const ART = { 0x04: 'Wärmezähler', 0x0c: 'Wärmezähler', 0x0d: 'Wärme-/Kältezähler', 0x0a: 'Kältezähler', 0x0b: 'Kältezähler', 0x06: 'Warmwasserzähler', 0x07: 'Wasserzähler', 0x16: 'Kaltwasserzähler', 0x15: 'Heißwasserzähler', 0x08: 'Heizkostenverteiler', 0x1a: 'Rauchmelder', 0x1b: 'Raumsensor', 0x02: 'Stromzähler', 0x03: 'Gaszähler', 0x31: 'Funkmodul', 0x32: 'Funkmodul', 0x33: 'Funkmodul', 0x37: 'Funkmodul' };
export const artName = t => ART[t] || 'Gerät (Art ' + t.toString(16).padStart(2, '0') + ')';
export const zuHex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
export const ausHex = s => { const h = String(s).replace(/[^0-9a-f]/gi, ''), b = new Uint8Array(h.length >> 1); for (let i = 0; i < b.length; i++) b[i] = parseInt(h.substr(i * 2, 2), 16); return b; };

// ───────── Eingaben prüfen ─────────
// Gerätenummer im Funk: immer 8 Stellen. AbSys führt sie auch mit führenden Nullen, auf dem Gerät steht oft „8QDS0012345678“.
export function funkNr(t) {
  const s = String(t ?? '').toUpperCase().replace(/[^0-9A-Z]/g, ''), lang = s.match(/^\d?([A-Z]{3})\d{2}(\d{8})$/);
  if (lang) return { nr: lang[2], h: lang[1] };
  const z = s.replace(/^0+(?=\d)/, ''); return /^\d{4,8}$/.test(z) && +z ? { nr: z.padStart(8, '0'), h: '' } : null;
}
// Liefert { k } oder { fehler }. Gelöschte Nullen und gerundete Zahlen aus Excel fallen hier auf.
export function pruefeKey(t) {
  const roh = String(t ?? '').trim(); if (!roh) return { fehler: 'Schlüssel fehlt' };
  if (/^\d+([.,]\d+)?E[+-]?\d+$/i.test(roh)) return { fehler: 'Von Excel als Zahl gerundet, Spalte als Text formatieren' };
  const s = roh.replace(/^0x/i, '').replace(/[\s:-]/g, '').toUpperCase(), f = s.match(/[^0-9A-F]/);
  if (f) return { fehler: `Zeichen „${f[0]}“ ist nicht erlaubt, nur 0–9 und A–F` };
  if (s.length !== 32) return { fehler: `${s.length} statt 32 Zeichen${/^\d+$/.test(s) && s.length < 32 && s.length > 24 ? ', vermutlich fehlen führende Nullen' : ''}` };
  return { k: s };
}
export const baueKey = k => crypto.subtle.importKey('raw', ausHex(k), 'AES-CBC', false, ['encrypt', 'decrypt']);

// ───────── Prüfsumme und Rahmen ─────────
export function crc(b, von = 0, bis = b.length) { let c = 0; for (let i = von; i < bis; i++) { c ^= b[i] << 8; for (let k = 0; k < 8; k++) c = c & 0x8000 ? (c << 1) ^ 0x3d65 : c << 1; c &= 0xffff; } return c ^ 0xffff; }
const crcOk = (b, von, bis) => bis + 2 <= b.length && crc(b, von, bis) === (b[bis] << 8 | b[bis + 1]);
const bcdOk = (b, i, n) => { for (let k = 0; k < n; k++) if ((b[i + k] & 15) > 9 || b[i + k] >> 4 > 9) return false; return true; };
const CIS = new Set([0x69, 0x6a, 0x6b, 0x6e, 0x70, 0x71, 0x72, 0x73, 0x74, 0x78, 0x79, 0x7a, 0x7b, 0x7d, 0x7e, 0x7f, 0x8a, 0x8b, 0x8c, 0x8d, 0x8e, 0x8f, 0x90]);
const kopfOk = (b, i) => { const m = b[i + 2] | b[i + 3] << 8, h = herstCode(m); return b[i] >= 11 && [0x44, 0x46, 0x48, 0x08].includes(b[i + 1]) && !(m & 0x8000) && /^[A-Z]{3}$/.test(h) && bcdOk(b, i + 4, 4); };
const bekannt = h => HERSTELLER.some(x => x[0] === h);
// Sucht ab Stelle i ein Telegramm. { t, n } gefunden · 'mehr' es fehlen noch Bytes · null hier ist keins
function rahmen(b, i) {
  if (b.length - i < 12) return b[i] >= 11 && (b.length - i < 2 || [0x44, 0x46, 0x48, 0x08].includes(b[i + 1])) ? 'mehr' : null;
  if (!kopfOk(b, i)) return null;
  const L = b[i];
  // Format A: Prüfsumme nach den ersten 10 Bytes, dann nach je 16
  if (crcOk(b, i, i + 10)) {
    const t = [...b.subarray(i, i + 10)]; let p = i + 12, rest = L - 9;
    while (rest > 0) { const n = Math.min(16, rest); if (p + n + 2 > b.length) return 'mehr'; if (!crcOk(b, p, p + n)) return null; t.push(...b.subarray(p, p + n)); p += n + 2; rest -= n; }
    return { t: Uint8Array.from(t), n: p - i, crc: true };
  }
  // Format B: Prüfsumme am Ende (und nach 126 Bytes), die Länge zählt sie mit
  const ende = i + L + 1, erst = Math.min(ende, i + 128);
  if (ende <= b.length && L > 13 && crcOk(b, i, erst - 2) && (ende === erst || crcOk(b, erst, ende - 2))) { const t = [...b.subarray(i, erst - 2), ...(ende > erst ? b.subarray(erst, ende - 2) : [])]; t[0] = t.length - 1; return { t: Uint8Array.from(t), n: L + 1, crc: true }; }
  // Ohne Prüfsumme: Viele Empfänger prüfen selbst und geben nur den Inhalt weiter. Dann muss der Kopf besonders gut passen.
  if (!CIS.has(b[i + 10]) && !(bekannt(herstCode(b[i + 2] | b[i + 3] << 8)) && b[i + 10] >= 0xa0 && b[i + 10] <= 0xb7)) return null;
  return ende > b.length ? 'mehr' : { t: b.slice(i, ende), n: L + 1, crc: false };
}
// Anfang und Ende sind bekannt (Empfänger mit eigenem Protokoll): auch ohne Prüfsumme und mit fremder Kennung gültig
export function rahmenFest(b) { const r = rahmen(b, 0); return r && r !== 'mehr' ? r.t : b.length >= 12 && kopfOk(b, 0) && b.length >= b[0] + 1 ? b.slice(0, b[0] + 1) : null; }
// Zerlegt den Datenstrom eines Empfängers, dessen Rahmen wir nicht kennen: binär, SLIP oder Text in Hex
export class Sammler {
  constructor() { this.b = new Uint8Array(0); }
  gib(neu) { const x = new Uint8Array(this.b.length + neu.length); x.set(this.b); x.set(neu, this.b.length); this.b = x; return this.#suche(false); }
  // Nach einer Sendepause: angefangene Stücke, die nie fertig wurden, nicht länger abwarten
  pause() { const r = this.#suche(true); this.b = new Uint8Array(0); return r; }
  #suche(alles) {
    const aus = []; let i = 0, halt = -1, ab = 0;
    while (i < this.b.length) {
      let r = rahmen(this.b, i), roh = 0;
      if (r && r !== 'mehr' && !r.crc && this.b.subarray(0, i).includes(0xc0)) { const s = this.#slip(i); if (s) { r = s; roh = s.n; } else if (this.b.indexOf(0xc0, i) < 0 && this.b.subarray(i, i + r.n).some((c, k, x) => c === 0xdb && (k === x.length - 1 || x[k + 1] === 0xdc || x[k + 1] === 0xdd))) r = alles ? r : 'mehr'; }
      if (r === 'mehr' && !alles) { if (halt < 0) halt = i; i++; continue; }
      if (r && r !== 'mehr') { aus.push(r.t); i += roh || r.n; ab = i; halt = -1; continue; }
      i++;
    }
    for (const t of this.#text(alles)) aus.push(t);
    if (!this.textOffen) this.b = halt >= 0 ? this.b.slice(Math.max(ab, halt - 8)) : this.b.slice(Math.max(ab, this.b.length - 8));
    if (this.b.length > 4096) this.b = this.b.slice(-1024);
    return aus;
  }
  #slip(i) { const e = this.b.indexOf(0xc0, i); if (e < 0) return null; const x = []; let k = i; for (; k < e; k++) { if (this.b[k] === 0xdb && this.b[k + 1] === 0xdc) { x.push(0xc0); k++; } else if (this.b[k] === 0xdb && this.b[k + 1] === 0xdd) { x.push(0xdb); k++; } else x.push(this.b[k]); } if (x.length === e - i || x.length < x[0] + 1) return null; return { t: Uint8Array.from(x.slice(0, x[0] + 1)), n: e - i, crc: false }; }
  #text(alles) {
    this.textOffen = false; const b = this.b; if (b.length < 24) { this.textOffen = b.length > 0 && b.every(c => c > 8 && c < 127); return []; }
    if (!b.every(c => c > 8 && c < 127)) return []; const s = String.fromCharCode(...b), aus = []; let ab = 0;
    for (const z of s.matchAll(/(?<![0-9A-Fa-f])([0-9A-Fa-f]{2}(?:[ ]?[0-9A-Fa-f]{2}){11,})([^0-9A-Fa-f ]|$)/g)) {
      if (!z[2] && !alles) { ab = z.index; this.textOffen = true; break; }
      const h = ausHex(z[1]); for (let k = 0; k < h.length - 11; k++) { const r = rahmen(h, k); if (r && r !== 'mehr') { aus.push(r.t); break; } } ab = z.index + z[0].length;
    }
    if (ab) this.b = b.slice(ab); if (!this.textOffen && this.b.length) this.textOffen = true; return aus;
  }
}

// ───────── Entschlüsseln ─────────
const NULLIV = new Uint8Array(16);
const block = async (key, b) => new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv: NULLIV }, key, b)).slice(0, 16);
// Der Browser verlangt am Ende einen gültigen Füllblock. Er wird passend angehängt und danach wieder entfernt.
async function cbcRoh(key, iv, b) {
  const fuell = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv: b.slice(-16) }, key, new Uint8Array(0))), x = new Uint8Array(b.length + 16); x.set(b); x.set(fuell, b.length);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, key, x));
}
async function ctr(key, iv, b) { const aus = new Uint8Array(b.length), z = iv.slice(); for (let i = 0; i < b.length; i += 16) { const s = await block(key, z); for (let k = 0; k < 16 && i + k < b.length; k++) aus[i + k] = b[i + k] ^ s[k]; z[15]++; } return aus; }
const schieb = x => { const y = new Uint8Array(16); for (let i = 0; i < 16; i++) y[i] = x[i] << 1 | (x[i + 1] >> 7 || 0); if (x[0] & 0x80) y[15] ^= 0x87; return y; };
export async function cmac(key, m) {
  const k1 = schieb(await block(key, NULLIV)), k2 = schieb(k1), voll = m.length > 0 && m.length % 16 === 0, n = Math.max(1, Math.ceil(m.length / 16)), x = new Uint8Array(n * 16); x.set(m); if (!voll) x[m.length] = 0x80;
  const k = voll ? k1 : k2; for (let i = 0; i < 16; i++) x[(n - 1) * 16 + i] ^= k[i];
  const r = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv: NULLIV }, key, x)); return r.slice(n * 16 - 16, n * 16);
}

// ───────── Kopf lesen ─────────
const nrAus = (b, i) => zuHex([b[i + 3], b[i + 2], b[i + 1], b[i]]);
// Liest alles, was unverschlüsselt ist: Hersteller, Nummer, Art und Art der Verschlüsselung
export function kopf(t) {
  let p = 10; const o = { h: herstCode(t[2] | t[3] << 8), nr: nrAus(t, 4), ver: t[8], art: t[9], modus: 0, m: t.slice(2, 4), a: t.slice(4, 10), t };
  const ci = t[p];
  if (ci >= 0x8c && ci <= 0x8f) {
    const cc = t[p + 1]; p += 3; if (ci >= 0x8e) p += 8;
    if (ci === 0x8d || ci === 0x8f) { const sn = t.slice(p, p + 4); p += 4; if (t[p - 1] >> 5 === 1) { o.modus = 'ell'; o.iv = Uint8Array.from([...o.m, ...o.a, cc, ...sn, 0, 0, 0]); } o.ellCrc = true; }
    o.p = p; if (o.modus === 'ell') return o; if (o.ellCrc) p += 2;
  }
  return tpl(o, t, p);
}
function tpl(o, t, p) {
  if (t[p] === 0x90) { const L = t[p + 1], f = t[p + 2] | t[p + 3] << 8; let q = p + 4; if (f & 0x2000) q++; if (f & 0x0200) q += 2; if (f & 0x0800) { o.mcr = t.slice(q, q + 4); } p += 2 + L; }
  const ci = o.ci = t[p++];
  if (ci === 0x72 || ci === 0x73) { const fm = o.nr; o.a = t.slice(p, p + 4); o.m = t.slice(p + 4, p + 6); o.a = Uint8Array.from([...o.a, t[p + 6], t[p + 7]]); o.h = herstCode(o.m[0] | o.m[1] << 8); o.nr = nrAus(t, p); if (fm !== o.nr) o.modul = fm; o.ver = t[p + 6]; o.art = t[p + 7]; p += 8; }
  if ([0x72, 0x73, 0x7a, 0x7b].includes(ci)) {
    o.acc = t[p]; o.status = t[p + 1]; const cfg = t[p + 2] | t[p + 3] << 8; p += 4; o.modus = cfg >> 8 & 31; o.bloecke = cfg >> 4 & 15; if (o.modus === 7) p++;
    if (o.modus === 5 && !o.bloecke) o.modus = 0;
    // Mit Schlüssel angekündigt, aber offen gesendet
    if (t[p] === 0x2f && t[p + 1] === 0x2f) o.modus = 0;
  }
  o.p = p; return o;
}
// Entschlüsselt mit genau einem Schlüssel. null = passt nicht
async function oeffne(o, key) {
  const { t } = o;
  if (o.modus === 'ell') { const x = await ctr(key, o.iv, t.slice(o.p)); if (crc(x, 2) !== (x[0] | x[1] << 8)) return null; const neu = Uint8Array.from([...t.slice(0, o.p), ...x]), n = tpl({ ...o, modus: 0 }, neu, o.p + 2); return n.modus ? oeffne({ ...n, t: neu }, key) : { ...n, t: neu }; }
  const n = o.bloecke ? o.bloecke * 16 : (t.length - o.p) & ~15, c = t.slice(o.p, o.p + n); if (!n || c.length < n) return null; let k = key, iv = NULLIV;
  if (o.modus === 5) iv = Uint8Array.from([...o.m, ...o.a, ...Array(8).fill(o.acc)]);
  else if (o.modus === 7) { if (!o.mcr) return null; const abl = await cmac(key, Uint8Array.from([0, ...o.mcr, ...o.a.slice(0, 4), 7, 7, 7, 7, 7, 7, 7])); k = await crypto.subtle.importKey('raw', abl, 'AES-CBC', false, ['encrypt', 'decrypt']); }
  else return null;
  const x = await cbcRoh(k, iv, c); if (x[0] !== 0x2f || x[1] !== 0x2f) return null;
  return { ...o, t: Uint8Array.from([...t.slice(0, o.p), ...x, ...t.slice(o.p + n)]) };
}

// ───────── Inhalt lesen ─────────
const LEN = [0, 1, 2, 3, 4, 4, 6, 8, 0, 1, 2, 3, 4, -1, 6, -2];
const zahl = (b, i, n, bcd) => { if (bcd) { let s = zuHex([...b.subarray(i, i + n)].reverse()), neg = s[0] === 'F'; if (neg) s = s.slice(1); return /^\d+$/.test(s) ? (neg ? -1 : 1) * +s : null; } let v = 0n; for (let k = n - 1; k >= 0; k--) v = v << 8n | BigInt(b[i + k]); return Number(BigInt.asIntN(n * 8, v)); };
const zz = n => String(n).padStart(2, '0');
// Datum Typ G (2 Bytes) und Zeitpunkt Typ F (4 Bytes). Ungültig oder „noch keins“ → ''
// Jahr 127 heißt „jedes Jahr“, dann nur Monat und Tag
export const datumG = (a, b) => { const t = a & 31, m = b & 15, j = (a >> 5) | (b >> 4) << 3; return !t || !m || m > 12 || j > 99 && j !== 127 ? '' : `${j === 127 ? '-' : '20' + zz(j)}-${zz(m)}-${zz(t)}`; };
const zeitF = b => { const d = datumG(b[2], b[3]); return d && !(b[0] & 0x80) ? `${d}T${zz(b[1] & 31)}:${zz(b[0] & 63)}` : d; };
const formate = new Map();
function groesse(vif, ext) {
  const v = vif & 0x7f, r = (n, e) => ({ art: 'stand', einheit: e, f: n });
  if (v < 0x08) return r(10 ** ((v & 7) - 6), 'kWh'); if (v < 0x10) return r(10 ** ((v & 7) - 6) / 3.6, 'kWh'); if (v < 0x18) return r(10 ** ((v & 7) - 6), 'm³');
  if (v === 0x6e) return r(1, 'Einh.'); if (v === 0x6c) return { art: 'datum' }; if (v === 0x6d) return { art: 'zeit' };
  if (vif === 0xfb && (ext[0] & 0x7e) === 0) return r(ext[0] & 1 ? 1000 : 100, 'kWh'); if (vif === 0xfb && (ext[0] & 0x7e) === 8) return r(10 ** (ext[0] & 1) / 0.036, 'kWh'); if (vif === 0xfb && (ext[0] & 0x7c) === 0x0c) return r(10 ** ((ext[0] & 3) - 1) * 1.163, 'kWh'); if (vif === 0xfd && (ext[0] & 0x7f) === 0x17) return { art: 'fehler' };
  return { art: '' };
}
function saetze(b, p, format) {
  const l = [], fb = []; let q = 0; const lies = () => { const x = format ? format[q++] : b[p++]; if (!format) fb.push(x); return x; };
  while (format ? q < format.length : p < b.length) {
    const dif = lies(); if (dif === 0x2f) { fb.pop(); continue; } if (dif === 0x0f || dif === 0x1f) { l.eigen = b.slice(p); break; } if ((dif & 15) === 15) continue; if (dif === undefined) break;
    let lager = dif >> 6 & 1, tarif = 0, unter = 0, e = dif, k = 0; while (e & 0x80 && k < 10) { e = lies(); lager |= (e & 15) << (1 + 4 * k); tarif |= (e >> 4 & 3) << (2 * k); unter |= (e >> 6 & 1) << k; k++; }
    const vif = lies(), ext = []; e = vif; if (vif === 0x7c || vif === 0xfc) { const n = lies(); for (let i = 0; i < n; i++) lies(); }
    while (e & 0x80 && ext.length < 10) { e = lies(); ext.push(e); }
    const d = dif & 15; let n = LEN[d]; if (n === -1) { n = b[p++]; if (n > 0xbf) n = n < 0xd0 ? n - 0xc0 : n < 0xe0 ? n - 0xd0 : n - 0xe0; } if (n < 0 || p + n > b.length || vif === undefined) break;
    const g = groesse(vif, ext), roh = b.subarray(p, p + n), s = { lager, tarif, unter, momentan: (dif >> 4 & 3) === 0, zusatz: (vif === 0xfb || vif === 0xfd ? ext.slice(1) : ext).map(x => x & 0x7f), ...g, eigen: d === 13 };
    if (g.art === 'datum' && n === 2) s.wert = datumG(roh[0], roh[1]); else if (g.art === 'zeit' && n === 4 || g.art === 'datum' && n === 4) s.wert = zeitF(roh); else if (g.art === 'zeit' && n === 6) s.wert = zeitF([roh[1], roh[2], roh[3], roh[4]]);
    else if (n && d !== 13) { const z = d === 5 ? new DataView(roh.slice().buffer).getFloat32(0, true) : zahl(b, p, n, d >= 9); s.wert = z === null ? null : g.f ? Math.round(z * g.f * 1e6) / 1e6 : z; }
    if (d === 13) s.roh = roh.slice(); s.vif = vif; l.push(s); p += n;
  }
  if (!format && fb.length && !l.eigen) formate.set(crc(Uint8Array.from(fb)), fb);
  return l;
}
// Qundis Walk-by, eigenes Format, Aufbau an öffentlichen Beispielen nachvollzogen: 00 82 Zähler 00 Art, dann 48 Bytes, bei Art 35 verschlüsselt.
// Darin ab 3: Größe, Fehlerdatum, Stand, Stichtag + Wert, Monatsende + Wert (je 4 Bytes dezimal)
const qdsZu = r => r?.length >= 53 && r[1] === 0x82 && r[4] === 0x35;
function qundis(r) {
  if (!r || r.length < 28 || r[1] !== 0x82) return null; const g = groesse(r[9], []); if (g.art !== 'stand' || r[7] & 0xf8) return null;
  const w = k => { const z = bcdOk(r, 5 + k, 4) ? zahl(r, 5 + k, 4, true) : null; return z === null ? null : Math.round(z * g.f * 1e6) / 1e6; }, stand = w(7); if (stand === null) return null;
  const x = { stand, einheit: g.einheit, stichtag: datumG(r[16], r[17]), stichwert: w(13), monat: datumG(r[22], r[23]), monatswert: w(19) }; if (!x.stichtag) x.stichwert = null; if (!x.monat) x.monatswert = null; return x;
}
const qdsBlock = o => o.h === 'QDS' && o.ci === 0x78 ? saetze(o.t, o.p).find(s => s.eigen && s.roh)?.roh : null;
async function qdsOeffne(o, r, key) {
  const x = await cbcRoh(key, Uint8Array.from([...o.t.slice(2, 10), ...Array(8).fill(r[2])]), r.slice(5, 53)), neu = r.slice();
  // Funkmodule melden sich als Art 37, verschlüsselt wird mit der Art des Zählers. Sie steckt nur in der letzten Stelle des Stands.
  const v = x[4] & 0x7f; if (o.t[9] === 0x37) x[7] ^= 0x37 ^ (v < 0x10 ? 4 : v === 0x6e ? 8 : 7);
  neu.set(x, 5); neu[4] = 0; return x[47] === 0x2f && qundis(neu) ? neu : null;
}
function werte(o) {
  const { t } = o; let l;
  if ([0x73, 0x7b, 0x79].includes(o.ci)) { let p = o.p; while (t[p] === 0x2f) p++; const f = formate.get(t[p] | t[p + 1] << 8); if (!f) return { offen: 'Kurztelegramm, wartet auf das vollständige' }; l = saetze(t, p + 4, f); }
  else if ([0x72, 0x7a, 0x78].includes(o.ci)) l = saetze(t, o.p); else return { offen: 'Herstellereigenes Format' };
  const haupt = l.filter(s => s.art === 'stand' && s.wert !== null && !s.tarif && !s.unter && s.momentan && !s.zusatz.some(x => x >= 0x3b && x <= 0x3c)), waerme = [4, 12, 13].includes(o.art) && haupt.some(s => s.einheit === 'kWh'), jetzt = haupt.find(s => !s.lager && (!waerme || s.einheit === 'kWh')), alt = haupt.filter(s => s.lager && (!jetzt || s.einheit === jetzt.einheit));
  const dat = n => l.find(s => s.art === 'datum' && s.lager === n)?.wert || '', x = { stand: jetzt?.wert ?? null, einheit: jetzt?.einheit || alt[0]?.einheit || '', zeit: l.find(s => s.art === 'zeit' && !s.lager)?.wert || '', stichtag: '', stichwert: null, fehler: l.find(s => s.art === 'fehler' && !s.lager)?.wert || 0 };
  const st = alt.find(s => s.lager === 1); if (st && dat(1)) { x.stichtag = dat(1); x.stichwert = st.wert; }
  const mon = alt.filter(s => s.lager > 1 && /^20/.test(dat(s.lager))).sort((a, b) => dat(b.lager).localeCompare(dat(a.lager)))[0]; if (mon) { x.monat = dat(mon.lager); x.monatswert = mon.wert; }
  const eig = l.find(s => s.eigen && s.roh)?.roh, q = o.h === 'QDS' && eig && qundis(o.qds || eig); if (q) return { ...x, ...q };
  if (x.stand === null && x.stichwert === null) x.offen = o.art === 0x1a ? '' : l.eigen || eig ? 'Herstellereigenes Format' : 'Kein Stand enthalten'; return x;
}
// schluessel(kopf) liefert [{ key, art: 'geraet'|'master', h, ende }] in der Reihenfolge der Versuche
export async function lies(t, schluessel = () => []) {
  const o = kopf(t), r = { h: o.h, nr: o.nr, art: o.art, ver: o.ver, geschuetzt: !!o.modus, status: 'offen', ...(o.modul ? { modul: o.modul } : {}) };
  const roh = !o.modus && qdsBlock(o);
  if (qdsZu(roh)) {
    r.geschuetzt = true; const l = schluessel(o); for (const s of l) { const q = await qdsOeffne(o, roh, s.key).catch(() => null); if (q) return { ...r, status: 'ok', mit: { art: s.art, h: s.h, ende: s.ende }, ...werte({ ...o, qds: q }) }; }
    return { ...r, status: l.length ? 'falsch' : 'fehlt' };
  }
  if (!o.modus) return { ...r, ...werte(o) };
  if (!['ell', 5, 7].includes(o.modus)) return { ...r, status: 'unbekannt', offen: 'Verschlüsselung ' + o.modus + ' wird nicht unterstützt' };
  const l = schluessel(o); for (const s of l) { const x = await oeffne(o, s.key).catch(() => null); if (x) return { ...r, status: 'ok', mit: { art: s.art, h: s.h, ende: s.ende }, ...werte(x) }; }
  return { ...r, status: l.length ? 'falsch' : 'fehlt' };
}
// Reihenfolge: Einzelschlüssel der Nummer, Masterkey des Herstellers, übrige Masterkeys (Geräte unter anderer Marke)
export const waehle = (bund, o) => { const g = bund.geraet.filter(x => (x.nr === o.nr || x.nr === o.modul) && (!x.h || x.h === o.h)), m = bund.master, als = (l, art) => l.map(x => ({ ...x, art })); return [...als(g, 'geraet'), ...als([...m.filter(x => x.h === o.h), ...m.filter(x => x.h !== o.h)], 'master')]; };
