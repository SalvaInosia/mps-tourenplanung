import test from 'node:test'; import assert from 'node:assert/strict'; import { createCipheriv } from 'node:crypto';
import * as F from '../src/funk.js'; import { csv, rateSpalten, werteAus, herstAus } from '../src/tabelle.js'; import * as T from './telegramm.mjs';
const bund = async (o = {}) => ({ master: await Promise.all((o.master || []).map(async ([h, k]) => ({ h, ende: k.slice(-4), key: await F.baueKey(k) }))), geraet: await Promise.all((o.geraet || []).map(async ([h, nr, k]) => ({ h, nr, ende: k.slice(-4), key: await F.baueKey(k) }))) }), lies = async (t, b) => { b = await bund(b); return F.lies(t, o => F.waehle(b, o)); };
test('Mode 5: Schlüssel nach Gerätenummer, sonst Masterkey, sonst klare Meldung', async () => {
  const t = T.mode5(), a = await lies(t); assert.equal(a.status, 'fehlt'); assert.deepEqual([a.h, a.nr, F.artName(a.art)], ['EFE', '12345678', 'Heizkostenverteiler']); assert.equal((await lies(t, { master: [['EFE', T.FALSCH]] })).status, 'falsch');
  const b = await lies(t, { master: [['EFE', T.FALSCH], ['EFE', T.KEY]] }); assert.equal(b.status, 'ok'); assert.deepEqual([b.stand, b.einheit, b.stichtag, b.stichwert, b.monat, b.monatswert, b.zeit], [242, 'Einh.', '2026-12-31', 373, '2027-01-31', 200, '2027-02-03T10:15']); assert.deepEqual(b.mit, { art: 'master', h: 'EFE', ende: '0E0F' });
  assert.equal((await lies(t, { master: [['EFE', T.KEY]], geraet: [['', '12345678', T.KEY]] })).mit.art, 'geraet'); assert.equal((await lies(t, { geraet: [['EFE', '12345679', T.KEY]] })).status, 'fehlt'); assert.equal((await lies(t, { geraet: [['QDS', '12345678', T.KEY]] })).status, 'fehlt');
  // Gerät unter anderer Marke: Masterkey eines anderen Herstellers passt trotzdem
  assert.equal((await lies(t, { master: [['QDS', T.KEY]] })).status, 'ok'); assert.equal((await lies(T.mode5({ key: '' }))).stand, 242);
});
test('Schlüssel lassen sich nicht wieder auslesen', async () => { await assert.rejects(crypto.subtle.exportKey('raw', await F.baueKey(T.KEY))); });
test('Qundis Walk-by, offen und verschlüsselt', async () => {
  for (const key of ['', T.KEY]) { const r = await lies(T.qundis({ key }), { master: [['QDS', T.KEY]] }); assert.deepEqual([r.status, r.stand, r.einheit, r.stichtag, r.stichwert, r.monat, r.monatswert], [key ? 'ok' : 'offen', 28.774, 'm³', '2026-12-31', 25.121, '2027-01-31', 28.643]); }
  assert.equal((await lies(T.qundis())).status, 'fehlt'); assert.equal((await lies(T.qundis(), { master: [['QDS', T.FALSCH]] })).status, 'falsch'); assert.equal((await lies(T.qundis({ art: 0x37, vif: 0x06, stand: 3061, echt: 4 }), { master: [['QDS', T.KEY]] })).stand, 3061);
});
test('Mode 7 mit abgeleitetem Schlüssel', async () => {
  // Prüfwerte für CMAC aus RFC 4493
  const k = await F.baueKey('2b7e151628aed2a6abf7158809cf4f3c'); assert.equal(F.zuHex(await F.cmac(k, new Uint8Array(0))), 'BB1D6929E95937287FA37D129B756746'); assert.equal(F.zuHex(await F.cmac(k, F.ausHex('6bc1bee22e409f96e93d7e117393172a'))), '070A16B46B4D4144F79BDD9DD04A287C'); assert.equal(F.zuHex(await F.cmac(k, F.ausHex('6bc1bee22e409f96e93d7e117393172aae2d8a571e03ac9c9eb76fac45af8e5130c81c46a35ce411'))), 'DFA66747DE9AE63030CA32611497C827');
  const kopf = T.mode5().slice(1, 10), mcr = [1, 2, 3, 4], abl = await F.cmac(await F.baueKey(T.KEY), Uint8Array.from([0, ...mcr, ...kopf.slice(3, 7), 7, 7, 7, 7, 7, 7, 7])), d = Buffer.from('2f2f0c6e42020000' + '2f'.repeat(8), 'hex'), c = createCipheriv('aes-128-cbc', abl, Buffer.alloc(16)).setAutoPadding(false), x = c.update(d);
  const b = [...kopf, 0x90, 0x0f, 0x00, 0x2c, 0x25, ...mcr, ...Array(8).fill(0), 0x7a, 1, 0, 0x10, 7, 0x10, ...x]; assert.equal((await lies(Uint8Array.from([b.length, ...b]), { master: [['EFE', T.KEY]] })).stand, 242);
});
test('Telegramme aus verschiedenen Empfänger-Formaten finden, auch zerstückelt', () => {
  const t = [T.mode5(), T.qundis(), T.mode5({ nr: '11112222', acc: 0xc0 })], gl = l => assert.deepEqual(l.map(F.zuHex), t.map(F.zuHex)), text = l => new TextEncoder().encode(l.map(x => 'T1;' + F.zuHex(x) + ';-71\r\n').join(''));
  for (const [n, f] of [['roh', x => x], ['A', T.formatA], ['B', T.formatB], ['slip', T.slip]]) for (const stueck of [1, 7, 4000]) { const s = new F.Sammler(), aus = [], alles = t.flatMap(x => [0x55, 0xaa, ...f(x), 0x0d]); for (let i = 0; i < alles.length; i += stueck) aus.push(...s.gib(Uint8Array.from(alles.slice(i, i + stueck)))); aus.push(...s.pause()); try { gl(aus); } catch (e) { e.message = n + '/' + stueck + ' ' + e.message; throw e; } }
  for (const stueck of [5, 64]) { const s = new F.Sammler(), aus = [], alles = text(t); for (let i = 0; i < alles.length; i += stueck) aus.push(...s.gib(alles.slice(i, i + stueck))); aus.push(...s.pause()); gl(aus); }
  const s = new F.Sammler(); let n = 0, z = 7; for (let i = 0; i < 40; i++) n += s.gib(Uint8Array.from({ length: 500 }, () => (z = (z * 1103515245 + 12345) & 0x7fffffff) >> 16 & 255)).length; assert.ok(n < 3, 'Rauschen ergibt keine Geräte: ' + n);
});
test('Eingaben: Nummern und Schlüssel', () => {
  assert.equal(F.pruefeKey(' 0x00 01 02 03-04050607:08090a0b0c0d0e0f').k, T.KEY); for (const [x, re] of [['Y'.repeat(32), /„Y“/], ['1,2345E+31', /gerundet/], ['1.23E31', /gerundet/], ['1'.repeat(31), /führende Nullen/], ['AB', /2 statt 32/], ['', /fehlt/]]) assert.match(F.pruefeKey(x).fehler, re);
  assert.equal(F.funkNr('078094517').nr, '78094517'); assert.equal(F.funkNr('4711').nr, '00004711'); assert.deepEqual(F.funkNr('8 QDS 00 12345678'), { nr: '12345678', h: 'QDS' }); assert.equal(F.funkNr('abc'), null); assert.equal(F.funkNr('123456789'), null);
});
test('Schlüsselliste als CSV', () => {
  const z = csv(`\uFEFFHersteller;Serien-Nr.;Key\r\nQundis GmbH;"12345678";${T.KEY}\r\nWEH;4711;="${T.FALSCH}"\r\nWehrle;;${T.KEY}\r\nQundis;123;\r\nUnbekannt AG;5555;${T.KEY}\r\nQDS;12345678;${T.FALSCH}\r\n`), sp = rateSpalten(z), r = werteAus(z, sp); assert.deepEqual(sp, { key: 2, h: 0, nr: 1 });
  assert.deepEqual(r.gut, [{ h: 'QDS', nr: '12345678', k: T.KEY }, { h: 'WEH', nr: '00004711', k: T.FALSCH }, { h: 'WEH', nr: '', k: T.KEY }]); assert.deepEqual(r.schlecht.map(x => x.zeile), [5, 6, 7]); assert.doesNotMatch(JSON.stringify(r.schlecht), /0102|FFFF/);
  const o = csv(`12345678,${T.KEY}\n87654321,${T.FALSCH}`); assert.deepEqual(werteAus(o, rateSpalten(o), 'EFE').gut.map(x => [x.h, x.nr]), [['EFE', '12345678'], ['EFE', '87654321']]); assert.equal(herstAus('Müller electronic'), 'MEH');
});

