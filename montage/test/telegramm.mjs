// Baut Funktelegramme zum Testen, mit erfundenen Nummern und Werten
import { createCipheriv } from 'node:crypto'; import { crc } from '../src/funk.js';
export const KEY = '000102030405060708090A0B0C0D0E0F', FALSCH = 'FF'.repeat(16);
const hx = s => [...Buffer.from(s.replace(/\s/g, ''), 'hex')], m = h => { const v = [...h].reduce((a, c) => a << 5 | (c.charCodeAt(0) - 64), 0); return [v & 255, v >> 8]; }, nrB = n => hx(n).reverse();
const bcd = (n, l = 4) => hx(String(n).padStart(l * 2, '0')).reverse(), dat = (j, mo, t) => [t | (j & 7) << 5, mo | (j >> 3) << 4], aes = (k, iv, d) => { const c = createCipheriv('aes-128-cbc', Buffer.from(k, 'hex'), Buffer.from(iv)).setAutoPadding(false); return [...c.update(Buffer.from(d)), ...c.final()]; };
const mitL = b => Uint8Array.from([b.length, ...b]);
// Mode 5, kurzer Kopf: HKV mit Stand, Stichtag und Monatswert
export function mode5({ h = 'EFE', nr = '12345678', art = 8, stand = 242, stich = 373, key = KEY, acc = 0x41 } = {}) {
  const a = [...m(h), ...nrB(nr), 1, art]; let d = [0x2f, 0x2f, 0x0c, 0x6e, ...bcd(stand), 0x4c, 0x6e, ...bcd(stich), 0x42, 0x6c, ...dat(26, 12, 31), 0xcc, 0x08, 0x6e, ...bcd(200), 0xc2, 0x08, 0x6c, ...dat(27, 1, 31), 0x04, 0x6d, 15, 10, ...dat(27, 2, 3)]; while (d.length % 16) d.push(0x2f);
  return mitL([0x44, ...a, 0x7a, acc, 0, (d.length / 16) << 4, key ? 5 : 0, ...(key ? aes(key, [...a, ...Array(8).fill(acc)], d) : d)]);
}
// Qundis Walk-by, eigenes Format
export function qundis({ nr = '87654321', art = 6, stand = 28774, vif = 0x13, key = KEY, echt = art } = {}) {
  const a = [...m('QDS'), ...nrB(nr), 0x1a, art], d = [0x81, 0, 7, 0xc1, vif, 0xff, 0xff, ...bcd(stand), ...dat(26, 12, 31), ...bcd(25121), ...dat(27, 1, 31), ...bcd(28643), ...Array(24).fill(0), 0x2f], x = key ? aes(key, [...a.slice(0, 7), echt, ...Array(8).fill(0x2d)], d) : d;
  return mitL([0x44, ...a, 0x78, 0x0d, 0xff, 0x5f, 0x35, 0, 0x82, 0x2d, 0, key ? 0x35 : 0, ...x, 0x04, 0x6d, 15, 10, ...dat(27, 2, 3)]);
}
// Rahmen, wie Empfänger sie liefern
const zwei = c => [c >> 8, c & 255];
export const formatA = t => { const b = [...t.slice(0, 10), ...zwei(crc(t.slice(0, 10)))]; for (let i = 10; i < t.length; i += 16) { const s = t.slice(i, i + 16); b.push(...s, ...zwei(crc(s))); } return Uint8Array.from(b); };
export const formatB = t => { const b = [...t]; b[0] = t.length + 1; return Uint8Array.from([...b, ...zwei(crc(Uint8Array.from(b)))]); };
export const slip = t => Uint8Array.from([0xc0, 1, 9, ...[...t].flatMap(x => x === 0xc0 ? [0xdb, 0xdc] : x === 0xdb ? [0xdb, 0xdd] : [x]), 0xc0]);
// Ablesedatei im Aufbau der Engelmann-Software, verkürzt und erfunden: [eigen, Nummer, Medium, Hersteller, Wert, Stichtag]
export const ABL_KOPF = ['Number Building Unit', 'Description Building Unit', 'Number Meter', 'Unit Number', 'Unit Description', 'Comment Meter BO', 'Medium Code', 'Telegram Type', 'Billing Date', 'Billing Value', 'Billing Date Device', 'Billing Value Device', 'Billing Unit Device', 'Raw Data'];
export function ablCsv(l = [[1, '55000001', '0x06', 'QDS', '1,5'], [1, '55000002', '0x07', '', ''], [1, '01660208', '0x08', '', ''], [0, '55000002', '0x06', 'QDS', '12,345'], [0, '16602608', '0x08', 'QDS', '7'], [0, '99000001', '0x06', 'QDS', '3,2']]) {
  const t = [ABL_KOPF, ...l.map(([e, nr, m, h, w, d = '31.12.2025', roh = 'AB' + nr]) => [e ? 'L1' : '100', e ? 'Musterweg 1' : 'Unbekannte Nutzeinheit', nr, e ? '0001' : '', e ? 'EG Müller' : '', '0', m, h, '31.12.2025', w, w && d, w, w && 'm³ Volumen', h && roh, ...(h ? ['zusatz'] : [])])].map(z => z.join(';')).join('\r\n') + '\r\n'; return Uint8Array.from(t, c => c.charCodeAt(0));
}
