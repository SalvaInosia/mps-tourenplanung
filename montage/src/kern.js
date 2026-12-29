// MPS Montage – XML-Kern
// Reine Logik ohne Browser und ohne Netz: AbSys-Auftrag lesen, Eingaben prüfen, Rücklauf-XML erzeugen.
// Das Ausgabeformat entspricht Zeichen für Zeichen den Rückläufern der bisherigen App (siehe test/).

// ───────────────────────── XML lesen / schreiben ─────────────────────────
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const entschluesseln = s => s.indexOf('&') < 0 ? s : s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
  if (e[0] === '#') { const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''; }
  return ENT[e] ?? m;
});
// In XML 1.0 verbotene Steuerzeichen würden den Import abbrechen lassen
const sauber = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
const escText = s => sauber(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = s => escText(s).replace(/"/g, '&quot;').replace(/[\r\n\t]+/g, ' ');

// Knoten: { t: Tag, a: {Attribut: Wert}, c: [Knoten | Text] }
export function xmlLesen(quelle) {
  const s = String(quelle).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const wurzel = { t: '#doc', a: {}, c: [] };
  const stapel = [wurzel];
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    const oben = stapel[stapel.length - 1];
    if (lt < 0) { if (s.slice(i).trim() && oben === wurzel) throw new Error('Die XML-Datei ist beschädigt (Text nach dem Ende).'); break; }
    if (lt > i && oben !== wurzel) oben.c.push(entschluesseln(s.slice(i, lt)));
    if (s.startsWith('<!--', lt)) { const e = s.indexOf('-->', lt); if (e < 0) throw new Error('Die XML-Datei ist unvollständig.'); i = e + 3; continue; }
    if (s.startsWith('<![CDATA[', lt)) { const e = s.indexOf(']]>', lt); if (e < 0) throw new Error('Die XML-Datei ist unvollständig.'); oben.c.push(s.slice(lt + 9, e)); i = e + 3; continue; }
    if (s[lt + 1] === '!') throw new Error('Die XML-Datei enthält eine nicht erlaubte Definition (DOCTYPE).');
    const gt = s.indexOf('>', lt);
    if (gt < 0) throw new Error('Die XML-Datei ist unvollständig.');
    const kopf = s.slice(lt + 1, gt);
    i = gt + 1;
    if (kopf[0] === '?') continue;
    if (kopf[0] === '/') {
      const t = kopf.slice(1).trim();
      if (stapel.length < 2 || oben.t !== t) throw new Error('Die XML-Datei ist beschädigt (</' + t + '> passt nicht).');
      stapel.pop();
      continue;
    }
    const leer = kopf.endsWith('/');
    const m = /^([^\s/]+)([\s\S]*)$/.exec(leer ? kopf.slice(0, -1) : kopf);
    if (!m) throw new Error('Die XML-Datei ist beschädigt.');
    const a = {};
    for (const x of m[2].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) a[x[1]] = entschluesseln(x[2] ?? x[3]);
    const k = { t: m[1], a, c: [] };
    oben.c.push(k);
    if (!leer) stapel.push(k);
  }
  if (stapel.length !== 1) throw new Error('Die XML-Datei ist unvollständig (<' + stapel[stapel.length - 1].t + '> ist offen).');
  const w = wurzel.c.find(k => typeof k === 'object');
  if (!w) throw new Error('Die Datei enthält keine XML-Daten.');
  return w;
}

function knotenText(k) {
  if (typeof k === 'string') return escText(k);
  let kopf = '<' + k.t;
  for (const n in k.a) kopf += ' ' + n + '="' + escAttr(k.a[n]) + '"';
  const innen = k.c.map(knotenText).join('');
  return innen === '' ? kopf + '/>' : kopf + '>' + innen + '</' + k.t + '>';
}
import { befunde as ohneBefunde, inDatei as schaetzer } from './ohne.js';
export const xmlSchreiben = w => '<?xml version="1.0" encoding="UTF-8"?>' + knotenText(w);

const kinder = (k, t) => k.c.filter(x => typeof x === 'object' && (!t || x.t === t));
const kind = (k, t) => k && k.c.find(x => typeof x === 'object' && x.t === t);
const text = (k, t) => { const x = t ? kind(k, t) : k; return x ? x.c.filter(y => typeof y === 'string').join('') : ''; };
const el = (t, wert = '', a = {}) => ({ t, a, c: wert === '' || wert == null ? [] : [String(wert)] });
const setze = (k, t, wert) => { const x = kind(k, t); if (x) { x.c = wert === '' || wert == null ? [] : [String(wert)]; } return !!x; };
const vor = (k, t, neue) => { const i = k.c.findIndex(x => typeof x === 'object' && x.t === t); if (i < 0) k.c.push(...neue); else k.c.splice(i, 0, ...neue); };

// ───────────────────────── Festwerte ─────────────────────────
export const TYPEN = {
  1: { kurz: 'ZNE', name: 'Zählertausch NE' }, 2: { kurz: 'ZTA', name: 'Zählertausch' }, 4: { kurz: 'RMP', name: 'Prüfung Rauchmelder', gesperrt: true },
  8: { kurz: 'RME', name: 'Einbau Rauchmelder', rwm: true }, 9: { kurz: 'ZTN', name: 'Neuaufnahme' }, 10: { kurz: 'RTA', name: 'Tausch Rauchmelder', rwm: true },
  11: { kurz: 'RTN', name: 'Tausch Rauchmelder NE', rwm: true }, 12: { kurz: 'ZKO', name: 'Gerätekontrolle' },
};
export const GERAETE = {
  HKV: { typ: '100', name: 'Heizkostenverteiler' }, WMZ: { typ: '200', name: 'Wärmezähler' }, KTZ: { typ: '500', name: 'Kältezähler', kurz: 'KMZ' }, WWZ: { typ: '300', name: 'Warmwasserzähler' },
  KWZ: { typ: '400', name: 'Kaltwasserzähler' }, STR: { typ: '600', name: 'Stromzähler' }, ALG: { typ: '1000', name: 'Allgemeinzähler' }, RWM: { typ: '1500', name: 'Rauchmelder' },
};
const STYP_ZU_TYP = Object.fromEntries(Object.entries(GERAETE).map(([k, v]) => [v.typ, k]));
export const STATUS = { 1: 'Ausgebaut und neues Gerät eingebaut', 2: 'Ausgebaut, kein neues Gerät', 3: 'Nur neues Gerät eingebaut (ohne Ausbau)', 4: 'Kein Tausch, nicht notwendig (nur erfasst)', 5: 'Kein Tausch, nicht möglich' };
export const NE_STAT = { 0: 'Offen', 1: 'Abgeschlossen', 2: 'Nachtermin nötig', 3: 'Manuell abgeschlossen' };
export const AUSBAU_GRD = ['Eichtausch', 'Heizkörpertausch', 'Heizkörpertausch mit Altgerät', 'Heizkörpertausch ohne Altgerät', 'Modernisierung', 'Umrüstung', 'Zähler defekt', 'Zähler defekt mit Gewährleistung', 'Zähler defekt ohne Gewährleistung', 'Zähler defekt Fremdverschulden', 'Tausch aus Kulanz'];
// Nur Gründe, die zur Geräteart passen. Heizkörpertausch gibt es nur beim Heizkostenverteiler, Umrüstung nicht beim Wasserzähler.
export const ausbauGruende = typ => String(typ) === '1500' ? AUSBAU_GRD_RWM : String(typ) === '100' ? AUSBAU_GRD : AUSBAU_GRD.filter(x => !/^Heizkörper/.test(x) && !(x === 'Umrüstung' && ['300', '400'].includes(String(typ))));
export const AUSBAU_GRD_RWM = ['Austausch', 'Modernisierung', 'RWM defekt', 'RWM nicht vorhanden', 'Umrüstung'];
// Aufgaben bei der Gerätekontrolle: Bit → Text (Auftrag: AUFGABEB, Antwort: ANTWORTB)
export const ZKO_AUFGABEN = ['Prüfung Zähler/Netzwerk', 'Aufmaß', 'Zählertausch', 'Zählertausch mit Aufmaß', 'Prüfung Funkmodul', 'Austausch Funkmodul'];
export const ZKO_AUFGABEN_RWM = { 0: 'Prüfung RWM/Netzwerk', 2: 'Tausch RWM', 5: 'Prüfung auf Demontage' };
export const ZKO_ANTWORTEN_RWM = { 0: 'Prüfung RWM/Netzwerk', 2: 'Tausch RWM', 6: 'RWM war demontiert' };
export const HK_GRUPPEN = { 1: 'Plattenheizkörper', 2: 'Badheizkörper', 3: 'Konvektor / Lamellen', 4: 'Rohr- / Fußleistenkonvektor', 5: 'Radiator', 6: 'Raumwärmer / Sonderheizkörper', 7: 'Rohre / Bodenkanal / Nische' };
export const HK_ARTEN = {
  1: ['P', 'PC', 'PK', 'PKC', 'PKP', 'PKPC', 'PKKP', 'PKKPC', 'PKKPK', 'PKKPKC', 'PKKPKP', 'PKKPKPC', 'PPC', 'GP', 'GPC', 'GPK', 'GPKC', 'GPKP', 'GPKPC', 'GPKKP', 'GPKKPC', 'GPKKPK', 'GPKKPKC'],
  2: ['Bad'], 3: ['KV', 'LP', 'LPL', 'LPLLPL', 'LPLLPLLPL', 'LPLPL', 'P', 'PL', 'PLLP', 'PLLPL', 'PLP', 'PLPL', 'PLPLP', 'PP', 'PPP', '3PL', '3LPL', '4PL', '4LPL', '5PL', '5LPL'],
  4: ['RKV', 'FKV'], 5: ['RS', 'RRS', 'RR', 'RG', 'RRG', 'RA', 'RRA', 'RK', 'RP', 'Falt-RS', 'Bank', 'Schrank'], 6: ['RW', 'SHK'], 7: ['R', 'RL', 'BK', 'NK', 'BWK'],
};
// Die Felder G, H und I bedeuten je Gruppe etwas anderes (Erfassungsanleitung Visual Therm)
const HK_FELD = {
  1: { lang: 'Baulänge mm', hoch: 'Bauhöhe mm', tief: 'Bautiefe mm', g: 'Sickenteilung mm', h: 'Nabenabstand mm', i: 'Zusatzmaß, Teillänge mm' },
  2: { lang: 'Baulänge mm', hoch: 'Bauhöhe mm', tief: 'Rahmenprofil mm', g: 'Quersteg-Maß mm', h: 'Anzahl Querstege', i: 'Quersteg-Gruppen' },
  3: { lang: 'Baulänge mm', hoch: 'Bauhöhe mm', tief: 'Bautiefe mm', g: 'Flachrohr-Maß mm', h: 'Verteilrohr-Maß mm', i: 'Lamellenhöhe mm' },
  4: { lang: 'Baulänge mm', hoch: 'Bauhöhe mm', tief: 'Bautiefe mm', g: 'Länge Heizregister mm', h: 'Höhe Heizregister mm', i: 'Tiefe Heizregister mm' },
  5: { lang: 'Anzahl Glieder', hoch: 'Bauhöhe mm', tief: 'Bautiefe mm', g: 'Länge je Glied mm', h: 'Nabenabstand mm', i: 'Fußhöhe, Kammerbreite mm' },
  6: { lang: 'Baulänge mm', hoch: 'Bauhöhe mm', tief: 'Bautiefe mm', g: 'Rohr waagerecht mm', h: 'Rohr senkrecht mm', i: 'Anzahl Heizrohre' },
};
const HK_FELD7 = { R: { g: 'Kernrohr mm', h: 'Lamellenhöhe mm', i: 'Lamellenabstand mm' }, BK: { g: 'Schachthöhe h4 mm', h: 'Luftkanal A1/A2/A3 mm', i: 'Schachttiefe T mm' }, NK: { g: 'Schachthöhe h4 mm', h: 'Nischenhöhe h1 mm', i: 'Maße h2/h3 mm' } };
HK_FELD7.RL = HK_FELD7.R; HK_FELD7.BWK = HK_FELD7.NK;
export const hkFeld = (grp, art) => String(grp) === '7' ? { lang: 'Länge berippt/gesamt mm', hoch: 'Bauhöhe mm', tief: 'Bautiefe mm', ...(HK_FELD7[String(art || '').toUpperCase()] || HK_FELD7.R) } : HK_FELD[grp] || HK_FELD[1];
export const HK_BEISPIEL = { 2: { tief: 'z. B. 30 x 40 oder Ø 32', i: 'z. B. 5/7/5' }, 3: { g: 'z. B. 11 x 70' }, 6: { g: 'z. B. Ø 25' }, 7: { lang: 'z. B. 900/1000', h: 'z. B. 20/20/50' } };
// In diesen Feldern sind auch Angaben wie „30 x 40“, „Ø 32“ oder „5/7/5“ richtig
const HK_TEXT = { 2: 'tief g h i', 3: 'g h i', 5: 'i', 6: 'g h', 7: 'lang hoch tief g h i' };
export const SICKEN = ['25', '30', '33.3', '40', '50', '54', '60'];
export const OHNE_STAND = ['Display leer oder defekt', 'Nicht ablesbar', 'Gerät fehlt', 'Gerät beschädigt'];
// Warum ein Gerät nicht getauscht wurde; „nicht mehr vorhanden“ ist eine eigene Auswahl beim Gerät
export const WARUM_NICHT = ['Kein Zugang zum Gerät', 'Tausch technisch nicht möglich', 'Passendes Gerät oder Material fehlt', 'Nutzer lehnt ab', 'Anderer Grund'];
export const TIPP_GRUND = ['Kein Barcode am Gerät', 'Barcode nicht lesbar', 'Kamera funktioniert nicht'];
export const HK_MONTAGE = ['50', '75', '50 VL', '50 RL', '50 QR', '50 QV', '75 VL', '75 RL', '75 QR', '75 QV'];

// Kennung der schreibenden App im Rücklauf. Bewusst dieselben Werte wie bisher, damit AbSys die Dateien unverändert annimmt.
export const KENNUNG = { serNr: 'unknown', verNr: '9.02', memo: t => String(t) === '8' ? 'Einbau über AbSys-App' : 'Auftrag über AbSys-App' };

// ───────────────────────── Hilfen ─────────────────────────
const z2 = n => String(n).padStart(2, '0');
export const datum = d => z2(d.getDate()) + '.' + z2(d.getMonth() + 1) + '.' + d.getFullYear();
export const datumZeit = d => datum(d) + ' ' + z2(d.getHours()) + ':' + z2(d.getMinutes());
export const istDatum = s => { const m = /^(\d\d)\.(\d\d)\.(\d{4})$/.exec(s || ''); if (!m) return false; const d = new Date(+m[3], +m[2] - 1, +m[1]); return d.getMonth() === +m[2] - 1 && d.getDate() === +m[1]; };
export const datumIso = s => istDatum(s) ? s.slice(6) + '-' + s.slice(3, 5) + '-' + s.slice(0, 2) : '';
export const isoDatum = s => /^\d{4}-\d\d-\d\d$/.test(s || '') ? s.slice(8) + '.' + s.slice(5, 7) + '.' + s.slice(0, 4) : '';
export const dateistempel = d => [d.getFullYear(), z2(d.getMonth() + 1), z2(d.getDate()), z2(d.getHours()), z2(d.getMinutes()), z2(d.getSeconds())].join('-');
// „1.234,5“ und „1234.5“ → „1234.500“; leer bleibt leer; Unsinn → null
export function stand(s) {
  let t = String(s ?? '').trim().replace(/\s/g, '');
  if (!t) return '';
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  return /^\d{1,12}(\.\d{1,6})?$/.test(t) ? Number(t).toFixed(3) : null;
}
// Maße: „33,3“ → „33.3“; leer bleibt leer; Text → null
export function mass(s) { const t = String(s ?? '').trim().replace(',', '.'); return !t ? '' : /^\d{1,5}(\.\d{1,2})?$/.test(t) ? String(Number(t)) : null; }
// Zusammengesetzte Maße: „30x40“ → „30 x 40“, „6+6+8“ → „6/6/8“; ohne Zahl oder mit anderem Text → null
export function massText(s) {
  const einfach = mass(s); if (einfach !== null) return einfach;
  const t = String(s).trim().replace(/,/g, '.').replace(/\s*[x×*]\s*/gi, ' x ').replace(/\s*[+/]\s*/g, '/').replace(/^(?:ø|dn|d(?:urchmesser)?)\s*(?=\d)/i, 'Ø ').trim();
  return t.length <= 20 && /^(Ø )?\d+(\.\d+)?((\/| x )\d+(\.\d+)?)*$/.test(t) ? t : null;
}
export const hkMass = (grp, feld, v) => (HK_TEXT[grp] || '').split(' ').includes(feld) ? massText(v) : mass(v);
export const hkArt = (grp, art) => { const a = String(art || '').trim(), b = String(grp) === '2' && /^(HWT|HTW|HWZ|HT)$/i.test(a) ? 'Bad' : a; return (HK_ARTEN[grp] || []).find(x => x.toLowerCase() === b.toLowerCase()) || (/^[a-z]+$/.test(b) ? b.toUpperCase() : b); };
// „PKKPC“ in Worten, damit ein Buchstabendreher auffällt
export function artText(grp, art) {
  if (String(grp) !== '1' || !/^G?[PKC]+$/.test(art || '')) return '';
  const p = (art.match(/P/g) || []).length, k = (art.match(/K/g) || []).length;
  return [p + (p === 1 ? ' Platte' : ' Platten') + (art[0] === 'G' ? ', Front glatt' : ''), k ? k + (k === 1 ? ' Konvektionsblech' : ' Konvektionsbleche') : 'ohne Konvektionsbleche', art.includes('C') ? 'mit Verkleidung' : 'ohne Verkleidung'].join(', ');
}
export const geraeteNr = (nr, rwm) => { const n = String(nr ?? '').trim().toUpperCase(); return /^A\d/.test(n) ? n : n.padStart(rwm ? 12 : 9, '0'); };
// Kennzeichen A: Vor einer Wiedermontage benennt das Büro das alte Gerät in AbSys um (12345678 → A12345678).
// Das wieder montierte Gerät behält die Nummer ohne A, sonst gäbe es sie zweimal.
export const mitA = nr => /^A\d/.test(String(nr || ''));
export const ohneA = nr => mitA(nr) ? geraeteNr(String(nr).slice(1)) : nr;
// AbSys vergibt für unbekannte Geräte Platzhalter wie „00000001#“
export const istPlatzhalter = nr => /#/.test(nr || '');
// Virtueller Zähler: im Büro angelegt, bevor ein echter hing (000000000, 000000001) oder Schätzzähler (S0003Z01).
// Es gibt auch echte Zähler mit so kurzer Nummer: Die haben aber eine Ablesung, und die üblichen Möglichkeiten bleiben immer wählbar.
export const istVirtuell = g => !!g && String(g.TYP) !== '1500' && (/^0*S\d{4}Z\d\d$/i.test(g.NR || '') || /^0*\d{1,3}$/.test(g.NR || '') && !String(g.ABL_STD || '').trim());
export const kurzNr = nr => String(nr || '').replace(/^0+(?=.)/, '');
const mehrzeilig = s => String(s ?? '').replace(/\r\n?/g, '\n');
export const basisName = datei => String(datei).split(/[\\/]/).pop().replace(/\.xml$/i, '').replace(/_\d{4}(-\d\d){5}$/, '');
export const dateiErlaubt = n => /^[A-Z]{3}-[A-Za-z0-9-]{3,40}$/.test(basisName(n));
export const fotoName = (datei, art, d = Date.now()) => basisName(datei) + (art ? '-' + art : '') + '-' + d + '.jpg';

// ───────────────────────── Auftrag lesen ─────────────────────────
const felder = k => { const o = {}; for (const x of kinder(k)) if (!kinder(x).length) o[x.t] = text(x); return o; };
export function leseAuftrag(xml, datei = '') {
  const w = xmlLesen(xml);
  if (w.t !== 'ABSYS_AUFTRAG') throw new Error(w.t === 'ABSYS_ABRE' ? 'Das ist eine Ablesung, kein Montageauftrag.' : w.t === 'ABSYS_APP' ? 'Das ist die Stammdaten-Datei. Bitte unter „Einstellungen“ laden.' : 'Das ist kein AbSys-Auftrag.');
  const kopf = felder(kind(w, 'AA_AUFTRAG') || { c: [] });
  if (!kopf.NR || !TYPEN[kopf.TYP]) throw new Error('Auftragsnummer oder Auftragsart fehlt oder ist unbekannt (Typ ' + (kopf.TYP || '–') + ').');
  const ne = kinder(w, 'AA_NE').map(n => ({
    id: n.a.ID, ...felder(n), tm: [1, 2, 3].map(i => kind(n, 'TM' + i)).filter(Boolean).map(t => { const f = felder(t); return { date: f[t.t + '_DATE'] || '', code: f[t.t + '_CODE'] || '', memo: f[t.t + '_MEMO'] || '' }; }),
    geraete: kinder(n).filter(g => (g.t === 'AA_METER' || g.t === 'AA_RWM') && text(g, 'NR')).map(g => ({ tag: g.t, id: g.a.ID, ...felder(g), hkm: kind(g, 'AA_HKM') ? felder(kind(g, 'AA_HKM')) : null, ersetzt: kind(g, 'AA_ZT_METER') ? text(kind(g, 'AA_ZT_METER'), 'NR').trim() : '' })),
  }));
  return { datei: datei ? basisName(datei) + '.XML' : TYPEN[kopf.TYP].kurz + '-' + kopf.NR + '.XML', kopf, typ: TYPEN[kopf.TYP], anlage: felder(kind(w, 'ANLAGE') || { c: [] }), hv: felder(kind(w, 'HV') || { c: [] }), material: kinder(w, 'AA_ZTL').map(felder), ne };
}

// ───────────────────────── Stammdaten (AbSys.XML) ─────────────────────────
// Übernimmt nur Räume, Lagen, Codes und Gerätekatalog. Mitarbeiter, Passwörter und Lizenzschlüssel der Datei werden nie gespeichert.
export function leseStammdaten(xml) {
  const w = xmlLesen(xml);
  if (w.t !== 'ABSYS_APP') throw new Error('Das ist keine Stammdaten-Datei von AbSys (AbSys.XML).');
  const paare = b => { const r = []; for (const x of kinder(b || { c: [] })) { if (x.t === 'CODE') r.push([text(x), '']); else if (x.t === 'TEXT' && r.length) r[r.length - 1][1] = text(x).trim(); } return r; };
  const codes = t => kinder(kind(w, 'CODES') || { c: [] }, t).map(c => [text(c, 'NR'), text(c, 'DESC').trim()]);
  const geraete = [];
  for (const h of kinder(kind(w, 'HZ') || { c: [] }, 'HERST')) for (const z of kinder(h, 'HERSTZ'))
    geraete.push({ key: text(z, 'KEY'), h: text(h, 'NAME'), n: text(z, 'NAME'), typ: text(z, 'TYP'), st: text(z, 'STYP'), art: text(z, 'ART'), funk: text(z, 'FUNK') === '1' ? 1 : 0 });
  if (!geraete.length) throw new Error('In der Datei wurden keine Geräte gefunden.');
  return { stand: text(w, 'DATE_FILE'), raum: paare(kind(w, 'RAUM')), lage: paare(kind(w, 'LAGE')), codeNe: codes('CODE_NE'), codeMe: codes('CODE_ME'), codeRm: codes('CODE_RM'), geraete };
}

// ───────────────────────── Barcodes ─────────────────────────
const QDS = 'Barcode okay (Qundis-Zähler)', QGW = 'Barcode okay (Qundis-Gateway)', EI = 'Barcode okay (EiElectronics)';
const HERST14 = { SON: 'Sontex', WEH: 'Wehrle-Zähler', DWZ: 'Lorenz-Zähler', ZRI: 'Zenner' };
// Ergebnis: { nr, jahr, a: Attribute für <BARCODE> } oder null
export function barcode(roh) {
  const s = String(roh || '').trim();
  const nurZ = x => /^\d+$/.test(x || '');
  if (/^\d{8}$/.test(s)) return { nr: s, a: { DEVICE: s, STATUS: 'Barcode okay' } };
  if (/^\d{10}$/.test(s)) {
    const nr = s.slice(1, 9), q = [...s.slice(0, 9)].reduce((x, c, i) => x + +c * (i % 2 ? 1 : 3), 0);
    return (10 - q % 10) % 10 === +s[9] ? { nr, a: { DEVICE: nr, STATUS: 'Barcode okay (z.B. Qundis-Barcode)' } } : null;
  }
  if (s.includes('+')) {
    const a = { DEVICE: '' }; let nr = '';
    for (const t of s.split('+')) {
      if (t.length > 1 && t[0] === 'P') a.PRODUCT = t.slice(1);
      if (/^10V.{3}$/.test(t)) a.MANU = t.slice(3); else if (/^5D.{4}$/.test(t)) a.DUEDAY = t.slice(2, 4) + '.' + t.slice(4);
      else if (/^9D.{4}$/.test(t)) a.YCONFORM = t.slice(2); else if (/^1S.{14}$/.test(t)) nr = t.slice(8); else if (t.length > 2 && t[0] === 'S') nr = t.slice(1).length === 10 ? t.slice(3) : t.slice(1);
    }
    if (!nurZ(nr)) return null;
    const r = { DEVICE: nr }; for (const k of ['MANU', 'PRODUCT', 'DUEDAY', 'YCONFORM']) if (a[k] && a[k] !== 'YY.YY') r[k] = a[k];
    return { nr, jahr: /^\d{4}$/.test(a.YCONFORM || '') ? a.YCONFORM : '', a: { ...r, STATUS: /^GW/.test(a.PRODUCT || '') ? QGW : QDS } };
  }
  const t = s.split(';');
  if (t.length === 6 && /^(EIE|SON)$/.test(t[0]) && nurZ(t[1])) {
    const a = { DEVICE: t[1], MANU: t[0] };
    if (/^[0-9a-f]{2}$/i.test(t[3])) a.VERSION = String(parseInt(t[3], 16));
    if (/^[0-9a-f]{2}$/i.test(t[4])) a.MEDIUM = String(parseInt(t[4], 16));
    if (/^\d{4}$/.test(t[5])) a.VALIDITY = t[5].slice(0, 2) + '.20' + t[5].slice(2);
    return { nr: t[1], bis: a.VALIDITY ? a.VALIDITY.slice(3) : '', rwm: true, a: { ...a, STATUS: t[0] === 'EIE' ? EI : 'Barcode okay (Sontex)' } };
  }
  const m = /^[0-9A-F]([A-Z]{3})\d\d(\d{8})(?:;.*)?$/.exec(s);
  if (m && HERST14[m[1]]) return { nr: m[2], a: { DEVICE: m[2], MANU: m[1], STATUS: 'Barcode okay (' + HERST14[m[1]] + ')' } };
  const g = s.startsWith('Genius') && s.split('|')[3];
  if (g && nurZ(g)) return { nr: g, rwm: true, a: { DEVICE: g, STATUS: 'Barcode okay (Hekatron Rauchmelder)' } };
  const e = /^Ei650i?-\d\dW\d*-(\d{8})$/.exec(s);
  if (e) return { nr: e[1], rwm: true, a: { DEVICE: e[1], MANU: 'EIE', STATUS: EI } };
  return null;
}
// Gateways haben 8 oder 16 Stellen (0–9, A–F). In AbSys zählen die letzten 8, die lange Nummer steht daneben.
export function barcodeGtw(roh) {
  const s = String(roh || '').trim().toUpperCase();
  if (/^(70|35)[0-9A-F]{14}$/.test(s)) return { nr: s, a: { DEVICE: s, STATUS: 'Barcode okay (Lobaro Gateway)' } };
  return barcode(roh) || (/^([0-9A-F]{8}|[0-9A-F]{16})$/.test(s) ? { nr: s, a: { DEVICE: s, STATUS: 'Barcode okay' } } : null);
}
export const GTW_PORTALE = [['10', 'Qundis'], ['20', 'Sontex'], ['30', 'Engelmann'], ['40', 'KUGU'], ['60', 'Wehrle'], ['70', 'Baeren']];
export const portalVon = herst => GTW_PORTALE.find(([, n]) => new RegExp(n, 'i').test(herst || ''))?.[0] || '';
// Gerätetyp aus dem Scan. Zähler tragen einen Artikelcode, Heizkostenverteiler nur die Nummer (Nummernkreise aus bisherigen Montagen).
// Ergebnis: passende Katalogeinträge; die App schlägt nur vor, der Monteur bestätigt.
const ARTIKEL = [[/^WME5011G4311/, /^QDS MK (warm|kalt) Ista 2"/i], [/^WME501[01]G6311/, /^QDS Messkapsel (warm|kalt) Typ: Allmess UP 6000/i], [/^WME5011T1011/, /^QDS APZ.*110 ?mm/i], [/^HMR5000G5[01]20/, /WMZ Kompakt MK 2" Qn 1,5/i], [/^HMR5000G1020/, /WMZ Kompakt 110 ?mm/i], [/^HMR5000G1120/, /WMZ Kompakt (110 ?mm|1,5 Qn 110)/i], [/^HMR500(AG2195|0G2120)/, /WMZ Ultraschal 2,5 Qn 130 ?mm 5,2/i]];
const KREISE = [[/^(409|415|418|419|780)/, /Q-?Caloric 5/i], [/^(542|543|611)/, /HCA e2/i], [/^100/, /[µμu]on ?2/i]];
// Kältezähler führt AbSys im Haus unter WMZ (Typ KMZ), nicht unter KTZ. Die App behandelt sie als eigene Art 500 und schreibt sie als 200.
export const istKmz = n => /\bKMZ\b/i.test(n || ''), nurKmz = n => istKmz(n) && !/\bWMZ\b/i.test(n);
const sichten = new WeakMap();
// Auswahl für den Monteur: KMZ-Artikel stehen zusätzlich unter Kältezähler (als: '200'), Schätzzähler gibt es nur über „Messstelle ohne Zähler“
export function auswahlKatalog(l) {
  if (!l) return []; if (!sichten.has(l)) sichten.set(l, l.filter(g => !/^Schätzzähler\s/i.test(g.n)).flatMap(g => g.typ === '200' && istKmz(g.n) ? [g, { ...g, typ: '500', als: '200' }] : [g]));
  return sichten.get(l);
}
// frei: neue Geräteart wählbar. Beim Tausch eines vorhandenen Geräts bleibt dagegen dessen Art in AbSys.
export const imAngebot = (l, frei) => { const kmz = l.some(g => g.als); return l.filter(g => frei ? !(kmz && g.typ === '500' && !g.als) && !(g.typ === '200' && nurKmz(g.n)) : !g.als); };
export const istFreieArt = typ => !!STYP_ZU_TYP[typ] && typ !== '1500';
// Artikel einer Liegenschaft je Geräteart. w: 'ein' = Einbau, 'aus' = Ausbau (fremde Geräte, die nicht im Auftrag stehen).
// Quellen: Auftrag (geplanter Ersatz ZE_KEY; Altartikel aus Bestand und ZA_DESC) und merk = { [typ]: { ein: { l: [key], fest }, aus: {…} } }
// std: wird bei neuen Geräten vorausgewählt. Heizkostenverteiler sind in einer Liegenschaft einheitlich, bei Zählern gilt nur die feste Wahl oder ein einziger geplanter Artikel.
const gleich = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
export function artikelListe(auftrag, katalog, merk, typ, w) {
  const da = (katalog || []).filter(g => g.typ === String(typ)), key = k => da.find(g => g.key === k), name = n => gleich(n) && da.find(g => gleich(g.n) === gleich(n)), eins = l => [...new Set(l.filter(Boolean))];
  const mat = (auftrag.material || []).filter(m => m.TYP === String(typ));
  const plan = eins(w === 'ein' ? mat.map(m => key(m.ZE_KEY)) : [...(auftrag.ne || []).flatMap(n => n.geraete || []).filter(g => g.TYP === String(typ)).map(g => key(g.RECIDZ) || name(g.HERSTZ) || name(g.DESCM)), ...mat.map(m => { const x = name(m.ZA_DESC); return x && x !== key(m.ZE_KEY) ? x : null; })]);
  const m = merk?.[typ]?.[w] || {}, gemerkt = eins((m.l || []).map(key)), hkv = String(typ) === '100';
  const std = key(m.fest) || (plan.length === 1 && (hkv || w === 'ein') ? plan[0] : null) || (hkv && !plan.length ? gemerkt[0] : null) || null;
  return eins([std, ...gemerkt, ...plan]).map(g => ({ g, std: g === std, auftrag: plan.includes(g), gemerkt: gemerkt.includes(g) }));
}
// Suche im Gerätekatalog über Geräteart, Kürzel, Hersteller, Bezeichnung und Artikelnummer, z. B. „warm 80“
export function sucheGeraete(katalog, q, typen) {
  const w = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  return katalog.filter(g => { if (typen && !typen(g.typ)) return false; const t = [GERAETE[STYP_ZU_TYP[g.typ]]?.name, STYP_ZU_TYP[g.typ], kurzArt(g.typ), g.st, g.h, g.n, g.art].join(' ').toLowerCase(); return w.every(x => t.includes(x)); });
}
// Raumsuche: Kürzel genau, dann Wortanfang, dann Teilwort
export function sucheRaum(raeume, q) {
  const s = String(q || '').trim().toLowerCase(); if (!s) return raeume.filter(r => r[0] !== '?');
  const rang = ([c, t]) => { const k = c.toLowerCase(), n = (t || '').toLowerCase(); return k === s ? 0 : n.startsWith(s) ? 1 : k.startsWith(s) ? 2 : n.split(/[\s-]+/).some(x => x.startsWith(s)) ? 3 : n.includes(s) ? 4 : 9; };
  return raeume.map(r => [rang(r), r]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0]).map(x => x[1]);
}
export function erkenneTyp(roh, typ, katalog, gelernt = {}) {
  const b = barcode(roh); if (!b || !katalog) return [];
  const da = katalog.filter(g => g.typ === String(typ)), code = b.a.PRODUCT, merk = code && da.find(g => g.key === gelernt[code + '|' + typ]);
  if (merk) return [merk];
  const m = code ? ARTIKEL.find(x => x[0].test(code)) : String(typ) === '100' && b.nr.length === 8 ? KREISE.find(x => x[0].test(b.nr)) : null;
  return m ? da.filter(g => m[1].test(g.n) && !/^Fremd/i.test(g.n)) : [];
}
const barcodeEl = (roh, immer) => { if (!roh) return immer ? [el('BARCODE')] : []; const b = barcode(roh); return [el('BARCODE', roh, b ? b.a : {})]; };

