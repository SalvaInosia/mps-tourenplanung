import test from 'node:test'; import assert from 'node:assert/strict';
import * as K from '../src/kern.js'; import { DEMO_AUFTRAG, DEMO_STAMM } from '../src/demo.js'; import { zip } from '../src/zip.js';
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
const bild = [{ f: 'ZTA-A-2026-9001-2.jpg', d }], neuZt = x => ({ ...tausch().zt, fotos: bild, key: 'DEMO-KWZ-80', ...x });
const pruef = (x = {}, zt = {}, erf = { ne: {} }) => K.pruefeGeraet(K.leseAuftrag(DEMO_AUFTRAG), erf, '0001', { ...tausch(), zt: neuZt(zt), ...x });
const arten = p => p.buero.map(x => x.art);
test('Pflichtangaben halten das Gerät offen', () => {
  assert.deepEqual(pruef(), { fehler: [], hinweise: [], buero: [] });
  for (const [x, zt, r] of [[{ stand: '' }, {}, /Ausbaustand fehlt/], [{ fotos: [] }, {}, /alten Gerät mit Stand/], [{ status: '5', memo: '' }, {}, /Warum/], [{ status: '5', fotos: [] }, {}, /Beleg/], [{}, { fotos: [] }, /neuen Gerät mit Nummer/], [{}, { barcode: '' }, /eingetippt/], [{}, { nr: '000004711' }, /wieder montiert/], [{}, { typErkannt: true }, /bestätigen/], [{}, { key: 'K1' }, /Anderes Gerät als geplant/]]) assert.match(pruef(x, zt).fehler.join(), r);
  assert.deepEqual(pruef({}, { barcode: '', tippGrund: 'Barcode nicht lesbar' }).fehler, []);
});
test('Vorhandene Nummer lässt sich in der Einheit nicht neu anlegen', () => {
  const erf = { ne: { '0001': { geraete: [] } } }, neu = { art: 'neu', id: 'n', typ: '400', datum: d, memo: '', code: '', ...neuZt({ nr: '000004711' }) };
  assert.match(K.pruefeGeraet(K.leseAuftrag(DEMO_AUFTRAG), erf, '0001', neu).fehler.join(), /schon vorhanden/);
  const p = K.pruefeGeraet(K.leseAuftrag(DEMO_AUFTRAG), erf, '0001', { ...neu, nr: '000004721' }); assert.doesNotMatch(p.fehler.join(), /vorhanden/); assert.ok(arten(p).includes('doppelt'));
});
test('Auffälliges geht ins Büro, ohne den Monteur aufzuhalten', () => {
  for (const [x, zt, art] of [[{ stand: '10.000' }, {}, 'stand'], [{ stand: '', ohneStand: 'Nicht ablesbar' }, {}, 'stand'], [{}, { key: 'K1', abwGrund: 'Platz' }, 'geplant'], [{ wieder: true }, { nr: '000004711', barcode: '' }, 'wieder']]) { const p = pruef(x, zt); assert.deepEqual(p.fehler, []); assert.deepEqual(arten(p), [art]); }
});
test('Stichtagswert und Heizkörper', () => {
  const id = '0001-100-000008801', plan = DEMO_AUFTRAG, hkv = x => K.pruefeGeraet(K.leseAuftrag(plan), { ne: {} }, '0001', { ...tausch(), id, typ: '100', stand: '700', grund: 'Heizkörpertausch', stichWert: '500', stichDatum: '31.12.2026', hkGleich: true, zt: neuZt({ key: 'DEMO-HKV' }), ...x }).fehler.join();
  const hk = { grp: '1', art: 'PKKP', lang: '1200', hoch: '600', tief: '100', g: '33.3', ahkv: '1', fotos: bild };
  assert.equal(hkv({}), ''); assert.match(hkv({ stichWert: '' }), /Stichtagswert fehlt/); assert.equal(hkv({ stichWert: '', stichDatum: '', stichNein: true }), ''); assert.match(hkv({ hkGleich: false }), /unverändert/);
  assert.equal(hkv({ hkGleich: false, hk }), ''); assert.match(hkv({ hkGleich: false, hk: { ...hk, tief: 'd Profil' } }), /Bautiefe muss eine Zahl/); assert.match(hkv({ hkGleich: false, hk: { ...hk, fotos: [] } }), /Foto vom Heizkörper/);
  const rad = { ...hk, grp: '5', lang: '1200' }; assert.match(K.pruefeAufmass(rad).join(), /Anzahl der Glieder/); assert.deepEqual(K.pruefeAufmass({ ...rad, lang: '20' }), []);
  assert.equal(K.mass('33,3'), '33.3'); assert.equal(K.mass('50 of'), null);
});
test('Altgeräte müssen geklärt sein: nicht vorhanden, andere Nummer, anderer Grund', () => {
  const a = K.leseAuftrag(DEMO_AUFTRAG), id = '0001-100-000008801', p = x => K.pruefeGeraet(a, { ne: {} }, '0001', { art: 'bestand', id, typ: '100', datum: d, fotos: bild, ...x }), fort = { status: '2', fort: true, ausbau: '15.01.2027', grund: 'Heizkörpertausch ohne Altgerät' };
  assert.deepEqual(p(fort).fehler, []); assert.deepEqual(arten(p(fort)), ['fort']); assert.match(p({ ...fort, fotos: [] }).fehler.join(), /Foto der Stelle/);
  assert.match(p({ status: '5', code: 'M001', memo: 'x' }).fehler.join(), /Grund wählen/); assert.match(p({ status: '5', warum: 'Anderer Grund' }).fehler.join(), /beschreiben/); assert.deepEqual(p({ status: '5', warum: 'Nutzer lehnt ab' }).fehler, []);
  assert.match(p({ status: '4', nrFalsch: true }).fehler.join(), /Tatsächliche Nummer/); assert.deepEqual(arten(p({ status: '4', nrFalsch: true, nrIst: '9999' })), ['nummer']);
  // Neue ohne Vorgänger: jedes alte Gerät derselben Art braucht eine Angabe
  const neu = { art: 'neu', id: 'n', typ: '100', nr: '055555555', ok: true }, ne = g => K.pruefeNe(a, { ne: { '0001': { geraete: g } } }, '0001');
  assert.match(ne([neu]).fehler.join(), /8801/); const g = { art: 'bestand', id, ok: true, datum: d, ...fort }, r = ne([neu, g]); assert.deepEqual(r.fehler, []); assert.equal(r.zeilen.find(z => z.typ === '100').nach, 1);
  const x = K.erzeugeRuecklauf(DEMO_AUFTRAG, { ne: { '0001': { datum: d, stat: 1, geraete: [g] } } }, opt).xml; assert.match(x, /nicht mehr vorhanden, vor Ort geprüft/); assert.match(x, /<AUSBAU>15\.01\.2027<\/AUSBAU>\s*<FAKTOR>/);
});
test('Platzhalter aus AbSys', () => {
  const a = K.leseAuftrag(DEMO_AUFTRAG.replaceAll('000008801', '00000001#')), p = x => K.pruefeGeraet(a, { ne: {} }, '0001', { art: 'bestand', id: '0001-100-00000001#', typ: '100', datum: d, fotos: bild, zt: neuZt({ key: 'DEMO-HKV' }), hkGleich: true, ...x });
  const n = { status: '1', leer: true, ausbau: '15.01.2027', grund: 'Modernisierung' }; assert.match(p(n).fehler.join(), /Aufmaß fehlt/); assert.match(p({ status: '3' }).fehler.join(), /beendet werden/); assert.match(p({ ...n, leer: false }).fehler.join(), /Tatsächliche Nummer/); assert.match(p({ status: '4' }).fehler.join(), /Tatsächliche Nummer/); assert.deepEqual(p({ ...n, hkGleich: false, hk: { grp: '1', art: 'PKKP', lang: '1200', hoch: '600', tief: '100', g: '33.3', fotos: bild } }), { fehler: [], hinweise: [], buero: [] });
});
test('Bestand vorher und nachher', () => {
  const a = K.leseAuftrag(DEMO_AUFTRAG), hkv = { art: 'bestand', id: '0001-100-000008801', typ: '100', status: '5', code: 'M001', fotos: bild }, neu = { art: 'neu', id: 'n', typ: '100', nr: '055555555' }, erf = g => ({ ne: { '0001': { geraete: g } } });
  assert.deepEqual(K.pruefeNe(a, erf([tausch()]), '0001').buero, []);
  const p = K.pruefeNe(a, erf([hkv, neu]), '0001'); assert.deepEqual(p.zeilen.find(z => z.typ === '100'), { typ: '100', name: p.zeilen.find(z => z.typ === '100').name, vor: 1, nach: 2 }); assert.deepEqual(arten(p), ['bestand', 'vorgaenger']);
  assert.deepEqual(arten(K.pruefeNe(a, erf([{ ...hkv, status: '2' }]), '0001')), ['bestand']);
});
test('Wiedermontage mit A-Nummer aus dem Büro, schon ersetztes Gerät', () => {
  const X = DEMO_AUFTRAG.replaceAll('000004711', 'A12345678'), a = K.leseAuftrag(X), id = a.ne[0].geraete.find(x => x.NR === 'A12345678').id, g = (x, zt) => ({ ...tausch(), id, ...x, zt: neuZt(zt) }), p = (x, zt) => K.pruefeGeraet(a, { ne: {} }, '0001', g(x, zt));
  assert.equal(K.ohneA('A12345678'), '012345678'); assert.equal(K.geraeteNr('A2402'), 'A2402');
  assert.deepEqual(p({ wieder: true }, { nr: '012345678', barcode: '' }).fehler, []); assert.deepEqual(arten(p({ wieder: true }, { nr: '012345678', barcode: '' })), ['wiederA']);
  assert.match(p({ wieder: true }, { nr: 'A12345678', barcode: '' }).fehler.join(), /12345678 sein/); assert.match(p({}, { nr: '012345678' }).fehler.join(), /wieder montiert/);
  const x = K.erzeugeRuecklauf(X, { ne: { '0001': { datum: d, stat: 1, geraete: [g({ wieder: true }, { nr: '012345678' })] } } }, opt).xml; assert.match(x, /<NR>A12345678<[\s\S]*<AA_ZT_METER ID="0001-400-012345678">/);
  const b = K.leseAuftrag(DEMO_AUFTRAG); b.ne[0].geraete.find(q => q.NR === '000004711').ersetzt = '55555555 '.trim(); assert.ok(arten(K.pruefeGeraet(b, { ne: {} }, '0001', tausch())).includes('ersatz'));
});
test('Auffällig hoher Ausbaustand', () => {
  const p = (std, vj, s) => { const a = K.leseAuftrag(DEMO_AUFTRAG); Object.assign(a.ne[0].geraete.find(x => x.id === tausch().id), { ABL_STD: std, ABL_V_STD: vj, ABL_DATE: '31.12.2026' }); return K.pruefeGeraet(a, { ne: {} }, '0001', { ...tausch(), stand: s }).buero.map(x => x.text).join(); };
  assert.match(p('40.000', '27.000', '480.000'), /auffällig hoch/); assert.doesNotMatch(p('40.000', '27.000', '55.000'), /auffällig/); assert.match(p('40.000', '27.000', '30.000'), /kleiner/);
});
test('Nicht angetroffen steht an jedem offenen Gerät', () => {
  const n = K.leseAuftrag(DEMO_AUFTRAG).ne[0], g = tausch(), tm = [{ date: '01.01.2027 08:00:00', code: 'N001', memo: '' }, { date: d, code: 'N001', memo: '' }], bau = (stat, geraete, o) => K.erzeugeRuecklauf(DEMO_AUFTRAG, { ne: { [n.id]: { datum: d, stat, code: 'N001', memo: 'Zettel', tm, geraete } } }, { ...opt, ...o }).xml;
  const nach = K.leseAuftrag(bau(2, [g])).ne[0].geraete.filter(x => x.tag === 'AA_METER');
  for (const x of nach) if (x.id === g.id) assert.notEqual(x.STATUS, '5'); else { assert.equal(x.STATUS, '5'); assert.equal(x.MITA_MEMO, 'Nicht angetroffen am ' + d + ' (2. Besuch)\nZettel'); }
  assert.ok(nach.length > 1); assert.doesNotMatch(bau(1, [g]), /Nicht angetroffen/); assert.doesNotMatch(bau(2, [g], { hinweisJeGeraet: false }), /Nicht angetroffen/);
});
test('Nur für das Büro bestimmte Angaben stehen nicht in der XML', () => {
  const g = { ...tausch(), stichWert: '5', stichDatum: '31.12.2026', stichNein: true, stand: '', ohneStand: 'Gerät fehlt', zt: neuZt({ barcode: '', tippGrund: 'Kein Barcode am Gerät', abwGrund: 'GEHEIM' }) };
  const x = K.erzeugeRuecklauf(DEMO_AUFTRAG, { memo: '', ne: { '0001': { datum: d, stat: 1, code: '', memo: '', sig: { f: 'ZTA-A-2026-9001-SIG-1.jpg' }, geraete: [g] } } }, opt).xml;
  assert.doesNotMatch(x, /GEHEIM|Kein Barcode am|-SIG-/); assert.match(x, /Ohne Ausbaustand: Gerät fehlt/);
});
test('Gerätetyp aus dem Scan', () => {
  const k = [['A', '100', 'HKVE Qundis Q-Caloric 5 (P2)'], ['F', '100', 'Fremd EHKV Typ: Qundis Q-Caloric 5 (P2)'], ['B', '100', 'HCA e2 OMS']].map(([key, typ, n]) => ({ key, typ, n })), t = (r, typ = '100') => K.erkenneTyp(r, typ, k).map(x => x.key);
  const mitPz = n => { for (let i = 0; i < 10; i++) if (K.barcode('0' + n + i)) return '0' + n + i; return n; };
  assert.deepEqual(t(mitPz('41812345')), ['A']); assert.deepEqual(t(mitPz('54212345')), ['B']); assert.deepEqual(t(mitPz('99912345')), []); assert.deepEqual(t(mitPz('41812345'), '400'), []);
});
test('Zurückgegebener Teil bleibt auf seine Einheiten beschränkt', () => { assert.deepEqual(K.leseAuftrag(K.nurNutzeinheiten(DEMO_AUFTRAG, ['0002'])).ne.map(n => n.id), ['0002']); });
test('Zahlen, Nummern und Barcodes', () => {
  assert.equal(K.stand('1.234,5'), '1234.500'); assert.equal(K.stand('12a'), null); assert.equal(K.stand(''), ''); assert.equal(K.geraeteNr('4711'), '000004711'); assert.equal(K.barcode('0780945171').nr, '78094517'); assert.equal(K.barcode('0780945172'), null);
});
test('ZIP ist lesbar', async () => {
  const { unzipSync, strFromU8 } = await import('fflate').catch(() => ({})); const b = new Uint8Array(await zip([{ name: 'ä.xml', daten: new TextEncoder().encode('hallo') }]).arrayBuffer());
  if (unzipSync) assert.equal(strFromU8(unzipSync(b)['ä.xml']), 'hallo'); else assert.equal(b[0], 0x50);
});
test('Neuer Rauchmelder wird als erledigt gemeldet, wie in der bisherigen App ab 9.02', () => {
  const g = { art: 'rwm', uid: 'r', nr: '000007700001', typ: '1500', raum: 'FL', einbau: '15.01.2027', name: 'Rauchmelder', datum: '15.01.2027 09:00', fotos: [], ok: true };
  const x = K.erzeugeRuecklauf(DEMO_AUFTRAG.replace('<TYP>2<', '<TYP>9<'), { ne: { '0001': { datum: '15.01.2027 09:00', stat: 1, geraete: [g] } } }, { mitaNr: '7', jetzt: new Date(2027, 0, 15), datei: 'ZTN-A-2026-9001.XML' }).xml;
  assert.match(x, /<AA_RWM_NEW ID="0001-1500-000007700001">[\s\S]*?<STATUS>1<\/STATUS>[\s\S]*?<\/AA_RWM_NEW>/);
});

