// Regeln für Messstellen ohne Zähler
import test from 'node:test'; import assert from 'node:assert/strict'; import * as O from '../src/ohne.js'; import * as K from '../src/kern.js'; import { DEMO_AUFTRAG } from '../src/demo.js';
test('Nummer: vierstellige Einheit, laufend, vorhandene Schätzzähler zählen mit', () => {
  assert.equal(O.nummer('0003', [], []), 'S0003Z01'); assert.equal(O.nummer('0003', [{ NR: '0S0003Z01' }, { NR: '000004711' }], [{ nr: 'S0003Z02' }]), 'S0003Z03'); assert.equal(O.nummer('0003', [{ NR: 'S0004Z07' }]), 'S0003Z01'); assert.equal(O.nummer('2000', [], [{ nr: 'S2000Z09' }]), 'S2000Z10');
});
test('Pflichtangaben und Maße', () => {
  const o = { typ: '300', nr: 'S0001Z01', fotos: [] }; assert.equal(O.fehlt(o).length, 4); Object.assign(o, { raum: 'BA', grund: 'Anderer Grund', nach: 'ja', fotos: [{ f: 'a.jpg' }] }); assert.deepEqual(O.fehlt(o), ['Grund']); o.text = 'Denkmalschutz'; assert.deepEqual(O.fehlt(o), []); assert.equal(O.masse(o), '');
  Object.assign(o, { typ: '100' }); assert.deepEqual(O.fehlt(o), ['Zugang zum Heizkörper']); o.zug = 'ja'; assert.match(O.masse(o), /nicht vollständig/); Object.assign(o, { b: '80', h: '60', t: '10' }); assert.equal(O.masse(o), '80 × 60 × 10 cm'); o.zug = 'nein'; assert.match(O.masse(o), /nicht zugänglich/);
});
test('Geht immer ins Büro, aber nicht in die Datei für AbSys', () => {
  const d = K.leseAuftrag(DEMO_AUFTRAG), erf = { memo: '', gtw: [], ne: { '0003': { datum: '15.01.2027 09:00', stat: 1, code: '', memo: '', geraete: [] } } }, vor = K.erzeugeRuecklauf(DEMO_AUFTRAG, erf, { mitaNr: '7', jetzt: new Date(2027, 0, 15), datei: 'ZTA-A-2026-9001.XML' }).xml;
  erf.ne['0003'].ohne = [{ uid: 'u', nr: 'S0003Z01', typ: '300', raum: 'BA', grund: 'Kein Platz', nach: 'nein', fotos: [{ f: 'ZTA-A-2026-9001-OZ-1.jpg', d: 'x' }], ok: true }];
  assert.deepEqual(K.pruefeAuftrag(d, erf), [{ ne: '0003', nr: 'S0003Z01', art: 'ohne', text: 'Warmwasserzähler fehlt, Schätzzähler nötig: Kein Platz' }]); assert.equal(K.erzeugeRuecklauf(DEMO_AUFTRAG, erf, { mitaNr: '7', jetzt: new Date(2027, 0, 15), datei: 'ZTA-A-2026-9001.XML' }).xml, vor);
});