test('Empfänger MBWBLUE: Befehle aus dem Handbuch, zerstückelte und gestörte Antworten', async () => {
  const M = await import('../src/mbw.js'), T = await import('./telegramm.mjs'), hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join(' ').toUpperCase();
  assert.deepEqual([0x09, 0x10, 0x40].map(c => hex(M.befehl(c))), ['01 FE 06 09 3F DE', '01 FE 06 10 45 09', '01 FE 06 40 E9 C0']);
  const lese = tel => M.befehl(0x10, Array.from({ length: 249 }, (_, i) => [tel.length + 8, 0, 0, 0, 0, 0, 0xff, 55, ...tel][i] ?? 0xaa)), q = [...T.qundis()], soll = [...new F.Sammler().gib(Uint8Array.from(T.formatA(q)))[0]];
  for (const [form, s] of [[q, q], [T.formatA(q), soll]]) for (const st of [1, 50, 999]) { const a = new M.Antworten(), alles = [1, 0xfe, 9, ...lese(form), 7, 1, ...M.befehl(0x10, Array(249).fill(0xff)), ...lese(form)], r = []; for (let i = 0; i < alles.length; i += st) r.push(...a.gib(Uint8Array.from(alles.slice(i, i + st)))); assert.deepEqual(r.map(x => { const t = M.telegramm(x); return t && [...t.t]; }), [s, null, s], 'Stück ' + st); }
});