test('Gateway: Nummer, Prüfung, Teilabschluss, Barcode', () => {
  const a = K.leseAuftrag(DEMO_AUFTRAG), g = { uid: 'g', nr: '12345678', barcode: '12345678', name: 'Q', herst: 'Qundis GmbH', key: 'K', artNr: '1', portal: '10', raum: 'KE', lage: 'KG', standort: 'Weg 1', einbau: '15.01.2027', datum: d, fotos: bild }, p = x => K.pruefeGtw(a, { gtw: [] }, { ...g, ...x });
  assert.deepEqual(p({}).fehler, []); assert.deepEqual(arten(p({})), ['gateway']); assert.match(p({ nr: '1234' }).fehler.join(), /8 oder 16/); assert.match(p({ einbau: '' }).fehler.join(), /Einbaudatum/); assert.deepEqual(p({ einbau: '', vorhanden: true, ohneDatum: true }).fehler, []);
  assert.match(K.pruefeGtw(a, { gtw: [g] }, { ...g, uid: 'h' }).fehler.join(), /schon erfasst/); assert.match(p({ raum: '?' }).fehler.join(), /begründen/);
  const erf = { gtw: [g], ne: { '0001': { datum: d, stat: 1, geraete: [] } } }; assert.match(K.erzeugeRuecklauf(DEMO_AUFTRAG, erf, opt).xml, /<GTW_NR>12345678<\/GTW_NR><GTW_NR_LONG\/>[\s\S]*<MEMO\/><BARCODE DEVICE="12345678"[^>]*>12345678<\/BARCODE><MITA_NR>[\s\S]*<STATUS>1<\/STATUS><GTW_IMAGE1>/);
  assert.doesNotMatch(K.erzeugeRuecklauf(DEMO_AUFTRAG, erf, { ...opt, teil: true }).xml, /AA_GTW/); assert.equal(K.gatewayGeplant(a).length, 0);
  assert.equal(K.barcodeGtw('10VQDS+PGWA1234+S12345678').a.STATUS, 'Barcode okay (Qundis-Gateway)'); assert.equal(K.barcodeGtw('35b3d50000a1b2c3').nr, '35B3D50000A1B2C3'); assert.equal(K.barcodeGtw('hallo'), null);
});
test('Suche nach Räumen und Geräten', () => {
  const r = [['?', 'Unbekannt'], ['BD', 'Bad'], ['BU', 'Büro'], ['BWK', 'Badewannenkonvektor'], ['WC-D', 'WC-Damen']], n = q => K.sucheRaum(r, q).map(x => x[0]);
  assert.deepEqual(n('bad'), ['BD', 'BWK']); assert.equal(n('bd')[0], 'BD'); assert.deepEqual(n('damen'), ['WC-D']); assert.ok(!n('').includes('?')); assert.deepEqual(n('?'), ['?']);
  const k = [['1', '300', 'APZ 80 mm'], ['2', '400', 'APZ 80 mm'], ['3', '100', 'Q-Caloric']].map(([key, typ, n]) => ({ key, typ, n, h: 'Q', st: '', art: '' })), s = q => K.sucheGeraete(k, q).map(x => x.key); assert.deepEqual(s('warm 80'), ['1']); assert.deepEqual(s('hkv'), ['3']); assert.deepEqual(s('80'), ['1', '2']);
});
test('Vorhandener Rauchmelder', () => {
  const a = K.leseAuftrag(DEMO_AUFTRAG), g = { art: 'rwm', uid: 'r', vorhanden: true, eigen: '1', nr: '000000000001', typ: '1500', raum: 'FL', einbau: '01.05.2022', bis: '2032', name: 'R', barcode: 'x', fotos: bild, ok: true }, p = x => K.pruefeGeraet(a, { ne: {} }, '0001', { ...g, ...x });
  assert.deepEqual(p({}), { fehler: [], hinweise: [], buero: [] }); assert.match(p({ eigen: '' }).fehler.join(), /Fremdgerät/); assert.match(p({ bis: '' }).fehler.join(), /Austauschjahr/); assert.match(p({ raum: '' }).fehler.join(), /Raum fehlt/); assert.deepEqual(arten(p({ raum: '?', raumGrund: 'dunkel' })), ['raum']);
});