// ───────────────────────── Rücklauf erzeugen ─────────────────────────
// Aufbau der Eingaben („erf“), alles optional:
//   memo                      Bemerkung zum Auftrag (MEMOA)
//   ne[NE] = { name, tele, lage, code, memo, stat, datum, tm:[{date,code,memo}], neu, geraete:[Gerät] }
//   gtw = [{ nr, name, herst, key, artNr, portal, raum, lage, standort, einbau, vorhanden, ohneDatum, fotos, … }]
//   Gerät  = { art:'bestand'|'alt'|'neu'|'rwm', id (nur bestand), status, datum, code, memo, … , fotos:[{f,d}], zt:{…}, hk:{…} }
const f1 = (g, i) => (g.fotos || [])[i] || { f: '', d: '' };
const fotoEl = (g, zwei = 'wennDa') => {
  const a = f1(g, 0), b = f1(g, 1), r = [];
  if (a.f || zwei === 'immer') r.push(el('MITA_IMG_FILE', a.f), el('MITA_IMG_DATE', a.d));
  if (b.f || zwei === 'immer') r.push(el('MITA_IMG_FILE2', b.f), el('MITA_IMG_DATE2', b.d));
  return r;
};
const liste = (o, ...namen) => namen.map(n => { const [t, k] = n.split(':'); return el(t, o[k ?? t] ?? ''); });
const wmzEl = g => [...(g.typ === '200' ? [el('WMZ_HZWW', g.hzww || '0')] : []), ...(g.typ === '200' || g.typ === '500' ? [el('BAUART', g.bauart || '0')] : [])];

