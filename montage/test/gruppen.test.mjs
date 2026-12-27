import test from 'node:test'; import assert from 'node:assert/strict'; import * as K from '../src/kern.js'; import * as G from '../src/gruppen.js'; import { DEMO_AUFTRAG } from '../src/demo.js';
const wmz = (nr, hzww = '', raum = 'HR', typ = '200') => `<AA_METER ID="2000-${typ}-${nr}"><NR>${nr}</NR><NE>2000</NE><TYP>${typ}</TYP><STYP>WMZ</STYP><RAUM>${raum}</RAUM><WMZ_HZWW>${hzww}</WMZ_HZWW><DESCM>Zähler</DESCM><STATUS>0</STATUS></AA_METER>`;
const auf = (z, typ = '2') => K.leseAuftrag(DEMO_AUFTRAG.replace('<TYP>2<', `<TYP>${typ}<`).replace('</ABSYS_AUFTRAG>', `<AA_NE ID="2000"><NE_NE>2000</NE_NE><LAGE>Allgemein</LAGE><NU_NAME/>${z}</AA_NE></ABSYS_AUFTRAG>`));
const tausch = (id, neu, o = {}) => ({ art: 'bestand', id, typ: '200', uid: 'u' + id, status: '1', ok: true, zt: { nr: neu, fotos: [] }, ...o }), foto = [{ f: 'x.jpg', d: '' }], texte = r => r.gelb.map(x => x.text).join('|');
test('Farben am Zählertausch: rot, gelb, grün', () => {
  const d = auf(wmz('000000501') + wmz('000000502')), i1 = '2000-200-000000501', i2 = '2000-200-000000502', erf = { ne: {} }; let r = G.heizraum(d, erf); assert.equal(r.farbe, 'rot'); assert.match(r.rot[0], /2 Geräte noch offen/);
  erf.ne['2000'] = { stat: 1, geraete: [tausch(i1, '000000601'), tausch(i2, '000000602')] }; r = G.heizraum(d, erf); assert.equal(r.farbe, 'rot'); assert.match(r.rot.join(), /Wärmezähler 601: Zuordnung wählen/); assert.equal(G.abschluss(d, erf).fehler.length, 2);
  erf.hzr = { zu: { [i1]: { art: 'ww' }, [i2]: { art: '?' } } }; r = G.heizraum(d, erf); assert.equal(r.farbe, 'gelb'); assert.match(texte(r), /602: Zuordnung vor Ort nicht klar/); assert.equal(r.gelb[0].nr, '602'); assert.deepEqual(G.abschluss(d, erf).fehler, []);
  erf.hzr.zu[i2] = { art: 'hk' }; r = G.heizraum(d, erf); assert.equal(r.farbe, 'gruen'); assert.equal(G.trennung(d, r.liste, erf.hzr).mode, 3);
  // Zwei gleiche Gruppen brauchen eine Bezeichnung
  erf.hzr.zu = { [i1]: { art: 'hk' }, [i2]: { art: 'hk' } }; assert.match(texte(G.heizraum(d, erf)), /gibt es mehrfach/); erf.hzr.zu = { [i1]: { art: 'hk', bez: 'Vorderhaus' }, [i2]: { art: 'hk', bez: 'Hinterhaus' } }; assert.equal(G.heizraum(d, erf).farbe, 'gruen');
});
test('Neuer Zähler übernimmt die Gruppe des alten, Abweichungen von der Vorgabe werden gelb', () => {
  const d = auf(wmz('000000501') + wmz('000000502')), i1 = '2000-200-000000501', i2 = '2000-200-000000502', vor = { gruppen: [{ id: 1, art: 'ww', bez: '', nr: '501' }, { id: 2, art: 'hk', bez: 'Vorderhaus', nr: '' }] }, erf = { ne: { 2000: { stat: 1, geraete: [tausch(i1, '000000601'), tausch(i2, '000000602')] } } };
  let r = G.heizraum(d, erf, vor); assert.deepEqual(r.erbe.map(z => [z.nr, z.alt, z.vor.g]), [['601', '501', 1]]); assert.equal(r.liste[1].vor.g, 2, 'letzte freie Gruppe wird vorgeschlagen');
  erf.hzr = { zu: { [i1]: { g: 1, art: 'ww' }, [i2]: { art: 'fbh' } } }; r = G.heizraum(d, erf, vor); assert.match(texte(r), /Fußbodenheizung ist in den Nutzergruppen nicht vorgesehen/); assert.match(texte(r), /Für die Nutzergruppe Heizkörper Vorderhaus wurde kein Zähler erfasst/);
  erf.hzr.zu[i2] = { g: 2, art: 'hk', bez: 'Vorderhaus' }; assert.equal(G.heizraum(d, erf, vor).farbe, 'gruen'); assert.deepEqual(G.fest(d, erf, vor).liste.map(z => [z.nr, z.alt, z.g]), [['601', '501', 1], ['602', '502', 2]]);
  // Zähler, der nicht im Auftrag steht, ist am Zählertausch kein Mangel
  const e = auf(wmz('000000501')); assert.equal(G.heizraum(e, { ne: { 2000: { stat: 1, geraete: [tausch(i1, '601')] } }, hzr: { zu: { [i1]: { g: 1, art: 'ww' } } } }, { gruppen: [vor.gruppen[0], { id: 3, art: 'hk', nr: '777' }] }).farbe, 'gruen');
  assert.match(texte(G.heizraum(auf(wmz('000000501', '2')), { ne: { 2000: { stat: 1, geraete: [tausch(i1, '601')] } }, hzr: { zu: { [i1]: { art: 'hk' } } } })), /am Gerät steht „Warmwasser“/);
});
test('Kein Zugang ist gelb und braucht ein Foto, Allgemeineinheit offen hält niemanden auf', () => {
  const d = auf(wmz('000000501')); let r = G.abschluss(d, { ne: {}, hzr: { kein: true } }); assert.match(r.fehler[0], /Foto der verschlossenen Tür/); r = G.abschluss(d, { ne: {}, hzr: { kein: true, tuer: foto } }); assert.deepEqual([r.fehler.length, r.buero.length], [0, 1]);
  r = G.abschluss(d, { ne: {} }); assert.equal(r.fehler.length, 0); assert.match(r.buero[0].text, /nicht vollständig bearbeitet/);
});
test('Neuaufnahme verlangt den Heizraum, am Zählertausch ohne Wärmezähler bleibt er freiwillig', () => {
  const l = K.leseAuftrag(DEMO_AUFTRAG); assert.equal(G.heizraum(l, { ne: {} }).noetig, false); assert.deepEqual(G.abschluss(l, { ne: {} }), { fehler: [], buero: [] });
  const n = K.leseAuftrag(DEMO_AUFTRAG.replace('<TYP>2<', '<TYP>9<')); assert.equal(G.abschluss(n, { ne: {} }).fehler.length, 3); let h = { en: [{ art: 'gas', einheit: 'kWh' }], fotos: foto, leer: true }; assert.match(G.heizraum(n, { ne: {}, hzr: h }).rot.join(), /Wärmezähler für Warmwasser/); h.trenn = 'heiz'; assert.equal(G.heizraum(n, { ne: {}, hzr: h }).farbe, 'gruen');
  assert.equal(G.heizraum(n, { ne: {}, hzr: { ohne: true } }).farbe, 'gelb'); assert.equal(G.heizraum(n, { ne: {}, hzr: { weg: true } }).noetig, false); assert.equal(G.dabei(n, { ne: {} }, ['0001'], true), false); assert.equal(G.dabei(auf(''), { ne: {} }, ['2000'], true), true);
  const r = K.leseAuftrag(DEMO_AUFTRAG.replace('<TYP>2<', '<TYP>8<')); assert.equal(G.heizraum(r, { ne: {} }).noetig, false);
});
test('Kaltwasserzähler nur im Heizraum, Split am Namen, Allgemeineinheit', () => {
  assert.equal(G.zaehler(auf(wmz('1', '', 'HR', '400') + wmz('2', '', 'TH', '400')), { ne: {} }).length, 1); assert.ok(G.istSplit('Wärmezähler splitt 2,5')); assert.ok(!G.istSplit('Kompakt')); assert.ok(G.istAllgemein({ id: '3000', LAGE: 'Allgemein' })); assert.ok(!G.istAllgemein({ id: '0004', NU_NAME: 'Allgemeine Versicherung' }));
});
test('Block HZT_KEY: Feldfolge wie in AbSys, nur nach Freigabe', () => {
  const d = auf(wmz('000000501') + wmz('000000502')), i1 = '2000-200-000000501', i2 = '2000-200-000000502', erf = { ne: { 2000: { stat: 1, geraete: [tausch(i1, '601'), tausch(i2, '602')] } }, hzr: { zu: { [i1]: { art: 'ww' }, [i2]: { art: 'hk', wohn: '1-6' } }, tempWW: '60', en: [{ art: 'gas', einheit: 'kWh', stand: '12' }], fotos: [{ f: 'ZTA-A-2026-9001-HT-1.jpg', d: '01.02.2027 08:00' }], memo: 'a < b' } }, vor = { gk_hz: 30, gk_ww: 50, beginn: '2027-01-01' };
  const xml = G.setzeHzt(DEMO_AUFTRAG, G.hztFelder(d, erf, vor)), k = K.xmlLesen(xml).c.filter(x => x.t === 'HZT_KEY'); assert.equal(k.length, 1); const o = Object.fromEntries(k[0].c.filter(x => x.t).map(x => [x.t.slice(4), x.c.join('')]));
  assert.deepEqual([o.BRST_TXT, o.BRST_STD, o.HZWW_MODE, o.ME1, o.ME2, o.NE1, o.TYPE, o.PRZ_HZ, o.TEMP_WW, o.ABR_DATE, o.IMG_DATE], ['Gas (kWh)', '12', '3', '000000602', '000000601', '2000', '200', '30.00', '60.0', '01.01.2027', '01.02.2027 08:00']); assert.equal(o.MEMO, 'Warmwasser: 601; Heizkörper: 602 (NE 1-6) | a < b'); assert.deepEqual(K.fotosImXml(xml), ['ZTA-A-2026-9001-HT-1.jpg']); assert.equal((G.setzeHzt(xml, G.hztFelder(d, erf, vor)).match(/<HZT_KEY>/g)).length, 1);
  assert.ok(xml.indexOf('<HZT_KEY>') < xml.indexOf('<AA_NE ')); assert.ok(G.hztFrei('ja', 'x') && G.hztFrei('999-99-999, 1', '999-99-999') && !G.hztFrei('', 'x') && !G.hztFrei('999-99-999', '999-99-99') && !G.hztFrei('', ''));
});
test('Mehrere Energieträger, Wärmepumpe und Photovoltaik', () => {
  const n = K.leseAuftrag(DEMO_AUFTRAG.replace('<TYP>2<', '<TYP>9<')), h = { fotos: foto, leer: true, trenn: 'heiz', en: [{ art: 'gas', einheit: 'm³', stand: '100', fuer: 'h' }, { art: 'wp', einheit: 'kWh' }], zusatz: { pv: true } }, r = () => G.heizraum(n, { ne: {}, hzr: h });
  assert.deepEqual(r().rot.length, 2); h.en[1].eigen = 'nein'; h.pvHeizt = 'unklar'; assert.equal(r().farbe, 'gelb'); assert.match(texte(r()), /ohne eigenen Stromzähler.*Nutzung zum Heizen nicht klar/); h.en[1].eigen = 'ja'; h.pvHeizt = 'ja'; assert.match(r().rot.join(), /eigener Zähler/); h.pvEigen = 'nein'; assert.match(texte(r()), /Anteil nicht messbar/); h.pvEigen = 'ja'; h.pvStand = '55'; assert.equal(r().farbe, 'gruen');
  const f = G.hztFelder(n, { ne: {}, hzr: h }, null); assert.deepEqual([f.BRST_TXT, f.BRST_STD], ['Gas (m³) + Wärmepumpe (Strom) (kWh)', '']); assert.match(f.MEMO, /Erdgas 100 m³, Nur Heizung; Wärmepumpe.*eigener Zähler 55 kWh/);
  // Photovoltaik neben einer Gasheizung ist für die Wärmeabrechnung ohne Belang
  h.en.pop(); delete h.pvHeizt; delete h.pvEigen; assert.equal(r().farbe, 'gruen'); h.zusatz.bhkw = true; assert.equal(r().farbe, 'gelb'); h.zusatz = {}; h.en = [{ art: 'son', einheit: 'kWh' }]; assert.match(texte(r()), /ohne Bezeichnung/);
});
test('Neuaufnahme fragt nach dem Wärmezähler für Warmwasser, bis die Zähler es beantworten', () => {
  const n = K.leseAuftrag(DEMO_AUFTRAG.replace('<TYP>2<', '<TYP>9<')), h = { fotos: foto, leer: true, en: [{ art: 'gas', einheit: 'kWh' }] }, r = () => G.heizraum(n, { ne: {}, hzr: h });
  assert.match(r().rot.join(), /Gibt es einen Wärmezähler/); h.trenn = 'fehlt'; assert.match(r().rot.join(), /nachrüsten/); h.wwNach = 'ja'; assert.equal(r().farbe, 'gelb'); assert.match(texte(r()), /Warmwasser fehlt, nachrüsten möglich: ja/); h.trenn = 'heiz'; assert.equal(r().farbe, 'gruen');
  // Zähler zugeordnet: eine frühere Antwort zählt nicht mehr
  h.trenn = 'fehlt'; delete h.leer; h.zu = { u1: { art: 'ww' } }; const e = { hzr: h, ne: { '2000': { neu: true, name: 'Allgemein', lage: 'Keller', geraete: [{ art: 'neu', uid: 'u1', typ: '200', nr: '000007001', ok: true, hzww: '2', fotos: [] }] } } }; assert.equal(G.heizraum(n, e).farbe, 'gruen');
});