test('Aufmaß: Feldnamen je Gruppe, zusammengesetzte Maße, Maßprüfung', () => {
  assert.equal(K.massText('30x40'), '30 x 40'); assert.equal(K.massText('Ø32'), 'Ø 32'); assert.equal(K.massText('6+6+8'), '6/6/8'); assert.equal(K.massText('33,3'), '33.3'); assert.equal(K.massText('D Profil'), null); assert.equal(K.hkMass('1', 'tief', '30x40'), null);
  assert.equal(K.hkFeld('2').h, 'Anzahl Querstege'); assert.match(K.hkFeld('7', 'bk').h, /Luftkanal/); assert.equal(K.hkArt('2', 'HWT'), 'Bad'); assert.equal(K.hkArt('5', 'falt-rs'), 'Falt-RS'); assert.equal(K.hkArt('1', 'pkkpc'), 'PKKPC');
  const p = x => K.pruefeMasse({ grp: '1', art: 'PKKPC', lang: '1000', hoch: '600', tief: '100', g: '33', ...x }).join(' ');
  assert.equal(p({}), ''); assert.match(p({ hoch: '60' }), /Zentimetern/); assert.match(p({ hoch: '1200', lang: '600' }), /Vertauscht/); assert.match(p({ tief: '70', art: 'PKKPKPC' }), /3 Platten/); assert.match(p({ lang: '20000' }), /Null zu viel/); assert.match(p({ art: 'POC' }), /Tippfehler/); assert.match(p({ grp: '2', art: 'Bad', lang: '1500', hoch: '600', tief: '30 x 40' }), /vertauscht/); assert.equal(p({ grp: '5', art: 'RS', lang: '20', hoch: '600', tief: '110', g: '50' }), '');
});
test('Heizkörper-Bibliothek: Zusammenführen und Suchen', () => {
  const b = K.baueBibliothek({ mass: [['1', 'pkkpc', '600', '100', '33', '', '', '', '', '', 5], ['1', 'PKKPC', '600', '100', '33', '', '', 'F1=1;', 'Kermi', '', 2], ['1', 'POC', '600', '65', '33', '', '', '', '', '', 9], ['1', 'PKPC', '600', '750', '33', '', '', '', '', '', 1], ['5', 'RS', '600', '110', '', '50', '', '', '', '', 2], ['5', 'rs', '600', '110', '50', '', '', '', '', '', 1], ['2', 'HWT', '1500', '30x40', '25', '24', '', '', '', '', 1]], wert: [['1', 'PKKPC', '600', '102', '33', '1', 'Kermi', 'X'], ['5', 'RS', '600', '110', '50', '9', 'Werk', 'R (50'], ['5', 'RS', '600', '110', '50', '9', 'Werk', 'R (50']] });
  assert.deepEqual(b.map(x => [x.art, x.n, x.fm, x.j, x.wert]), [['PKKPC', 7, 'F1=1;', 'Kermi', 'Kermi X'], ['RS', 3, '', '', 'Werk R'], ['Bad', 1, '', '', '']]); assert.equal(K.sucheBauart(b, { grp: '1', art: 'PKKPC', hoch: '605' }).length, 1); assert.equal(K.sucheBauart(b, { grp: '1', art: 'PKKPC', hoch: '900' }).length, 0); assert.equal(K.sucheBauart(b, { grp: '1' }).length, 0); assert.deepEqual(K.haeufigeFm(b, '1', 'PKKPC'), ['F1=1;']);
});
test('Formmerkmale: Schlüssel eindeutig, Zuordnung zur Gruppe', async () => {
  const M = await import('../src/formen.js'); for (const [g, l] of Object.entries(M.FORM)) { assert.ok(K.HK_GRUPPEN[g]); assert.deepEqual(l.map(m => m.nr), [...new Set(l.map(m => m.nr))].sort((a, b) => a - b)); for (const m of l) assert.equal(new Set(m.werte.map(x => x[0])).size, m.werte.length, g + '/' + m.nr); }
  assert.equal(M.fmText({ F10: '1', F1: '2', X1: '1', F6: '0', F3: '' }), 'F1=2;F6=0;F10=1;X1=1;'); assert.ok(!M.merkmale('5', 'RS', {}).some(m => m.nr === 5)); assert.ok(M.merkmale('5', 'RA', {}).some(m => m.nr === 5)); assert.ok(M.merkmale('1', 'PK', { F4: '2' }).some(m => m.nr === 2));
});