const HKM = ['HKM_GRP:grp', 'HKM_ART:art', 'HKM_LANG:lang', 'HKM_HOCH:hoch', 'HKM_TIEF:tief', 'HKM_FDG:g', 'HKM_FDH:h', 'HKM_FDI:i', 'HKM_FDJ:j', 'HKM_FDL:l', 'HKM_FM:fm', 'HKM_BEM:bem', 'HKM_AHKV:ahkv', 'HKM_IMG1:img1', 'HKM_IMG2:img2', 'HKM_IMG3:img3', 'HKM_IMG4:img4', 'HKM_CMID:cmid', 'HKM_PRF:prf', 'HKM_IM_REF_NE:refNe', 'HKM_IM_REF_ME:refMe', 'HKM_MODELL:modell'];
export const HKM_FELDER = HKM.map(x => x.split(':'));
const hkmEl = (hk, id) => { const o = { ...hk }; (hk.fotos || []).forEach((x, i) => { o['img' + (i + 1)] = x?.f || ''; }); return { t: 'AA_HKM', a: { ID: id }, c: liste(o, ...HKM) }; };

function ztMeter(g, z, ne, mita) {
  const k = { t: 'AA_ZT_METER', a: { ID: [ne, g.typ, z.nr].join('-') }, c: [] };
  k.c.push(...liste({
    NR: z.nr, NE: ne, TYP: g.typ, STYP: g.styp, SORTNR: g.sortnr, RAUM: z.raum, ZI: z.zi, EINBAU: z.einbau, FLD: '0', EINBAU_STD: z.stand || '0.000', DESCM: z.name, HNAME: z.herst, FUNK: '0', EJAHR: z.ejahr, HINW: z.hinw,
    HERSTH: z.key || z.herst ? z.herst : '', HERSTZ: z.key || z.herst ? z.name : '', MITA_NR: mita, MITA_DATE: z.datum, STATUS: '1', RECIDZ: z.key, MODUL_NR: z.modul,
  }, 'NR', 'NE', 'TYP', 'STYP', 'SORTNR', 'RAUM', 'ZI', 'EINBAU', 'AUSBAU', 'FAKTOR', 'UNIT', 'MULTI', 'FLD', 'EINBAU_STD', 'AUSBAU_STD', 'AUSBAU_GRD', 'DESCM', 'HNAME', 'FUNK', 'EJAHR', 'SPEZ', 'HINW', 'HERSTH', 'HERSTZ', 'ABL_STD', 'ABL_DATE', 'MITA_NR', 'MITA_DATE', 'MITA_CODE', 'MITA_MEMO', 'STATUS', 'RECIDZ', 'MODUL_NR', 'ABL_V_STD', 'ABL_V_DATE', 'ABL_FAKTOR'));
  k.c.push(...fotoEl(z, 'immer'), ...barcodeEl(z.barcode, true), ...wmzEl({ typ: g.typ, ...z }));
  return k;
}
const antwort = (k, g) => { for (const [t, w] of [['ANTWORTM', mehrzeilig(g.antwort)], ['ANTWORTB', g.antwortBits ? String(g.antwortBits) : '']]) if (w && !setze(k, t, w)) vor(k, 'MITA_NR', [el(t, w)]); };
const memoText = g => [g.leer && +g.status === 1 ? 'Vorher kein Gerät vorhanden, Platzhalter ersetzt' : '', g.fort && +g.status === 2 ? 'Gerät nicht mehr vorhanden, vor Ort geprüft' + (String(g.id || '').includes('#') ? '' : '. Kein Ausbaustand, Verbrauch schätzen') : '', g.nrIst ? 'Tatsächliche Gerätenummer: ' + kurzNr(g.nrIst) : '', +g.status === 5 && g.warum ? 'Nicht möglich: ' + g.warum : '', !g.fort && g.ohneStand && !g.stand && +g.status < 3 ? 'Ohne Ausbaustand: ' + g.ohneStand + '. Verbrauch schätzen' : '', g.wieder ? 'Altgerät wieder montiert' : '', mehrzeilig(g.memo)].filter(Boolean).join('\n');
// Testimport 25.12.2026: AbSys zeigt einen Hinweis am Gerät nur bei STATUS 5 an, bei STATUS 0 geht er verloren.
// Das Gerät bleibt damit offen und kommt im nächsten Auftrag wieder mit.
const vorhandenText = g => ['Vorhanden, nur aufgenommen' + ({ 1: ' (unser Gerät)', 0: ' (Fremdgerät)' }[g.eigen] || '') + (g.ohneDatum ? ', Einbaudatum unbekannt' : ''), mehrzeilig(g.memo)].filter(Boolean).join('\n');
const NICHT_DA = { N001: 'Nicht angetroffen', N002: 'Zugang verweigert' };
function nichtErledigt(k, n, mita) {
  const nr = (n.tm || []).findIndex(t => t && t.date === n.datum) + 1;
  setze(k, 'STATUS', '5'); setze(k, 'MITA_NR', mita); setze(k, 'MITA_DATE', n.datum);
  setze(k, 'MITA_MEMO', [(NICHT_DA[n.code] || 'Nicht erledigt, Nachtermin nötig') + ' am ' + n.datum + (nr > 1 ? ' (' + nr + '. Besuch)' : ''), mehrzeilig(n.memo)].filter(Boolean).join('\n'));
}
const tauscht = s => +s === 1 || +s === 3;

