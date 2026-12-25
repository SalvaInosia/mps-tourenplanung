import test from 'node:test'; import assert from 'node:assert/strict';
import * as K from '../src/kern.js'; import { DEMO_AUFTRAG } from '../src/demo.js'; import { zip } from '../src/zip.js';
import { eingabenAus, zeitAus } from './umkehr.js';
const jetzt = new Date(2027, 0, 15, 11, 30, 5), d = '15.01.2027 09:12', alt = '0001-400-000004711';
const tausch = () => ({ art: 'bestand', id: alt, typ: '400', status: '1', ausbau: '15.01.2027', stand: '190.500', grund: 'Eichtausch', code: '', memo: 'Ventil & Hahn <ok>', datum: d, fotos: [{ f: 'ZTA-A-2026-9001-1.jpg', d }],
  zt: { nr: '012345678', raum: 'BA', zi: '', einbau: '15.01.2027', stand: '0.000', name: 'Zähler neu', herst: 'Musterwerk', key: 'K1', ejahr: '2027', barcode: '12345678', fotos: [] } });
const opt = { mitaNr: '7', jetzt, datei: 'ZTA-A-2026-9001.XML' };
test('Tausch steht mit altem und neuem Zähler im Rücklauf', () => {
  const r = K.erzeugeRuecklauf(DEMO_AUFTRAG, { memo: '', ne: { '0001': { datum: d, stat: 1, code: 'N003', memo: '', geraete: [tausch()] } } }, opt);
  assert.equal(r.datei, 'ZTA-A-2026-9001_2027-01-15-11-30-05.XML');
  assert.match(r.xml, /<AUSBAU_STD>190\.500<\/AUSBAU_STD><AUSBAU_GRD>Eichtausch</); assert.match(r.xml, /<AA_ZT_METER ID="0001-400-012345678">/); assert.match(r.xml, /Ventil &amp; Hahn &lt;ok&gt;/);
  assert.match(r.xml, /<BARCODE DEVICE="12345678" STATUS="Barcode okay">12345678</); assert.deepEqual(K.fotosImXml(r.xml), ['ZTA-A-2026-9001-1.jpg']);
});
test('Rücklauf zurückgelesen und neu erzeugt ergibt dieselbe Datei', () => {
  const r = K.erzeugeRuecklauf(DEMO_AUFTRAG, { memo: 'x', ne: { '0001': { datum: d, stat: 1, code: '', memo: '', geraete: [tausch()] } } }, opt), u = eingabenAus(DEMO_AUFTRAG, r.xml);
  assert.equal(K.erzeugeRuecklauf(DEMO_AUFTRAG, u.erf, { ...u.opt, jetzt: zeitAus(r.datei), datei: opt.datei }).xml, r.xml);
});
test('Erneuter Durchgang über einen schon gefüllten Auftrag verdoppelt nichts', () => {
  const erf = { memo: '', ne: { '0001': { datum: d, stat: 1, code: '', memo: '', geraete: [tausch()] } } }, r = K.erzeugeRuecklauf(DEMO_AUFTRAG, erf, opt);
  assert.equal(K.erzeugeRuecklauf(r.xml, erf, opt).xml, r.xml);
});
test('Teilabschluss trennt fertige und offene Nutzeinheiten ohne Überschneidung', () => {
  const erf = { memo: '', ne: { '0001': { datum: d, stat: 1, code: '', memo: '', geraete: [tausch()] } } }, ids = x => [...x.matchAll(/<AA_NE ID="(\d+)"/g)].map(m => m[1]);
  assert.deepEqual(ids(K.erzeugeRuecklauf(DEMO_AUFTRAG, erf, { ...opt, teil: true }).xml), ['0001']); assert.deepEqual(ids(K.restAuftrag(DEMO_AUFTRAG, erf).xml), ['0002', '0003']);
});
test('Gesperrte Fälle: Prüfauftrag, fehlende Monteur-Nummer, defekte Datei', () => {
  assert.throws(() => K.erzeugeRuecklauf(DEMO_AUFTRAG.replace('<TYP>2<', '<TYP>4<'), K.leer(), opt), /nicht unterstützt/); assert.throws(() => K.erzeugeRuecklauf(DEMO_AUFTRAG, K.leer(), { ...opt, mitaNr: '' }), /Monteur-Nummer/); assert.throws(() => K.leseAuftrag(DEMO_AUFTRAG.slice(0, 900)), /unvollständig/);
});
test('Pflichtangaben und Warnungen', () => {
  const a = K.leseAuftrag(DEMO_AUFTRAG), p = x => K.pruefeGeraet(a, { ne: {} }, '0001', { ...tausch(), ...x });
  assert.deepEqual(p({}).fehler, []); assert.match(p({ stand: '' , memo: '' }).fehler.join(), /Ausbaustand/); assert.match(p({ stand: '10.000' }).hinweise.join(), /kleiner/); assert.match(p({ status: '5', memo: '' }).fehler.join(), /Warum/); assert.match(p({ zt: { ...tausch().zt, nr: '000004712', } }).fehler.join(''), /^$/); assert.match(p({ zt: { ...tausch().zt, nr: '000004711' } }).fehler.join(), /dieselbe Nummer/);
});
test('Zahlen, Nummern und Barcodes', () => {
  assert.equal(K.stand('1.234,5'), '1234.500'); assert.equal(K.stand('12a'), null); assert.equal(K.stand(''), ''); assert.equal(K.geraeteNr('4711'), '000004711'); assert.equal(K.barcode('0780945171').nr, '78094517'); assert.equal(K.barcode('0780945172'), null);
});
test('ZIP ist lesbar', async () => {
  const { unzipSync, strFromU8 } = await import('fflate').catch(() => ({})); const b = new Uint8Array(await zip([{ name: 'ä.xml', daten: new TextEncoder().encode('hallo') }]).arrayBuffer());
  if (unzipSync) assert.equal(strFromU8(unzipSync(b)['ä.xml']), 'hallo'); else assert.equal(b[0], 0x50);
});