test('Artikel der Liegenschaft: Auftrag, Merkliste, Vorauswahl', () => {
  const k = [['A', '100', 'HKV A'], ['F', '100', 'Fremd EHKV'], ['K8', '400', 'APZ kalt  80'], ['K1', '400', 'APZ kalt 110']].map(([key, typ, n]) => ({ key, typ, n })), a = { ne: [{ geraete: [{ TYP: '400', HERSTZ: 'APZ kalt 80' }] }], material: [{ TYP: '100', ZA_DESC: 'Fremd EHKV', ZE_KEY: 'A' }, { TYP: '100', ZE_KEY: 'A' }, { TYP: '400', ZA_DESC: 'APZ kalt 110' }] };
  const l = (typ, w, m, x = a) => K.artikelListe(x, k, m, typ, w).map(e => e.g.key + (e.std ? '*' : '')).join(' ');
  assert.equal(l('100', 'ein'), 'A*'); assert.equal(l('100', 'aus'), 'F*'); assert.equal(l('400', 'ein'), ''); assert.equal(l('400', 'aus'), 'K8 K1');
  assert.equal(l('100', 'ein', { 100: { ein: { l: ['F'] } } }), 'A* F'); assert.equal(l('100', 'ein', { 100: { ein: { l: ['F'], fest: 'F' } } }), 'F* A'); assert.equal(l('100', 'ein', { 100: { ein: { l: ['F', 'A'] } } }, {}), 'F* A');
  assert.equal(l('400', 'ein', { 400: { ein: { l: ['K8'] } } }), 'K8'); assert.equal(l('400', 'ein', { 400: { ein: { l: ['K8', 'weg'], fest: 'K8' } } }), 'K8*');
});