function bestandMeter(k, g, ne, mita) {
  const s = +g.status, ausbau = s === 1 || s === 2;
  setze(k, 'AUSBAU', ausbau ? g.ausbau : ''); setze(k, 'AUSBAU_STD', ausbau ? g.stand : ''); setze(k, 'AUSBAU_GRD', ausbau ? g.grund : '');
  if (g.raum != null) setze(k, 'RAUM', g.raum);
  setze(k, 'STATUS', String(s));
  if (s !== 3 && !g.stichNein && (g.stichWert || g.stichDatum) && !(setze(k, 'STICHTAG_VALUE', g.stichWert) && setze(k, 'STICHTAG_DATE', g.stichDatum)))
    vor(k, 'MITA_NR', liste(g, 'STICHTAG_VALUE:stichWert', 'STICHTAG_DATE:stichDatum'));
  antwort(k, g);
  setze(k, 'MITA_NR', mita); setze(k, 'MITA_DATE', g.datum); setze(k, 'MITA_CODE', g.code); setze(k, 'MITA_MEMO', memoText(g));
  const o = { typ: text(k, 'TYP'), styp: text(k, 'STYP'), sortnr: text(k, 'SORTNR') };
  // Reste eines früheren Durchgangs entfernen, damit nichts doppelt in der Datei steht
  k.c = k.c.filter(x => !['AA_ZT_METER', 'MITA_IMG_FILE', 'MITA_IMG_DATE', 'MITA_IMG_FILE2', 'MITA_IMG_DATE2'].includes(x.t) && !(g.hk && !g.hkGleich && x.t === 'AA_HKM'));
  k.c.push(...fotoEl(g));
  if (tauscht(s) && g.zt) k.c.push(ztMeter(o, g.zt, ne, mita));
  if (g.hk && !g.hkGleich) k.c.push(hkmEl(g.hk, k.a.ID));
}

const RWM_FELDER = ['NR:nr', 'NE:ne', 'TYP:typ', 'SORTNR:sortnr', 'RAUM:raum', 'ZI:zi', 'EINBAU:einbau', 'ART_NR:artNr', 'PRF1:prf', 'PRF2:prf', 'DESC:name', 'MITA_NR:mita', 'MITA_DATE:datum', 'MITA_MEMO:memo', 'MITA_CODE:code', 'LZ:lz', 'ATYEAR:bis', 'RWM_IMG_FILE1:i1', 'RWM_IMG_DATE1:d1', 'RWM_IMG_FILE2:i2', 'RWM_IMG_DATE2:d2', 'MODULNR:modul', 'MEMO:memo2', 'RECIDZ:key', 'STATUS:st'];
const rwmEl = (tag, g, ne, mita, st) => ({ t: tag, a: { ID: [ne, '1500', g.nr].join('-') }, c: [...liste({ prf: '0', ...g, ne, mita, typ: '1500', sortnr: g.sortnr ?? '1', memo: mehrzeilig(g.memo), memo2: mehrzeilig(g.memo2), i1: f1(g, 0).f, d1: f1(g, 0).d, i2: f1(g, 1).f, d2: f1(g, 1).d, st: g.st ?? st }, ...RWM_FELDER), ...barcodeEl(g.barcode, true)] });

function bestandRwm(k, g, ne, mita) {
  const s = +g.status, ausbau = s === 1 || s === 2;
  setze(k, 'AUSBAU', ausbau ? g.ausbau : ''); setze(k, 'STATUS', String(s)); setze(k, 'MITA_CODE', g.code); setze(k, 'MITA_MEMO', memoText(g));
  if (!setze(k, 'AUSBAU_GRD', ausbau ? g.grund : '') && ausbau) vor(k, 'MITA_NR', [el('AUSBAU_GRD', g.grund)]);
  antwort(k, g);
  setze(k, 'MITA_NR', mita); setze(k, 'MITA_DATE', g.datum);
  k.c = k.c.filter(x => x.t !== 'AA_RWM_RTA' && !/^RWM_IMG_/.test(x.t || ''));
  if (f1(g, 0).f || f1(g, 1).f) vor(k, 'MITA_NR', liste({ a: f1(g, 0).f, b: f1(g, 0).d, c: f1(g, 1).f, d: f1(g, 1).d }, 'RWM_IMG_FILE1:a', 'RWM_IMG_DATE1:b', 'RWM_IMG_FILE2:c', 'RWM_IMG_DATE2:d'));
  if (tauscht(s) && g.zt) k.c.push(rwmEl('AA_RWM_RTA', { ...g.zt, sortnr: text(k, 'SORTNR'), datum: g.datum }, ne, mita, '1'));
}

function neuesGeraet(g, ne, mita, rwmAlsMeter) {
  if (g.typ === '500' && (istKmz(g.name) || istKmz(g.zt?.name))) g = { ...g, typ: '200', styp: 'WMZ', hzww: '0', ...(g.zt ? { zt: { ...g.zt, hzww: '0' } } : {}) };
  const id = [ne, g.typ, g.nr].join('-');
  // Stand der bisherigen App ab 9.02: neue Rauchmelder mit STATUS 1 (bis 8.92 war es 0)
  if (g.art === 'rwm') return rwmEl(rwmAlsMeter ? 'AA_METER' : 'AA_RWM_NEW', g.vorhanden ? { ...g, memo: vorhandenText(g), einbau: g.ohneDatum ? '' : g.einbau } : g, ne, mita, '1');
  const o = { ...g, ne, mita, memo: memoText(g), status: String(g.status ?? 1), hz: g.herstLeer ? '' : g.name, hh: g.herstLeer ? '' : g.herst };
  if (g.art === 'neu') return { t: 'AA_NEW_METER', a: { ID: id }, c: [...liste({ ...o, stand: g.stand || '0.000' }, 'NR:nr', 'NE:ne', 'TYP:typ', 'STYP:styp', 'SORTNR:sortnr', 'RAUM:raum', 'ZI:zi', 'EINBAU:einbau', 'FAKTOR:_', 'EINBAU_STD:stand', 'DESCM:name', 'HNAME:herst', 'EJAHR:ejahr', 'HINW:hinw', 'HERSTH:hh', 'HERSTZ:hz', 'MITA_NR:mita', 'MITA_DATE:datum', 'MITA_CODE:code', 'MITA_MEMO:memo', 'STATUS:status', 'RECIDZ:key', 'MODUL_NR:modul'), ...fotoEl(g), ...barcodeEl(g.barcode), ...wmzEl(g), ...(g.hk && !g.hkGleich ? [hkmEl(g.hk, id)] : [])] };
  const s = +o.status;
  if (s > 2) Object.assign(o, { ausbau: '', stand: '', grund: '' });
  if (g.stichNein) Object.assign(o, { stichWert: '', stichDatum: '' });
  const b = f1(g, 1);
  return { t: 'AA_METER', a: { ID: id }, c: [...liste(o, 'NR:nr', 'NE:ne', 'TYP:typ', 'STYP:styp', 'SORTNR:sortnr', 'RAUM:raum', 'ZI:zi', 'AUSBAU:ausbau', 'FAKTOR:_', 'AUSBAU_STD:stand', 'AUSBAU_GRD:grund', 'DESCM:name', 'HNAME:herst', 'EJAHR:ejahr', 'HINW:hinw', 'HERSTH:hh', 'HERSTZ:hz', 'MITA_NR:mita', 'MITA_DATE:datum', 'MITA_CODE:code', 'MITA_MEMO:memo', 'STATUS:status', 'RECIDZ:key', 'MODUL_NR:modul'), ...fotoEl({ fotos: [f1(g, 0)] }), ...liste(o, 'STICHTAG_VALUE:stichWert', 'STICHTAG_DATE:stichDatum'), ...(b.f ? [el('MITA_IMG_FILE2', b.f), el('MITA_IMG_DATE2', b.d)] : []), ...barcodeEl(g.barcode), ...wmzEl(g), ...(g.hk && !g.hkGleich ? [hkmEl(g.hk, id)] : []), ...(tauscht(s) && g.zt ? [ztMeter(g, g.zt, ne, mita)] : [])] };
}

