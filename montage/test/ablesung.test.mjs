import test from 'node:test'; import assert from 'node:assert/strict'; import { bereite, aehnlich } from '../src/ablesung.js'; import { ablCsv } from './telegramm.mjs';
const text = b => String.fromCharCode(...b).split('\r\n');
test('Kaltwasserzähler, der als Warmwasser funkt: Wert in die eigene Zeile, Code 0x07, doppelte Zeile weg, Rest unverändert', () => {
  const vor = ablCsv(), r = bereite(vor), a = text(vor), b = text(r.bytes); assert.deepEqual([r.eigen, r.fremd, r.gelesen, r.korrigiert.length, r.fehlt.length, r.pruefen.length], [3, 3, 2, 1, 1, 0]);
  assert.equal(b[2], 'L1;Musterweg 1;55000002;0001;EG Müller;0;0x07;QDS;31.12.2025;12,345;31.12.2025;12,345;m³ Volumen;AB55000002;zusatz'); assert.deepEqual([b[0], b[1], b[3], ...b.slice(4)], [a[0], a[1], a[3], ...a.slice(5)]);
  assert.deepEqual(r.fehlt[0].vorschlag, ['16602608']); assert.deepEqual([r.korrigiert[0].wert, r.korrigiert[0].von, r.korrigiert[0].medium, r.korrigiert[0].wer], ['12,345', '0x06', '0x07', 'EG Müller']);
  // Zweiter Durchlauf findet nichts mehr und ändert kein Byte
  const z = bereite(r.bytes); assert.equal(z.korrigiert.length, 0); assert.deepEqual(z.bytes, r.bytes);
});
test('Unklares wird nur gemeldet, nie übernommen', () => {
  const l = [[1, '55000001', '0x07', '', ''], [0, '55000001', '0x08', 'QDS', '5'], [1, '55000003', '0x07', '', ''], [0, '55000003', '0x06', 'QDS', '1'], [0, '55000003', '0x06', 'WEH', '2'], [1, '55000004', '0x07', '', ''], [0, '55000004', '0x06', 'WEH', ''], [1, '55000005', '0x07', '', ''], [1, '55000005', '0x07', '', ''], [0, '55000005', '0x06', 'QDS', '9'], [1, '55000006', '0x06', 'QDS', '4', '30.09.2025'], [1, '55000007', '0x08', 'WEH', '']], vor = ablCsv(l), r = bereite(vor);
  assert.deepEqual(r.bytes, vor); assert.equal(r.korrigiert.length, 0); assert.deepEqual(r.pruefen.map(x => x.nr), ['55000001', '55000003', '55000005', '55000005']); assert.deepEqual(r.verschluesselt.map(x => x.nr), ['55000004', '55000007']); assert.deepEqual(r.datum.map(x => x.ist), ['30.09.2025']);
});
test('Leere Spalte Billing Value bei vorhandenem Gerätewert wird gemeldet', () => {
  const v = Buffer.from(ablCsv([[1, '55000001', '0x07', 'WEH', '2,431']])).toString('latin1').replace(';31.12.2025;2,431;', ';31.12.2025;;'), r = bereite(Uint8Array.from(v, c => c.charCodeAt(0))); assert.deepEqual([r.gelesen, r.leer.length, r.leer[0].wert], [1, 1, '2,431']);
});
test('Ähnliche Nummern und falsche Dateien', () => {
  assert.deepEqual([aehnlich('01660208', '16602608'), aehnlich('12345678', '12354678'), aehnlich('12345678', '12345679'), aehnlich('12345678', '87654321'), aehnlich('12', '13')], [0, 1, 2, null, null]);
  assert.throws(() => bereite(new TextEncoder().encode('a;b\n1;2')), /keine Ablesedatei/); assert.throws(() => bereite(Uint8Array.of(0x50, 0x4b, 3)), /Excel/); const k = ablCsv(); assert.throws(() => bereite(Uint8Array.from([...k, 0x31, 0x3b, 0x32])), /unvollständig/);
});