test('Ablauf: Laufweg, nächster Schritt, Ausbaugrund vom vorigen Gerät', () => {
  assert.deepEqual(K.laufweg([{ id: 1, RAUM: 'BA', TYP: '400' }, { id: 2, RAUM: 'WO', TYP: '1500' }, { id: 3, RAUM: 'WO', TYP: '100' }, { id: 4, RAUM: 'BA', TYP: '100' }, { id: 5, RAUM: 'BA', TYP: '1500' }]).map(x => x.id), [4, 3, 1, 5, 2]);
  // Nach Geräteart: Heizkostenverteiler, Wärmezähler, Kältezähler, warm, kalt, Rauchmelder
  assert.deepEqual(K.laufweg([{ id: 1, TYP: '1500' }, { id: 2, TYP: '200' }, { id: 3, TYP: '100', RAUM: 'BA' }, { id: 4, TYP: '300', RAUM: 'BA' }, { id: 5, TYP: '400', RAUM: 'KU' }, { id: 6, TYP: '500' }]).map(x => x.id), [3, 2, 6, 4, 5, 1]); assert.deepEqual(K.nachArt([{ typ: '1500' }, { typ: '100' }, { typ: '400' }, { typ: '100' }]).map(x => [x.typ, x.l.length]), [['100', 2], ['400', 1], ['1500', 1]]);
  const a = { kopf: { TYP: '2' }, material: [], ne: [{ id: '1', geraete: [{ id: 'w', TYP: '400', NR: '000004711', RAUM: 'BA' }, { id: 'h', TYP: '100', NR: '000008801', RAUM: 'WO' }] }, { id: '2', geraete: [{ id: 'w2', TYP: '400', NR: '000004712', RAUM: 'BA' }] }] };
  const g = { art: 'bestand', id: 'w', status: '', fotos: [] }, erf = { ne: { 1: { geraete: [g] } } }, s = () => { const x = K.naechsterSchritt(a, erf, '1', g); return x && x.art + ':' + x.ziel; }, F = [{ f: 'x' }];
  const folge = [['feld:status', { status: '1', ausbau: '01.12.2026', zt: { nr: '', einbau: '01.12.2026', raum: 'BA', stand: '0', fotos: [] } }], ['feld:stand', { stand: '5' }], ['feld:grund', { grund: 'Eichtausch' }], ['foto:fotos', { fotos: F }], ['scan:zt', { zt: { nr: '078094517', einbau: '01.12.2026', raum: 'BA', stand: '0', fotos: [] } }], ['feld:zt.tippGrund', null], ['katalog:zt', null], ['foto:zt.fotos', null]];
  for (const [soll, neu] of folge) { assert.equal(s(), soll); if (neu) Object.assign(g, neu); else Object.assign(g.zt, soll === 'feld:zt.tippGrund' ? { tippGrund: 'x' } : soll === 'katalog:zt' ? { name: 'KWZ', key: 'k' } : { fotos: F }); } assert.equal(s(), null);
  Object.assign(g, { ok: true, datum: '01.12.2026 09:00' }); assert.equal(K.letzterGrund(a, erf, '1', '400'), 'Eichtausch'); assert.equal(K.letzterGrund(a, erf, '1', '100'), 'Eichtausch'); assert.equal(K.letzterGrund(a, erf, '2', '400'), 'Eichtausch'); assert.equal(K.letzterGrund(a, erf, '2', '100'), ''); assert.equal(K.letzterGrund(a, erf, '1', '1500'), '');
  g.grund = 'Zähler defekt'; assert.equal(K.letzterGrund(a, erf, '1', '400'), '');
  // Heizkostenverteiler beginnen nach dem Stichtag bei null, ein kleinerer Stand ist dort kein Befund
  const klein = (typ, id) => { const x = structuredClone(a); x.ne[0].geraete.forEach(q => Object.assign(q, { ABL_STD: '500', ABL_DATE: '31.12.2025' })); return K.pruefeGeraet(x, { ne: {} }, '1', { art: 'bestand', id, status: '2', stand: '20', fotos: [] }).buero.some(q => q.art === 'stand'); }; assert.equal(klein('400', 'w'), true); assert.equal(klein('100', 'h'), false);
});
test('Fotoprüfung erkennt unscharf und dunkel', () => {
  const b = 640, h = 480, bild = (breit, hell = 1) => { const p = new Uint8ClampedArray(b * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < b; x++) { const k = q => 0.5 + 0.5 * Math.max(-1, Math.min(1, (Math.abs((q % 64) - 32) - 16) / breit)), v = (40 + 180 * k(x) * k(y)) * hell; p.set([v, v, v, 255], (y * b + x) * 4); } return p; };
  const u = (...x) => { const { dunkel, unscharf } = K.pruefeFoto(bild(...x), b, h); return [unscharf, dunkel]; }; assert.deepEqual(u(1), [false, false]); assert.deepEqual(u(12), [true, false]); assert.equal(u(1, 0.12)[1], true); assert.deepEqual(K.pruefeFoto(new Uint8ClampedArray(b * h * 4).fill(200), b, h).unscharf, false);
});
test('Kältezähler: AbSys führt ihn als 500 / KTZ, mit Bauart, ohne Heizung oder Warmwasser', () => {
  assert.equal(K.stypVon('500'), 'KTZ'); assert.equal(K.kurzArt('500'), 'KMZ'); assert.ok(K.istFreieArt('500') && K.hatStichtag('500')); assert.equal(K.sucheGeraete(DEMO_STAMM.geraete, 'kmz').length, 1);
  const g = { art: 'neu', uid: 'k', typ: '500', styp: K.stypVon('500'), sortnr: '9', nr: '000077001', raum: 'HR', key: 'DEMO-KMZ', name: 'Kompakt-Kältezähler 1,5', herst: 'Musterwerk', stand: '0.000', einbau: '15.01.2027', bauart: '1', fotos: [], ok: true }, erf = { memo: '', gtw: [], ne: { '0003': { datum: '15.01.2027 09:00', stat: 1, code: '', memo: '', geraete: [g] } } };
  const xml = K.erzeugeRuecklauf(DEMO_AUFTRAG, erf, { mitaNr: '7', jetzt: new Date(2027, 0, 15), datei: 'ZTA-A-2026-9001.XML' }).xml, neu = xml.split('<AA_NEW_METER').slice(1).find(x => x.includes('000077001')); assert.match(neu, /<TYP>500<\/TYP>\s*<STYP>KTZ<\/STYP>/); assert.match(neu, /<BAUART>1<\/BAUART>/); assert.doesNotMatch(neu.split('</AA_NEW_METER>')[0], /WMZ_HZWW/);
});
test('Kältezähler als KMZ: eigene Art in der App, in AbSys unter Wärmezähler', () => {
  const kat = [{ key: 'A', n: 'AM KMZ Split', typ: '200' }, { key: 'B', n: 'WMZ/KMZ Kombi', typ: '200' }, { key: 'C', n: 'KTZ Alt', typ: '500' }, { key: 'D', n: 'WMZ', typ: '200' }, { key: 'E', n: 'Schätzzähler WMZ', typ: '200' }], l = K.auswahlKatalog(kat), nur = (x, t) => x.filter(g => g.typ === t).map(g => g.key).join('');
  assert.equal(K.auswahlKatalog(kat), l); assert.equal(nur(K.imAngebot(l, true), '500'), 'AB'); assert.equal(nur(K.imAngebot(l, true), '200'), 'BD'); assert.equal(nur(K.imAngebot(l, false), '500'), 'C'); assert.equal(nur(K.imAngebot(l, false), '200'), 'ABD'); assert.equal(nur(K.imAngebot(K.auswahlKatalog([kat[2]]), true), '500'), 'C');
  const g = { art: 'neu', uid: 'k', typ: '500', styp: 'KTZ', sortnr: '9', nr: '000077001', raum: 'HR', key: 'B', name: 'WMZ/KMZ Kombi', herst: 'X', stand: '0.000', einbau: '15.01.2027', bauart: '1', barcode: 'x', fotos: [{ f: 'a.jpg', d: '' }], ok: true }, erf = { memo: '', gtw: [], ne: { '0003': { datum: '15.01.2027 09:00', stat: 1, code: '', memo: '', geraete: [g] } } };
  const xml = K.erzeugeRuecklauf(DEMO_AUFTRAG, erf, { mitaNr: '7', jetzt: new Date(2027, 0, 15), datei: 'ZTA-A-2026-9001.XML' }).xml; assert.match(xml, /ID="0003-200-000077001"><NR>000077001<.*?<TYP>200<\/TYP><STYP>WMZ<.*?<WMZ_HZWW>0<\/WMZ_HZWW><BAUART>1</s); assert.equal(g.typ, '500');
  const a = K.leseAuftrag(DEMO_AUFTRAG); assert.deepEqual(K.pruefeGeraet(a, erf, '0003', g).fehler, []); a.ne.find(n => n.id === '0003').geraete.push({ id: 'x', NR: '000077001', TYP: '200' }); assert.match(K.pruefeGeraet(a, erf, '0003', g).fehler.join(), /schon vorhanden/);
});
test('Virtueller Zähler gegen echten tauschen, Ausbaugründe je Geräteart', () => {
  const v = (NR, x) => K.istVirtuell({ NR, TYP: '300', ABL_STD: '', ...x }); assert.ok(v('000000000') && v('000000001') && v('S0003Z01') && v('0S0003Z01', { ABL_STD: '12' })); assert.ok(!v('000000714', { ABL_STD: '55' }) && !v('000004711') && !v('000000001', { TYP: '1500' }));
  const xml = DEMO_AUFTRAG.replaceAll('000004711', '000000001').replace(/<ABL_STD>[^<]*</g, '<ABL_STD><'), a = K.leseAuftrag(xml), o = a.ne[0].geraete.find(g => g.NR === '000000001'); assert.ok(o, 'Gerät im Beispiel');
  const g = { ...tausch(), id: o.id, typ: o.TYP, leer: true, grund: 'Modernisierung', stand: '', fotos: [], ok: true, zt: { ...tausch().zt, abwGrund: 'Test', fotos: [{ f: 'ZTA-A-2026-9001-2.jpg', d }] } }, p = K.pruefeGeraet(a, { ne: {} }, a.ne[0].id, g); assert.deepEqual(p.fehler, []); assert.ok(!p.buero.some(x => ['stand', 'fort', 'nummer'].includes(x.art)));
  const r = K.erzeugeRuecklauf(xml, { memo: '', gtw: [], ne: { [a.ne[0].id]: { datum: d, stat: 1, code: '', memo: '', geraete: [g] } } }, { mitaNr: '7', jetzt: new Date(2027, 0, 15), datei: 'ZTA-A-2026-9001.XML' }).xml; assert.match(r, /ID="0001-400-000000001">[\s\S]*?<STATUS>1<[\s\S]*?Vorher kein Gerät vorhanden[\s\S]*?<AA_ZT_METER/);
  for (const t of ['300', '400']) assert.ok(!K.ausbauGruende(t).some(x => /Heizkörper|Umrüstung/.test(x)) && K.ausbauGruende(t).includes('Eichtausch')); assert.ok(!K.ausbauGruende('200').some(x => /Heizkörper/.test(x))); assert.ok(K.ausbauGruende('100').includes('Heizkörpertausch')); assert.ok(K.ausbauGruende('1500').includes('RWM defekt'));
});