// Gateways hängen am Auftrag, nicht an einer Nutzeinheit. Felder und Reihenfolge wie in der bisherigen App.
const GTW_FELDER = ['GTW_NR:kurz', 'GTW_NR_LONG:lang', 'TYP:typ', 'RAUM:raum', 'LAGE:lage', 'STANDORT:standort', 'EINBAU:einbau', 'AUSBAU:_', 'PORTAL:portal', 'HERSTH:herst', 'HERSTZ:name', 'RECIDZ:key', 'ARTIKEL:artNr', 'DESC:name', 'MEMO:memo'];
const gtwEl = (g, mita) => {
  const kurz = g.nr.slice(-8), b = g.barcode && barcodeGtw(g.barcode), o = { ...g, kurz, lang: g.nr.length === 16 ? g.nr : '', typ: '3000', einbau: g.ohneDatum ? '' : g.einbau, memo: g.vorhanden ? vorhandenText(g) : mehrzeilig(g.memo) };
  return { t: 'AA_GTW_NEW', a: { ID: '3000-' + kurz }, c: [...liste(o, ...GTW_FELDER), ...(g.barcode ? [el('BARCODE', g.barcode, b ? b.a : {})] : []), ...liste({ mita, datum: g.datum, st: '1', i1: f1(g, 0).f, d1: f1(g, 0).d, i2: f1(g, 1).f, d2: f1(g, 1).d }, 'MITA_NR:mita', 'MITA_DATE:datum', 'STATUS:st', 'GTW_IMAGE1:i1', 'GTW_IMAGE1_DATE:d1', 'GTW_IMAGE2:i2', 'GTW_IMAGE2_DATE:d2')] };
};

const NE_NEU = ['NE_NE', 'STREET', 'LAGE', 'NE_EXT', 'NU_NR', 'NU_NAME', 'NU_TELE', 'EMADRS', 'MITA_NR', 'MITA_DATE', 'MITA_CODE', 'MITA_MEMO', 'MITA_STAT', 'SIG_DATA', 'SIG_DATE', 'SIG_NAME', 'SIG_OPT', 'APPDATA', 'FLAG1', 'FLAG2', 'SIG_DATA_MITA', 'APP_DATA_MITA', 'SIG_DATE_MITA'];

export function erzeugeRuecklauf(exportXml, erf, { mitaNr, jetzt = new Date(), datei, teil = false, kennung = KENNUNG, hinweisJeGeraet = true }) {
  if (!/^\d{1,6}$/.test(String(mitaNr || ''))) throw new Error('Ohne Monteur-Nummer aus AbSys kann kein Rücklauf erzeugt werden.');
  const w = xmlLesen(exportXml), sys = kind(w, 'SYSTEM'), a = kind(w, 'AA_AUFTRAG'), typ = text(a, 'TYP');
  if (TYPEN[typ]?.gesperrt) throw new Error('Die Auftragsart „' + TYPEN[typ].name + '“ wird noch nicht unterstützt.');
  if (sys) { setze(sys, 'SER_NR', kennung.serNr); setze(sys, 'VER_NR', kennung.verNr); }
  setze(a, 'MITA_NR', mitaNr); setze(a, 'MITA_DATE', datumZeit(jetzt)); setze(a, 'MITA_MEMO', kennung.memo(typ)); if (teil) setze(a, 'MITA_STATUS', '1');
  if (erf.memo && !setze(a, 'MEMOA', erf.memo)) a.c.push(el('MEMOA', erf.memo));

  for (const [nr, n] of Object.entries(erf.ne || {})) {
    let k = kinder(w, 'AA_NE').find(x => x.a.ID === nr);
    if (!k) {
      if (!n.neu) throw new Error('Nutzeinheit ' + nr + ' ist im Auftrag nicht vorhanden.');
      k = { t: 'AA_NE', a: { ID: nr }, c: NE_NEU.map(t => el(t, t === 'NE_NE' ? nr : t === 'MITA_STAT' || t === 'FLAG1' || t === 'FLAG2' ? '0' : t === 'STREET' ? n.strasse : '')) };
      const i = w.c.findIndex(x => x.t === 'AA_NE' && x.a.ID > nr);
      if (i < 0) w.c.push(k); else w.c.splice(i, 0, k);
    }
    if (n.name != null) setze(k, 'NU_NAME', n.name);
    if (n.tele != null) setze(k, 'NU_TELE', n.tele);
    if (n.lage != null) setze(k, 'LAGE', n.lage);
    if (n.datum) {
      setze(k, 'MITA_NR', mitaNr); setze(k, 'MITA_DATE', n.datum); setze(k, 'MITA_CODE', n.code); setze(k, 'MITA_MEMO', mehrzeilig(n.memo)); setze(k, 'MITA_STAT', String(n.stat ?? 0));
    }
    for (const g of n.geraete || []) {
      if (g.art !== 'bestand') { k.c.push(neuesGeraet(g, nr, mitaNr, typ === '8')); continue; }
      const m = kinder(k).find(x => (x.t === 'AA_METER' || x.t === 'AA_RWM') && x.a.ID === g.id);
      if (!m) throw new Error('Gerät ' + g.id + ' ist im Auftrag nicht vorhanden.');
      (m.t === 'AA_RWM' || text(m, 'TYP') === '1500' ? bestandRwm : bestandMeter)(m, g, nr, mitaNr);
    }
    schaetzer(n).forEach(g => k.c.push(neuesGeraet({ ...g, styp: stypVon(g.typ) }, nr, mitaNr)));
    if (hinweisJeGeraet && n.datum && +n.stat === 2) for (const m of kinder(k, 'AA_METER'))
      if (text(m, 'NR') && text(m, 'TYP') !== '1500' && !+text(m, 'STATUS') && !(n.geraete || []).some(g => g.id === m.a.ID)) nichtErledigt(m, n, mitaNr);
    // Erfolglose Besuche: TM1–TM5 werden komplett neu ans Ende der Nutzeinheit geschrieben
    if ((n.tm || []).some(t => t && t.date)) {
      k.c = k.c.filter(x => typeof x !== 'object' || !/^TM[1-5]$/.test(x.t));
      for (let i = 0; i < 5; i++) { const t = n.tm[i] || {}, p = 'TM' + (i + 1); k.c.push({ t: p, a: {}, c: [el(p + '_DATE', t.date), el(p + '_CODE', t.code), el(p + '_MEMO', mehrzeilig(t.memo))] }); }
    }
  }
  // Ein Teilabschluss enthält keine Gateways, sie gehen mit dem Rest mit (wie bisher)
  if (!teil && erf.gtw?.length) { let l = kind(w, 'AA_GTW_LIST'); if (!l) w.c.push(l = { t: 'AA_GTW_LIST', a: {}, c: [] }); l.c.push(...erf.gtw.map(g => gtwEl(g, mitaNr))); }
  if (teil) {
    const fertig = x => +(erf.ne?.[x.a.ID]?.stat || 0) > 0;
    w.c = w.c.filter(x => typeof x !== 'object' || !(x.t === 'HZT_KEY' || x.t === 'AA_GTW_LIST' || (x.t === 'AA_NE' && !fertig(x))));
    if (!kinder(w, 'AA_NE').length) throw new Error('Für einen Teilabschluss muss mindestens eine Nutzeinheit abgeschlossen sein.');
  }
  return { datei: (datei ? basisName(datei) : (TYPEN[typ].kurz + '-' + text(a, 'NR'))) + '_' + dateistempel(jetzt) + '.XML', xml: xmlSchreiben(w) };
}

// Nach einem Teilabschluss: Auftrag nur noch mit den offenen Nutzeinheiten.
// zurueck: { NE: [Geräte-IDs] } – aus fertigen Nutzeinheiten bleiben diese Geräte für den Nachtermin im Auftrag
export function restAuftrag(exportXml, erf, zurueck = {}) {
  const w = xmlLesen(exportXml), istGer = x => x.t === 'AA_METER' || x.t === 'AA_RWM';
  w.c = w.c.filter(x => typeof x !== 'object' || x.t !== 'AA_NE' || zurueck[x.a.ID] || !(+(erf.ne?.[x.a.ID]?.stat || 0) > 0));
  for (const k of kinder(w, 'AA_NE')) if (zurueck[k.a.ID]) k.c = k.c.filter(x => typeof x !== 'object' || !istGer(x) || zurueck[k.a.ID].includes(x.a.ID));
  setze(kind(w, 'AA_AUFTRAG'), 'MITA_STATUS', '1');
  return { xml: xmlSchreiben(w), offen: kinder(w, 'AA_NE').length };
}
// Was ist nach dem Besuch noch zu tun? Je Nutzeinheit die offenen Geräte mit Grund.
// art: 'offen' (nichts erfasst) · 'weg' (niemand angetroffen) · 'teil' (einzelne Geräte nicht möglich)
export function offeneStellen(auftrag, erf) {
  const r = [];
  for (const n of auftrag.ne) {
    const e = erf.ne?.[n.id], stat = +(e?.datum ? e.stat ?? 0 : n.MITA_STAT || 0), da = n.geraete.filter(g => !(+g.STATUS > 0)), von = g => (e?.geraete || []).find(x => x.art === 'bestand' && x.id === g.id);
    const l = da.filter(g => { const x = von(g); return stat === 1 ? x && +x.status === 5 : stat === 2 || stat === 0 ? !(x?.ok && +x.status !== 5) : false; }); if (!l.length) continue;
    r.push({ ne: n.id, art: stat === 1 ? 'teil' : stat === 2 ? 'weg' : 'offen', geraete: l.map(g => { const x = von(g); return { id: g.id, typ: String(g.TYP), raum: x?.raum ?? g.RAUM, grund: x && +x.status === 5 ? [x.warum, (x.memo || '').trim()].filter(Boolean).join(': ') : stat === 2 ? 'Niemand angetroffen' : 'Noch nicht bearbeitet' }; }) });
  }
  return r;
}
// Eingaben aufteilen: jetzt melden und für den Nachtermin behalten. wahl = Nummern der Nutzeinheiten, die einen Nachtermin bekommen.
export function teileFuerNachtermin(auftrag, erf, wahl) {
  const jetzt = structuredClone(erf), rest = { ...leer(), ne: {}, gtw: structuredClone(erf.gtw || []) }, zurueck = {};
  for (const s of offeneStellen(auftrag, erf)) {
    const e = jetzt.ne[s.ne]; if (s.art === 'offen') { if (e) { rest.ne[s.ne] = e; delete jetzt.ne[s.ne]; } continue; }
    if (!wahl.includes(s.ne)) continue; const kopf = Object.fromEntries(['name', 'lage', 'tele', 'nutzerOk', 'tm'].filter(k => e[k] != null).map(k => [k, structuredClone(e[k])]));
    // Niemand da: Der Besuch bleibt vermerkt und geht mit dem letzten Rückläufer mit
    if (s.art === 'weg') { rest.ne[s.ne] = { ...e, stat: 0, code: e.code === 'N001' ? '' : e.code, memo: '' }; delete jetzt.ne[s.ne]; continue; }
    const ids = s.geraete.map(g => g.id); zurueck[s.ne] = ids; delete kopf.tm; rest.ne[s.ne] = { ...kopf, geraete: [] };
    e.geraete = e.geraete.filter(g => !(g.art === 'bestand' && ids.includes(g.id)));
    // Nur „nicht möglich“ gemeldet und sonst nichts: für AbSys gibt es hier noch nichts zu melden
    if (!e.geraete.length && !e.ohne?.length) { delete jetzt.ne[s.ne]; delete zurueck[s.ne]; }
  }
  return { jetzt, rest, zurueck };
}

// Alle Fotos, die im Rücklauf stehen (nur diese werden übertragen)
export function fotosImXml(xml) {
  const r = new Set();
  const lauf = k => { for (const x of kinder(k)) { if (/IMG|IMAGE/.test(x.t) && !/DATE/.test(x.t)) { const t = text(x); if (/\.jpg$/i.test(t)) r.add(t); } lauf(x); } };
  lauf(xmlLesen(xml));
  return [...r];
}

// ───────────────────────── Prüfung ─────────────────────────
// fehler:   verhindert „Gerät fertig“
// hinweise: wird dem Monteur gezeigt
// buero:    wird dem Monteur gezeigt UND hält den Rückläufer bis zur Freigabe im Büro an ([{ art, text }])
const hatFoto = l => (l || []).some(x => x?.f);
const nrLeer = n => !n || /^0+$/.test(n);
export const hatStichtag = typ => ['100', '200', '500'].includes(String(typ));
export function pruefeAufmass(hk) {
  const f = [], h = hk || {}; if (!h.grp) return ['Aufmaß: Heizkörpergruppe fehlt.'];
  const glieder = h.grp === '5', L = hkFeld(h.grp, h.art), n = k => L[k].replace(/ mm$/, ''), text = k => (HK_TEXT[h.grp] || '').split(' ').includes(k);
  if (!String(h.art || '').trim()) f.push('Aufmaß: Heizkörperart fehlt.');
  for (const k of ['lang', ...(h.grp === '7' ? [] : ['hoch', 'tief'])]) if (!String(h[k] || '').trim()) f.push('Aufmaß: ' + n(k) + ' fehlt.');
  for (const k of ['lang', 'hoch', 'tief', 'g', 'h', 'i']) if (h[k] && hkMass(h.grp, k, h[k]) === null) f.push('Aufmaß: ' + n(k) + (text(k) ? ' ist nicht lesbar. Erlaubt sind Zahlen und Angaben wie 30 x 40, Ø 32 oder 5/7/5.' : ' muss eine Zahl sein.'));
  if (glieder && h.lang && mass(h.lang) !== null && (+mass(h.lang) > 100 || +mass(h.lang) % 1)) f.push('Aufmaß: Bei Radiatoren die Anzahl der Glieder eintragen, nicht Millimeter.');
  if (['1', '2'].includes(h.grp) && !h.g) f.push('Aufmaß: ' + n('g') + ' fehlt.');
  if (glieder && !h.g && !h.h) f.push('Aufmaß: ' + n('g') + ' oder ' + n('h') + ' fehlt.');
  if (!hatFoto(h.fotos)) f.push('Foto vom Heizkörper fehlt.');
  return f;
}
// Unplausible Maße: nur Hinweise, der Monteur kann sie bestätigen. Grenzen an 1055 bisherigen Aufmaßen geprüft.
export function pruefeMasse(hk) {
  const h = hk || {}, r = [], z = k => { const x = mass(h[k]); return x ? +x : 0; }, l = z('lang'), o = z('hoch'), t = z('tief'), g = z('g'), sag = x => r.push('Aufmaß: ' + x);
  if (!h.grp || h.grp === '7') return r;
  const art = hkArt(h.grp, h.art); if (art && !HK_ARTEN[h.grp].includes(art)) sag('Die Heizkörperart „' + art + '“ gibt es in dieser Gruppe nicht. Tippfehler?');
  if (o && o < 100 && h.grp !== '3' && h.grp !== '4') sag('Bauhöhe ' + o + ' mm ist sehr klein. In Zentimetern gemessen?');
  if (o > 2600) sag('Bauhöhe ' + o + ' mm ist sehr groß. Eine Null zu viel?');
  if (t && o && t > o && h.grp !== '3' && h.grp !== '4') sag('Bautiefe (' + t + ') ist größer als die Bauhöhe (' + o + '). Vertauscht?');
  if (h.grp !== '5') {
    if (l && l < 200) sag('Baulänge ' + l + ' mm ist sehr kurz. ' + (h.grp === '1' && l < 60 ? 'Ist das ein Radiator mit ' + l + ' Gliedern?' : 'In Zentimetern gemessen?'));
    if (l > 4500) sag('Baulänge ' + l + ' mm ist sehr lang. Eine Null zu viel?');
  } else if (l > 60) sag(l + ' Glieder sind ungewöhnlich viele. Bitte nachzählen.');
  if (h.grp === '1') {
    if (o > 1000 && l && l < 1000) sag('Bauhöhe ' + o + ' und Baulänge ' + l + ': Vertauscht? Nur bei senkrechten Heizkörpern richtig.');
    const p = (art.match(/P/g) || []).length, [von, bis] = { 1: [8, 90], 2: [60, 130], 3: [125, 200] }[p] || [0, 9999];
    if (t && (t < von || t > bis)) sag('Bautiefe ' + t + ' mm passt nicht zu ' + art + ' (' + p + (p === 1 ? ' Platte' : ' Platten') + '). Bitte Tiefe und Art prüfen.');
    if (g && (g < 20 || g > 80)) sag('Sickenteilung ' + g + ' mm ist unüblich (meist 33 oder 40).');
  }
  if (h.grp === '2') { if (l && o && l > o) sag('Badheizkörper sind meist höher als breit. Baulänge ' + l + ' und Bauhöhe ' + o + ' vertauscht?'); if (z('h') > 80) sag(z('h') + ' Querstege sind sehr viele. Hier zählt die Anzahl, nicht das Maß.'); }
  if (h.grp === '5') { if (t && (t < 50 || t > 300)) sag('Bautiefe ' + t + ' mm ist für einen Radiator unüblich.'); if (z('h') && z('h') <= 80) sag('Nabenabstand ' + z('h') + ' mm ist sehr klein. Gehört der Wert zu „Länge je Glied“?'); if (g && (g < 25 || g > 120)) sag('Länge je Glied ' + g + ' mm ist unüblich (meist 45 bis 60).'); }
  return r;
}

// ───────────────────────── Heizkörper-Bibliothek ─────────────────────────
const HK_BAU = ['grp', 'art', 'hoch', 'tief', 'g', 'h', 'i'];
const meiste = l => Object.entries(l).filter(x => x[0]).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
// Führt gleiche Bauarten zusammen und lässt aus, was die Maßprüfung beanstandet. wert: Hersteller und Modell aus der Bewertung in AbSys
export function baueBibliothek(roh) {
  const m = new Map();
  for (const [grp, art0, hoch, tief, g, h, i, fm, herst, modell, n] of roh?.mass || []) {
    const b = { grp, art: hkArt(grp, art0) }; let ok = !!HK_ARTEN[grp]?.includes(b.art);
    for (const [k, v] of Object.entries({ hoch, tief, g, h, i })) { const x = hkMass(grp, k, v); if (x === null) ok = false; b[k] = x; }
    // Bisher stand die Gliedlänge oft im Feld Nabenabstand. 33 und 33,3 sind dieselbe Sickenteilung.
    if (grp === '5' && !b.g && +b.h > 0 && +b.h <= 80) { b.g = b.h; b.h = ''; }
    if (grp === '1' && b.g === '33') b.g = '33.3';
    if (['1', '2', '5'].includes(grp) && !b.g) continue;
    if (!ok || (grp !== '7' && (!b.hoch || !b.tief)) || pruefeMasse(b).length) continue;
    const id = HK_BAU.map(k => b[k]).join('|'), e = m.get(id) || { ...b, id, n: 0, F: {}, J: {}, M: {} };
    e.n += n; e.F[fm] = (e.F[fm] || 0) + n; e.J[String(herst || '').trim()] = (e.J[String(herst || '').trim()] || 0) + n; e.M[modell] = (e.M[modell] || 0) + n; m.set(id, e);
  }
  const nah = (a, b, d) => Math.abs(+a - +b) <= d;
  return [...m.values()].map(({ F, J, M, ...e }) => {
    const w = [...new Map((roh.wert || []).filter(x => x[0] === e.grp && hkArt(x[0], x[1]) === e.art && nah(x[2], e.hoch, 6) && nah(x[3], e.tief, 6) && (!e.g || !+x[4] || nah(x[4], e.g, 1))).map(x => [x[5], (x[6] + ' ' + x[7]).replace(/\s*\([^)]*$/, '').replace(/\s+/g, ' ').trim()])).values()];
    return { ...e, fm: meiste(F), j: meiste(J), modell: meiste(M), wert: w.length === 1 ? w[0] : '' };
  }).sort((a, b) => b.n - a.n);
}
// Vorschläge: Gruppe muss gleich sein, alles schon Eingetragene muss passen (Höhe und Tiefe auf 6 mm genau)
export function sucheBauart(bib, hk) {
  if (!hk?.grp || !(hk.art || hk.hoch)) return [];
  const art = hkArt(hk.grp, hk.art), passt = (k, b) => { const v = String(hk[k] || ''); return !v || (['hoch', 'tief', 'g'].includes(k) && mass(v) && mass(b[k]) ? Math.abs(+mass(v) - +mass(b[k])) <= (k === 'g' ? 0.5 : 6) : v === b[k]); };
  return bib.filter(b => b.grp === hk.grp && (!art || b.art === art) && ['hoch', 'tief', 'g', 'h', 'i'].every(k => passt(k, b)));
}
// Häufigste Kombinationen der Formmerkmale, zuerst die derselben Heizkörperart
export function haeufigeFm(bib, grp, art, max = 3) {
  const z = {}; for (const b of bib) if (b.grp === grp && b.fm && !/X1/.test(b.fm)) z[b.fm] = (z[b.fm] || 0) + b.n * (b.art === hkArt(grp, art) ? 100 : 1);
  return Object.entries(z).sort((a, b) => b[1] - a[1]).slice(0, max).map(x => x[0]);
}

const UNBEKANNT = '?';
// Raum „Unbekannt“ nur mit Begründung, das Büro sieht nach
function pruefeRaum(o, was, f, b) {
  if (!String(o.raum || '').trim()) f.push('Raum fehlt' + was + '.');
  else if (o.raum === UNBEKANNT) { if (!(o.raumGrund || '').trim()) f.push('Raum „Unbekannt“' + was + ': Bitte kurz begründen.'); else b.push({ art: 'raum', text: 'Raum unbekannt' + was + ': ' + o.raumGrund.trim() }); }
}
// Steht ein Gateway oder Repeater in der Materialliste?
export const gatewayGeplant = auftrag => (auftrag.material || []).filter(m => m.TYP === '3000' || m.STYP === 'GTW' || /gateway/i.test(m.ZA_DESC || ''));
export function pruefeGtw(auftrag, erf, g) {
  const f = [], b = [], nr = g.nr || '', kurz = nr.slice(-8);
  if (!nr) f.push('Gerätenummer fehlt.');
  else if (!/^([0-9A-F]{8}|[0-9A-F]{16})$/.test(nr)) f.push('Die Nummer muss 8 oder 16 Stellen haben (Ziffern und A bis F).');
  else if ((erf.gtw || []).some(x => x !== g && x.uid !== g.uid && (x.nr || '').slice(-8) === kurz)) f.push('Gateway ' + kurz + ' ist schon erfasst.');
  if (nr && !g.barcode && !g.tippGrund) f.push('Nummer eingetippt: Bitte scannen oder den Grund wählen.');
  if (!g.name) f.push('Gerätetyp fehlt.'); else if (g.typErkannt) f.push('Erkannten Gerätetyp bitte bestätigen.');
  if (!g.portal) f.push('Portal fehlt.');
  pruefeRaum(g, '', f, b);
  if (!(g.lage || '').trim()) f.push('Lage fehlt.');
  if (!(g.standort || '').trim()) f.push('Standort fehlt.');
  if (!(g.vorhanden && g.ohneDatum) && !istDatum(g.einbau)) f.push('Einbaudatum fehlt.' + (g.vorhanden ? ' Ist es nicht bekannt, bitte ankreuzen.' : ''));
  if (!hatFoto(g.fotos)) f.push('Foto vom Gateway fehlt.');
  // Bis ein Testimport bestätigt ist, soll niemand unbemerkt ein Gateway nach AbSys geben
  b.push({ art: 'gateway', text: 'Gateway ' + kurz + (g.vorhanden ? ' aufgenommen' : ' eingebaut') + '. Nach dem Import bitte in AbSys nachsehen, ob es angekommen ist' });
  return { fehler: f, hinweise: [], buero: b };
}
export function pruefeGeraet(auftrag, erf, nr, g) {
  const f = [], h = [], b = [], s = +g.status, einbauNeu = g.art === 'neu' || g.art === 'rwm';
  const original = g.art === 'bestand' ? auftrag.ne.find(n => n.id === nr)?.geraete.find(x => x.id === g.id) : null;
  const typ = String(g.art === 'rwm' ? '1500' : original?.TYP || g.typ), rwm = typ === '1500';
  const std = (x, name) => { if (x && stand(x) === null) f.push(name + ' ist keine gültige Zahl.'); };
  const dat = (x, name) => { if (x && !istDatum(x)) f.push(name + ' ist kein gültiges Datum.'); };
  dat(g.ausbau, 'Ausbaudatum'); dat(g.stichDatum, 'Stichtag'); std(g.stichWert, 'Stichtagswert');
  const neu = einbauNeu ? g : tauscht(s) ? g.zt || {} : null, wieder = !!g.wieder && s === 1, fort = !!g.fort && s === 2, platz = istPlatzhalter(original?.NR), leer = !!g.leer && s === 1 && (platz || istVirtuell(original));

  if (!einbauNeu) {
    if (!(s >= 1 && s <= 5)) f.push('Bitte wählen, was mit dem Gerät gemacht wurde.');
    if (g.art === 'alt' && nrLeer(g.nr)) f.push('Gerätenummer des alten Geräts fehlt.');
    if (g.art === 'alt' && s === 4 && typ === '500' && !+(g.bauart || 0)) f.push('Kältezähler: Kompakt oder Split angeben.');
    if (g.art === 'alt' && s === 4 && typ === '200') { if (!+(g.hzww || 0) && !nurKmz(g.name)) f.push('Wärmezähler: Heizung oder Warmwasser angeben.'); if (!+(g.bauart || 0)) f.push('Wärmezähler: Kompakt oder Split angeben.'); }
    if (g.art === 'alt' && auftrag.ne.find(n => n.id === nr)?.geraete.some(x => x.TYP === typ && x.NR === g.nr)) f.push('Gerät ' + kurzNr(g.nr) + ' steht schon im Auftrag. Bitte dort bearbeiten.');
    // Testimport 25.12.2026: Bei STATUS 3 bleibt das alte Gerät in AbSys aktiv, die Einheit hätte dann beide
    if (s === 3) f.push('Ein vorhandenes Gerät muss beendet werden. Bitte Ausbau oder „Nicht mehr vorhanden“ wählen; zusätzliche Geräte als „Neues Gerät ohne Vorgänger“ aufnehmen.');
    if (platz && wieder) f.push('Im Auftrag steht nur ein Platzhalter. Bitte das vorhandene Gerät mit seiner Nummer als „Altes Gerät“ aufnehmen.');
    if (g.nrFalsch && !g.nrIst || platz && !g.nrIst && !fort && !leer && (s === 1 || s === 2 || s === 4)) f.push('Tatsächliche Nummer des alten Geräts fehlt.');
    if (g.nrIst && !platz) b.push({ art: 'nummer', text: 'Altes Gerät hat vor Ort eine andere Nummer: ' + kurzNr(g.nrIst) + ' statt ' + kurzNr(original?.NR || g.nr) });
    if (fort) {
      if (!g.ausbau) f.push('Datum fehlt.');
      if (!g.grund) f.push('Ausbaugrund fehlt.');
      if (!hatFoto(g.fotos)) f.push('Foto der Stelle fehlt, an der das Gerät war.');
      if (!platz) b.push({ art: 'fort', text: kurzNr(original?.NR || g.nr) + ' nicht mehr vorhanden, Ausbau ohne Stand' + (original?.ABL_STD ? ' (letzte Ablesung ' + original.ABL_STD + ' am ' + original.ABL_DATE + ')' : '') });
    } else if (leer) {
      if (!g.ausbau) f.push('Einbaudatum fehlt.');
    } else if (s === 1 || s === 2) {
      if (!g.ausbau) f.push('Ausbaudatum fehlt.');
      if (!g.grund) f.push('Ausbaugrund fehlt.');
      if (!hatFoto(g.fotos)) f.push(rwm ? 'Foto vom alten Rauchmelder fehlt.' : 'Foto vom alten Gerät mit Stand fehlt.');
      if (!rwm) {
        if (!g.stand) { if (!g.ohneStand) f.push('Ausbaustand fehlt. Ist er nicht feststellbar, bitte den Grund wählen.'); else b.push({ art: 'stand', text: 'Kein Ausbaustand: ' + g.ohneStand }); } else std(g.stand, 'Ausbaustand');
        // Heizkostenverteiler beginnen nach dem Stichtag wieder bei null: bei 461 echten Ausbauten lag der Stand 207-mal unter der letzten Ablesung
        if (typ !== '100' && original?.ABL_STD && g.stand && stand(g.stand) && +stand(g.stand) < +original.ABL_STD) b.push({ art: 'stand', text: 'Ausbaustand ' + g.stand + ' ist kleiner als die letzte Ablesung (' + original.ABL_STD + ' am ' + original.ABL_DATE + ')' });
        // Zähler: sprunghafter Anstieg gegenüber dem letzten Jahresverbrauch (bei 125 echten Ausbauten 6 Treffer)
        if (['200', '300', '400', '500'].includes(typ) && original?.ABL_STD && g.stand && stand(g.stand)) { const seit = +stand(g.stand) - +original.ABL_STD, jahr = original.ABL_V_STD ? +original.ABL_STD - +original.ABL_V_STD : 0; if (seit > Math.max(50, 5 * jahr)) b.push({ art: 'stand', text: 'Ausbaustand ' + g.stand + ' ist auffällig hoch (letzte Ablesung ' + original.ABL_STD + ' am ' + original.ABL_DATE + ')' }); }
        if (hatStichtag(typ) && !g.stichNein) { if (!g.stichWert) f.push('Stichtagswert fehlt. Ist er nicht ablesbar, bitte ankreuzen.'); else if (!g.stichDatum) f.push('Stichtag fehlt.'); }
      }
    }
    if (s === 5) { if (!g.warum) f.push('Warum war kein Tausch möglich? Bitte den Grund wählen.'); else if (g.warum === 'Anderer Grund' && !(g.memo || '').trim()) f.push('Bitte den anderen Grund als Bemerkung beschreiben.'); if (!hatFoto(g.fotos)) f.push('Foto als Beleg fehlt (nicht möglich).'); }
  }
  if (g.art === 'alt' || !neu && g.raum != null && g.raum !== original?.RAUM) pruefeRaum(g, neu ? ' beim alten Gerät' : '', f, b);
  if (neu) {
    if (nrLeer(neu.nr)) f.push(g.vorhanden ? 'Gerätenummer fehlt.' : 'Gerätenummer des neuen Geräts fehlt.');
    else {
      if (neu.nr.length > (rwm ? 12 : 9)) f.push('Gerätenummer darf höchstens ' + (rwm ? 12 : 9) + ' Stellen haben.');
      if (!wieder && !neu.barcode && !neu.tippGrund) f.push('Nummer eingetippt: Bitte scannen oder den Grund wählen.');
    }
    if (g.vorhanden) {
      if (g.eigen !== '1' && g.eigen !== '0') f.push('Bitte angeben: unser Gerät oder Fremdgerät.');
      if (!/^20\d\d$/.test(g.bis || '')) f.push('Austauschjahr fehlt. Es steht meist auf dem Gerät.');
      if (g.ohneDatum) b.push({ art: 'ohneDatum', text: 'Einbaudatum unbekannt, Austausch bis ' + (g.bis || '?') });
      else if (istDatum(g.einbau) && +datumIso(g.einbau).replace(/-/g, '') > +datumIso(datum(new Date())).replace(/-/g, '')) f.push('Das Einbaudatum liegt in der Zukunft.');
    }
    if (!(g.vorhanden && g.ohneDatum) && !istDatum(neu.einbau)) f.push('Einbaudatum fehlt.' + (g.vorhanden ? ' Ist es nicht bekannt, bitte ankreuzen.' : ''));
    pruefeRaum(neu, '', f, b);
    if (!neu.name && !neu.artNr) f.push('Gerätetyp des neuen Geräts fehlt.'); else if (neu.typErkannt) f.push('Erkannten Gerätetyp bitte bestätigen.');
    if (!rwm) std(neu.stand, 'Einbaustand');
    if (!rwm && !neu.ejahr) h.push('Eichjahr des neuen Geräts fehlt.');
    if (!hatFoto(neu.fotos)) f.push(wieder ? 'Foto vom wieder montierten Gerät fehlt.' : g.vorhanden ? 'Foto vom Rauchmelder mit Nummer fehlt.' : 'Foto vom neuen Gerät mit Nummer fehlt.');
    if (typ === '500' && !wieder && !+(neu.bauart || 0)) f.push('Kältezähler: Kompakt oder Split angeben.');
    if (typ === '200' && !wieder) { if (!+(neu.hzww || 0) && !nurKmz(neu.name)) f.push('Wärmezähler: Heizung oder Warmwasser angeben.'); if (!+(neu.bauart || 0)) f.push('Wärmezähler: Kompakt oder Split angeben.'); }
    const plan = (auftrag.material || []).filter(m => m.ZE_KEY && m.TYP === typ);
    if (!wieder && plan.length && neu.key && !plan.some(m => m.ZE_KEY === neu.key)) { if (!(neu.abwGrund || '').trim()) f.push('Anderes Gerät als geplant: Bitte den Grund angeben.'); b.push({ art: 'geplant', text: 'Anderes Gerät als geplant: ' + neu.name + (neu.abwGrund ? ' (' + neu.abwGrund.trim() + ')' : '') }); }
    if (!nrLeer(neu.nr)) {
      const altNr = original ? original.NR : g.art === 'alt' ? g.nr : null;
      if (wieder && mitA(altNr)) b.push({ art: 'wiederA', text: 'Altgerät ' + kurzNr(neu.nr) + ' wieder montiert, altes Gerät steht als ' + altNr + ' in AbSys' });
      // AbSys lehnt den Import des Geräts sonst ab: „1204 - Beim akt. Zähler ist bereits ein Ersatzzähler definiert …“
      if (original?.ersetzt && geraeteNr(original.ersetzt, rwm) !== neu.nr) b.push({ art: 'ersatz', text: 'In AbSys ist für ' + kurzNr(original.NR) + ' schon ' + kurzNr(original.ersetzt) + ' als Ersatz eingetragen. AbSys lehnt ' + kurzNr(neu.nr) + ' sonst ab (Fehler 1204). Bitte zuerst dort den alten Ersatz-Eintrag klären' });
      if (wieder && !mitA(altNr)) { if (neu.nr !== altNr) f.push('Bei „wieder montiert“ muss die Nummer gleich bleiben.'); b.push({ art: 'wieder', text: 'Altgerät ' + kurzNr(neu.nr) + ' wieder montiert' }); }
      else if (wieder && neu.nr !== ohneA(altNr)) f.push('Bei „wieder montiert“ muss die Nummer ' + kurzNr(ohneA(altNr)) + ' sein.');
      else if (neu.nr === (wieder ? null : ohneA(altNr))) f.push('Neues und altes Gerät haben dieselbe Nummer. Wurde das alte Gerät wieder montiert, bitte „Altgerät wieder montiert“ wählen.');
      else for (const [ort, v] of vergeben(auftrag, erf, g)) if (v === nrArt(typ) + '-' + neu.nr) {
        if (ort === nr) f.push('Gerät ' + kurzNr(neu.nr) + ' ist in dieser Nutzeinheit schon vorhanden und darf nicht neu angelegt werden. ' + (wieder ? 'Bitte im Büro klären.' : 'Bitte beim vorhandenen Gerät „Altgerät wieder montiert“ wählen.'));
        else b.push({ art: 'doppelt', text: 'Gerät ' + kurzNr(neu.nr) + ' ist auch in NE ' + ort + ' vorhanden' });
        break;
      }
    }
  }
  // Aufmaß: neu ohne Vorgänger und Neuaufnahme immer, beim Tausch nur wenn der Heizkörper geändert wurde
  if (typ === '100' && !(rwm)) {
    if (g.hk && !g.hkGleich) { f.push(...pruefeAufmass(g.hk)); h.push(...pruefeMasse(g.hk)); }
    else if (g.art === 'neu' || (g.art === 'alt' && (tauscht(s) || s === 4))) f.push('Heizkörper-Aufmaß fehlt.');
    else if (tauscht(s) && platz) f.push('Heizkörper-Aufmaß fehlt.');
    else if (tauscht(s) && !g.hkGleich) f.push('Heizkörper: Bitte „unverändert“ bestätigen oder neu aufmessen.');
  }
  return { fehler: f, hinweise: h, buero: b };
}

// Gerätebestand je Art vorher und nachher. Bei Neuaufnahme und Ersteinbau Rauchmelder ist Zuwachs der Auftrag und kein Befund.
// Name und Lage gehören zu jeder Nutzeinheit; 2000 (Allgemein) und 3000 (Fremd/Reserve) haben keinen Nutzer
export const nutzerFehlt = (nr, w) => /^[23]\d{3}$/.test(nr) ? [] : [...((w.name || '').trim() ? [] : ['Name']), ...((w.lage || '').trim() ? [] : ['Lage'])];

export function pruefeNe(auftrag, erf, nr) {
  const n = auftrag.ne.find(x => x.id === nr), l = erf.ne?.[nr]?.geraete || [], vor = {}, nach = {}, b = [], f = [], typVon = g => String(g.art === 'rwm' ? '1500' : g.typ || n?.geraete.find(x => x.id === g.id)?.TYP);
  const plus = (o, t, x) => { o[t] = (o[t] || 0) + x; };
  for (const g of n?.geraete || []) if (+g.STATUS !== 2) { plus(vor, g.TYP, 1); plus(nach, g.TYP, 1); }
  for (const g of l) { const t = typVon(g), s = +g.status; if (g.art === 'bestand') { if (s === 2) plus(nach, t, -1); } else if (g.art !== 'alt' || s !== 2) plus(nach, t, 1); }
  const zuwachsOk = ['8', '9'].includes(auftrag.kopf.TYP), arten = [...new Set([...Object.keys(vor), ...Object.keys(nach)])].sort((x, y) => x - y);
  const zeilen = arten.map(t => ({ typ: t, name: GERAETE[stypVon(t)]?.name || t, vor: vor[t] || 0, nach: nach[t] || 0 }));
  if (n) for (const z of zeilen) {
    if (z.vor !== z.nach && !(zuwachsOk && z.nach > z.vor)) b.push({ art: 'bestand', text: z.name + ': vorher ' + z.vor + ', nachher ' + z.nach });
    const nichtMoeglich = l.filter(g => typVon(g) === z.typ && +g.status === 5).length, ohneVor = l.filter(g => typVon(g) === z.typ && (g.art === 'neu' || g.art === 'rwm' && !g.vorhanden)).length;
    // Neue Geräte ohne Vorgänger: erst klären, was mit jedem alten Gerät derselben Art ist
    if (ohneVor) { const ungeklaert = n.geraete.filter(x => x.TYP === z.typ && +x.STATUS !== 2 && !l.some(g => g.id === x.id && g.ok)); if (ungeklaert.length) f.push('Neue ' + z.name + ' ohne Vorgänger eingebaut. Bitte zuerst angeben, was mit den alten ist: ' + ungeklaert.map(x => istPlatzhalter(x.NR) ? 'Platzhalter ' + kurzNr(x.NR).replace('#', '') : kurzNr(x.NR)).join(', ')); }
    if (nichtMoeglich && ohneVor) b.push({ art: 'vorgaenger', text: ohneVor + ' neue ' + z.name + ' ohne Vorgänger, ' + nichtMoeglich + ' alte als „nicht möglich“ gemeldet' });
  }
  return { zeilen, fehler: f, buero: b };
}

// Alle Befunde eines Rückläufers für das Büro: [{ ne, nr, art, text }]
export function pruefeAuftrag(auftrag, erf, nurNe, ohneGtw) {
  const r = [];
  if (!ohneGtw) for (const g of erf.gtw || []) pruefeGtw(auftrag, erf, g).buero.forEach(x => r.push({ ne: '', nr: g.nr.slice(-8), ...x }));
  for (const [nr, n] of Object.entries(erf.ne || {})) {
    if (nurNe && !nurNe.includes(nr)) continue;
    pruefeNe(auftrag, erf, nr).buero.forEach(x => r.push({ ne: nr, nr: '', ...x })); ohneBefunde(n).forEach(x => r.push({ ne: nr, ...x }));
    for (const g of n.geraete || []) pruefeGeraet(auftrag, erf, nr, g).buero.forEach(x => r.push({ ne: nr, nr: kurzNr(g.nr || auftrag.ne.find(q => q.id === nr)?.geraete.find(q => q.id === g.id)?.NR), ...x }));
  }
  return r;
}
// Auftrag auf bestimmte Nutzeinheiten beschränken (vom Büro zurückgegebener Teil-Rücklauf)
export function nurNutzeinheiten(xml, ids) { const w = xmlLesen(xml); w.c = w.c.filter(x => typeof x !== 'object' || x.t !== 'AA_NE' || ids.includes(x.a.ID)); return xmlSchreiben(w); }
// Kältezähler stehen in AbSys unter 200, in der App unter 500: dieselbe Nummer gilt als vergeben
const nrArt = t => String(t) === '500' ? '200' : String(t);
function vergeben(auftrag, erf, ausser) {
  const r = [];
  for (const n of auftrag.ne) for (const x of n.geraete) if (x.id !== ausser.id) r.push([n.id, nrArt(x.TYP) + '-' + x.NR]);
  for (const [nr, n] of Object.entries(erf.ne || {})) for (const x of n.geraete || []) {
    if (x === ausser || (x.uid && x.uid === ausser.uid)) continue;
    const t = x.typ || auftrag.ne.find(q => q.id === nr)?.geraete.find(q => q.id === x.id)?.TYP;
    if (x.art !== 'bestand') r.push([nr, nrArt(t) + '-' + x.nr]);
    if (tauscht(x.status) && x.zt) r.push([nr, nrArt(t) + '-' + x.zt.nr]);
  }
  return r;
}

export const leer = () => ({ memo: '', ne: {}, gtw: [] });
export const stypVon = typ => STYP_ZU_TYP[String(typ)] || '';
// Kürzel für die Anzeige: AbSys nennt den Kältezähler KTZ, im Haus heißt er KMZ
export const kurzArt = typ => GERAETE[stypVon(typ)]?.kurz || stypVon(typ);

// ───────── Ablauf bei der Montage ─────────
// Reihenfolge der Gerätearten in der Liste und beim Weitergehen
export const ART_FOLGE = ['100', '200', '500', '300', '400', '1500'];
const artRang = t => (ART_FOLGE.indexOf(String(t)) + 1 || 99) + (String(t) === '1500' ? 100 : 0);
// Geräte einer Nutzeinheit nach Geräteart, darin Raum für Raum, Rauchmelder am Ende
export function laufweg(geraete) {
  const raeume = [...new Set(geraete.map(g => g.RAUM || ''))], w = g => artRang(g.TYP) * 1e4 + raeume.indexOf(g.RAUM || '');
  return geraete.map((g, i) => [g, i]).sort((x, y) => w(x[0]) - w(y[0]) || x[1] - y[1]).map(x => x[0]);
}
export const nachArt = l => [...new Set(l.map(x => String(x.typ)))].sort((a, b) => artRang(a) - artRang(b)).map(typ => ({ typ, l: l.filter(x => String(x.typ) === typ) }));
// Was fehlt als Nächstes? { art: feld|foto|scan|typ|katalog|raum|pruef, ziel, text }, null = Gerät ist vollständig
export function naechsterSchritt(auftrag, erf, nr, g) {
  const fehler = pruefeGeraet(auftrag, erf, nr, g).fehler; if (!fehler.length) return null;
  const o = g.art === 'bestand' ? auftrag.ne.find(n => n.id === nr)?.geraete.find(x => x.id === g.id) : null, typ = String(g.art === 'rwm' ? '1500' : o?.TYP || g.typ), rwm = typ === '1500', s = +g.status, platz = istPlatzhalter(o?.NR);
  const S = (art, ziel, text) => ({ art, ziel, text }), einbauNeu = g.art === 'neu' || g.art === 'rwm', raumOffen = z => !z.raum || z.raum === UNBEKANNT && !(z.raumGrund || '').trim();
  const raum = (z, p) => !z.raum ? S('raum', p + 'raum', 'Raum wählen') : S('feld', p + 'raumGrund', 'Raum begründen');
  const geraet = (z, pf, neu) => {
    const p = pf ? pf + '.' : '';
    if (nrLeer(z.nr)) return S('scan', pf, neu && !z.vorhanden ? 'Neues Gerät scannen' : 'Gerät scannen');
    if (neu && !z.barcode && !z.tippGrund) return S('feld', p + 'tippGrund', 'Warum getippt?');
    if (z.typErkannt) return S('typ', pf, 'Gerätetyp bestätigen');
    if (neu && !z.name && !z.artNr) return S('katalog', pf, 'Gerätetyp wählen');
    if (z.vorhanden && z.eigen !== '1' && z.eigen !== '0') return S('feld', 'eigen', 'Wem gehört es?');
    if (neu && typ === '200' && !+(z.hzww || 0) && !nurKmz(z.name)) return S('feld', p + 'hzww', 'Heizung oder Warmwasser');
    if (neu && (typ === '200' || typ === '500') && !+(z.bauart || 0)) return S('feld', p + 'bauart', 'Kompakt oder Split');
    if (neu && fehler.some(x => /^Anderes Gerät als geplant/.test(x))) return S('feld', p + 'abwGrund', 'Abweichung begründen');
    if (raumOffen(z)) return raum(z, p);
    return neu && !hatFoto(z.fotos) ? S('foto', p + 'fotos', z.vorhanden ? 'Foto mit Nummer' : 'Foto neues Gerät') : null;
  };
  let x = null;
  if (einbauNeu) x = geraet(g, '', true);
  else {
    if (g.art === 'alt') x = geraet(g, '', false);
    if (!x && !(s >= 1 && s <= 5)) x = S('feld', 'status', 'Was wurde gemacht?');
    if (!x && fehler.some(y => /^Tatsächliche Nummer/.test(y))) x = S('feld', 'nrIst', 'Nummer am Gerät');
    if (!x && (s === 1 || s === 2) && !g.leer) {
      if (!g.fort && !rwm && !g.stand && !g.ohneStand) x = S('feld', 'stand', 'Ausbaustand');
      else if (!g.grund) x = S('feld', 'grund', 'Ausbaugrund');
      else if (!hatFoto(g.fotos)) x = S('foto', 'fotos', g.fort ? 'Foto der Stelle' : 'Foto altes Gerät');
      else if (!g.fort && !rwm && hatStichtag(typ) && !g.stichNein && !g.stichWert) x = S('feld', 'stichWert', 'Stichtagswert');
    }
    if (!x && s === 5) x = !g.warum ? S('feld', 'warum', 'Warum nicht möglich?') : !hatFoto(g.fotos) ? S('foto', 'fotos', 'Foto als Beleg') : null;
    if (!x && s === 1 && g.zt) x = g.wieder ? (raumOffen(g.zt) ? raum(g.zt, 'zt.') : !hatFoto(g.zt.fotos) ? S('foto', 'zt.fotos', 'Foto nach der Montage') : null) : geraet(g.zt, 'zt', true);
  }
  if (!x && typ === '100') {
    const h = g.hk || {}, hf = pruefeAufmass(g.hk);
    if (fehler.some(y => /unverändert/.test(y))) x = S('feld', 'hkGleich', 'Heizkörper unverändert?');
    else if (fehler.some(y => /Aufmaß|Heizkörper/.test(y))) {
      const k = !h.grp ? 'grp' : !String(h.art || '').trim() ? 'art' : h.grp !== '7' && !h.hoch ? 'hoch' : h.grp !== '7' && !h.tief ? 'tief' : !h.lang ? 'lang' : '';
      x = k ? S('feld', 'hk.' + k, 'Heizkörper aufmessen') : hf.length === 1 && !hatFoto(h.fotos) ? S('foto', 'hk.fotos', 'Foto Heizkörper') : null;
    }
  }
  return x || S('pruef', '', 'Fehlendes ansehen');
}
// Ausbaugrund vom vorigen Gerät: zuerst aus derselben Nutzeinheit, sonst von derselben Geräteart. Defekte gelten nur für ein Gerät.
export function letzterGrund(auftrag, erf, nr, typ) {
  const l = Object.entries(erf.ne || {}).flatMap(([ne, n]) => (n.geraete || []).filter(g => g.ok && g.grund && !g.fort && !g.leer && !g.wieder && [1, 2].includes(+g.status)).map(g => ({ ne, grund: g.grund, d: datumIso((g.datum || '').slice(0, 10)) + (g.datum || '').slice(10), typ: String(auftrag.ne.find(q => q.id === ne)?.geraete.find(q => q.id === g.id)?.TYP || g.typ) })));
  const passt = x => (x.typ === '1500') === (typ === '1500') && !/defekt/i.test(x.grund) && ausbauGruende(typ).includes(x.grund) && (x.ne === nr || x.typ === typ);
  return l.filter(passt).sort((x, y) => (y.ne === nr) - (x.ne === nr) || (x.d < y.d ? 1 : x.d > y.d ? -1 : 0))[0]?.grund || '';
}
// Foto prüfen, ohne Dienst von außen: { dunkel, unscharf }. px = RGBA, b × h Bildpunkte.
// Schärfe: der steilste Sprung zwischen Nachbarpunkten im Verhältnis zum Kontrast der Umgebung. Quer über 5 Punkte gemittelt,
// sonst täuscht Bildrauschen Schärfe vor; waagerecht und senkrecht getrennt, sonst fallen verwackelte Bilder nicht auf.
export function pruefeFoto(px, b, h) {
  const g = new Uint8Array(b * h); let summe = 0, hell = 0;
  for (let i = 0; i < g.length; i++) { const v = px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11; g[i] = v; summe += v; if (v > 90) hell++; }
  const richtung = (lang, quer, dl, dq) => {
    const r = [];
    for (let q = 0; q + 5 <= quer; q += 15) for (let l = 0; l + 32 <= lang; l += 32) {
      let min = 255, max = 0, sprung = 0, vor = -1;
      for (let i = l; i < l + 32; i++) { let v = 0; for (let j = 0; j < 5; j++) v += g[i * dl + (q + j) * dq]; v /= 5; if (v < min) min = v; if (v > max) max = v; if (vor >= 0 && Math.abs(v - vor) > sprung) sprung = Math.abs(v - vor); vor = v; }
      if (max - min > 45) r.push(sprung / (max - min));
    }
    return r.length < 12 ? null : r.sort((x, y) => y - x)[Math.floor(r.length * 0.15)];
  };
  const w = [richtung(b, h, 1, b), richtung(h, b, b, 1)].filter(x => x !== null), wert = w.length ? Math.min(...w) : null;
  return { dunkel: summe / g.length < 38 && hell / g.length < 0.04, unscharf: wert !== null && wert < SCHARF, wert };
}
const SCHARF = 0.2;
