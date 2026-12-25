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
  HKV: { typ: '100', name: 'Heizkostenverteiler' }, WMZ: { typ: '200', name: 'Wärmezähler' }, KTZ: { typ: '210', name: 'Kältezähler' }, WWZ: { typ: '300', name: 'Warmwasserzähler' },
  KWZ: { typ: '400', name: 'Kaltwasserzähler' }, STR: { typ: '600', name: 'Stromzähler' }, ALG: { typ: '1000', name: 'Allgemeinzähler' }, RWM: { typ: '1500', name: 'Rauchmelder' },
};
const STYP_ZU_TYP = Object.fromEntries(Object.entries(GERAETE).map(([k, v]) => [v.typ, k]));
export const STATUS = { 1: 'Ausgebaut und neues Gerät eingebaut', 2: 'Ausgebaut, kein neues Gerät', 3: 'Nur neues Gerät eingebaut (ohne Ausbau)', 4: 'Kein Tausch, nicht notwendig (nur erfasst)', 5: 'Kein Tausch, nicht möglich' };
export const NE_STAT = { 0: 'Offen', 1: 'Abgeschlossen', 2: 'Nachtermin nötig', 3: 'Manuell abgeschlossen' };
export const AUSBAU_GRD = ['Eichtausch', 'Heizkörpertausch', 'Heizkörpertausch mit Altgerät', 'Heizkörpertausch ohne Altgerät', 'Modernisierung', 'Umrüstung', 'Zähler defekt', 'Zähler defekt mit Gewährleistung', 'Zähler defekt ohne Gewährleistung', 'Zähler defekt Fremdverschulden', 'Tausch aus Kulanz'];
export const AUSBAU_GRD_RWM = ['Austausch', 'Modernisierung', 'RWM defekt', 'RWM nicht vorhanden', 'Umrüstung'];
// Aufgaben bei der Gerätekontrolle: Bit → Text (Auftrag: AUFGABEB, Antwort: ANTWORTB)
export const ZKO_AUFGABEN = ['Prüfung Zähler/Netzwerk', 'Aufmaß', 'Zählertausch', 'Zählertausch mit Aufmaß', 'Prüfung Funkmodul', 'Austausch Funkmodul'];
export const ZKO_AUFGABEN_RWM = { 0: 'Prüfung RWM/Netzwerk', 2: 'Tausch RWM', 5: 'Prüfung auf Demontage' };
export const ZKO_ANTWORTEN_RWM = { 0: 'Prüfung RWM/Netzwerk', 2: 'Tausch RWM', 6: 'RWM war demontiert' };
export const HK_GRUPPEN = { 1: 'Plattenheizkörper', 2: 'Badheizkörper', 3: 'Konvektor / Lamellen', 4: 'Rohr- / Fußleistenkonvektor', 5: 'Radiator', 6: 'Raumwärmer / Sonderheizkörper', 7: 'Rohre / Bodenkanal / Nische' };
export const HK_ARTEN = {
  1: ['P', 'PC', 'PK', 'PKC', 'PKP', 'PKPC', 'PKKP', 'PKKPC', 'PKKPK', 'PKKPKC', 'PKKPKP', 'PKKPKPC', 'PPC', 'GP', 'GPC', 'GPK', 'GPKC', 'GPKP', 'GPKPC', 'GPKKP', 'GPKKPC', 'GPKKPK', 'GPKKPKC'],
  2: ['Bad'], 3: ['KV', 'LP', 'LPL', 'LPLLPL', 'LPLLPLLPL', 'LPLPL', 'P', 'PL', 'PLLP', 'PLLPL', 'PLP', 'PLPL', 'PLPLP', 'PP', 'PPP', '3PL', '3LPL', '4PL', '4LPL', '5PL', '5LPL'],
  4: ['RKV', 'FKV'], 5: ['RS', 'RR', 'RG', 'RRG', 'RA', 'RRA', 'RK', 'RP', 'Falt-RS', 'Bank', 'Schrank'], 6: ['RW', 'SHK'], 7: ['R', 'RL', 'BK', 'NK', 'BWK'],
};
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
export const geraeteNr = (nr, rwm) => String(nr ?? '').trim().toUpperCase().padStart(rwm ? 12 : 9, '0');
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
    geraete: kinder(n).filter(g => (g.t === 'AA_METER' || g.t === 'AA_RWM') && text(g, 'NR')).map(g => ({ tag: g.t, id: g.a.ID, ...felder(g), hkm: kind(g, 'AA_HKM') ? felder(kind(g, 'AA_HKM')) : null })),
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
const QDS = 'Barcode okay (Qundis-Zähler)', EI = 'Barcode okay (EiElectronics)';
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
      else if (/^9D.{4}$/.test(t)) a.YCONFORM = t.slice(2); else if (t.length > 2 && t[0] === 'S') nr = t.slice(1).length === 10 ? t.slice(3) : t.slice(1);
    }
    if (!nurZ(nr)) return null;
    const r = { DEVICE: nr }; for (const k of ['MANU', 'PRODUCT', 'DUEDAY', 'YCONFORM']) if (a[k] && a[k] !== 'YY.YY') r[k] = a[k];
    return { nr, jahr: /^\d{4}$/.test(a.YCONFORM || '') ? a.YCONFORM : '', a: { ...r, STATUS: QDS } };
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
const barcodeEl = (roh, immer) => { if (!roh) return immer ? [el('BARCODE')] : []; const b = barcode(roh); return [el('BARCODE', roh, b ? b.a : {})]; };

// ───────────────────────── Rücklauf erzeugen ─────────────────────────
// Aufbau der Eingaben („erf“), alles optional:
//   memo                      Bemerkung zum Auftrag (MEMOA)
//   ne[NE] = { name, tele, lage, code, memo, stat, datum, tm:[{date,code,memo}], neu, geraete:[Gerät] }
//   Gerät  = { art:'bestand'|'alt'|'neu'|'rwm', id (nur bestand), status, datum, code, memo, … , fotos:[{f,d}], zt:{…}, hk:{…} }
const f1 = (g, i) => (g.fotos || [])[i] || { f: '', d: '' };
const fotoEl = (g, zwei = 'wennDa') => {
  const a = f1(g, 0), b = f1(g, 1), r = [];
  if (a.f || zwei === 'immer') r.push(el('MITA_IMG_FILE', a.f), el('MITA_IMG_DATE', a.d));
  if (b.f || zwei === 'immer') r.push(el('MITA_IMG_FILE2', b.f), el('MITA_IMG_DATE2', b.d));
  return r;
};
const liste = (o, ...namen) => namen.map(n => { const [t, k] = n.split(':'); return el(t, o[k ?? t] ?? ''); });
const wmzEl = g => [...(g.typ === '200' ? [el('WMZ_HZWW', g.hzww || '0')] : []), ...(g.typ === '200' || g.typ === '210' ? [el('BAUART', g.bauart || '0')] : [])];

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
const tauscht = s => +s === 1 || +s === 3;

function bestandMeter(k, g, ne, mita) {
  const s = +g.status, ausbau = s === 1 || s === 2;
  setze(k, 'AUSBAU', ausbau ? g.ausbau : ''); setze(k, 'AUSBAU_STD', ausbau ? g.stand : ''); setze(k, 'AUSBAU_GRD', ausbau ? g.grund : '');
  if (g.raum != null) setze(k, 'RAUM', g.raum);
  setze(k, 'STATUS', String(s));
  if (s !== 3 && (g.stichWert || g.stichDatum) && !(setze(k, 'STICHTAG_VALUE', g.stichWert) && setze(k, 'STICHTAG_DATE', g.stichDatum)))
    vor(k, 'MITA_NR', liste(g, 'STICHTAG_VALUE:stichWert', 'STICHTAG_DATE:stichDatum'));
  antwort(k, g);
  setze(k, 'MITA_NR', mita); setze(k, 'MITA_DATE', g.datum); setze(k, 'MITA_CODE', g.code); setze(k, 'MITA_MEMO', mehrzeilig(g.memo));
  const o = { typ: text(k, 'TYP'), styp: text(k, 'STYP'), sortnr: text(k, 'SORTNR') };
  // Reste eines früheren Durchgangs entfernen, damit nichts doppelt in der Datei steht
  k.c = k.c.filter(x => !['AA_ZT_METER', 'MITA_IMG_FILE', 'MITA_IMG_DATE', 'MITA_IMG_FILE2', 'MITA_IMG_DATE2'].includes(x.t) && !(g.hk && x.t === 'AA_HKM'));
  k.c.push(...fotoEl(g));
  if (tauscht(s) && g.zt) k.c.push(ztMeter(o, g.zt, ne, mita));
  if (g.hk) k.c.push(hkmEl(g.hk, k.a.ID));
}

const RWM_FELDER = ['NR:nr', 'NE:ne', 'TYP:typ', 'SORTNR:sortnr', 'RAUM:raum', 'ZI:zi', 'EINBAU:einbau', 'ART_NR:artNr', 'PRF1:prf', 'PRF2:prf', 'DESC:name', 'MITA_NR:mita', 'MITA_DATE:datum', 'MITA_MEMO:memo', 'MITA_CODE:code', 'LZ:lz', 'ATYEAR:bis', 'RWM_IMG_FILE1:i1', 'RWM_IMG_DATE1:d1', 'RWM_IMG_FILE2:i2', 'RWM_IMG_DATE2:d2', 'MODULNR:modul', 'MEMO:memo2', 'RECIDZ:key', 'STATUS:st'];
const rwmEl = (tag, g, ne, mita, st) => ({ t: tag, a: { ID: [ne, '1500', g.nr].join('-') }, c: [...liste({ prf: '0', ...g, ne, mita, typ: '1500', sortnr: g.sortnr ?? '1', memo: mehrzeilig(g.memo), memo2: mehrzeilig(g.memo2), i1: f1(g, 0).f, d1: f1(g, 0).d, i2: f1(g, 1).f, d2: f1(g, 1).d, st: g.st ?? st }, ...RWM_FELDER), ...barcodeEl(g.barcode, true)] });

function bestandRwm(k, g, ne, mita) {
  const s = +g.status, ausbau = s === 1 || s === 2;
  setze(k, 'AUSBAU', ausbau ? g.ausbau : ''); setze(k, 'STATUS', String(s)); setze(k, 'MITA_CODE', g.code); setze(k, 'MITA_MEMO', mehrzeilig(g.memo));
  if (!setze(k, 'AUSBAU_GRD', ausbau ? g.grund : '') && ausbau) vor(k, 'MITA_NR', [el('AUSBAU_GRD', g.grund)]);
  antwort(k, g);
  setze(k, 'MITA_NR', mita); setze(k, 'MITA_DATE', g.datum);
  k.c = k.c.filter(x => x.t !== 'AA_RWM_RTA' && !/^RWM_IMG_/.test(x.t || ''));
  if (f1(g, 0).f || f1(g, 1).f) vor(k, 'MITA_NR', liste({ a: f1(g, 0).f, b: f1(g, 0).d, c: f1(g, 1).f, d: f1(g, 1).d }, 'RWM_IMG_FILE1:a', 'RWM_IMG_DATE1:b', 'RWM_IMG_FILE2:c', 'RWM_IMG_DATE2:d'));
  if (tauscht(s) && g.zt) k.c.push(rwmEl('AA_RWM_RTA', { ...g.zt, sortnr: text(k, 'SORTNR'), datum: g.datum }, ne, mita, '1'));
}

function neuesGeraet(g, ne, mita, rwmAlsMeter) {
  const id = [ne, g.typ, g.nr].join('-');
  if (g.art === 'rwm') return rwmEl(rwmAlsMeter ? 'AA_METER' : 'AA_RWM_NEW', g, ne, mita, '0');
  const o = { ...g, ne, mita, memo: mehrzeilig(g.memo), status: String(g.status ?? 1), hz: g.herstLeer ? '' : g.name, hh: g.herstLeer ? '' : g.herst };
  if (g.art === 'neu') return { t: 'AA_NEW_METER', a: { ID: id }, c: [...liste({ ...o, stand: g.stand || '0.000' }, 'NR:nr', 'NE:ne', 'TYP:typ', 'STYP:styp', 'SORTNR:sortnr', 'RAUM:raum', 'ZI:zi', 'EINBAU:einbau', 'FAKTOR:_', 'EINBAU_STD:stand', 'DESCM:name', 'HNAME:herst', 'EJAHR:ejahr', 'HINW:hinw', 'HERSTH:hh', 'HERSTZ:hz', 'MITA_NR:mita', 'MITA_DATE:datum', 'MITA_CODE:code', 'MITA_MEMO:memo', 'STATUS:status', 'RECIDZ:key', 'MODUL_NR:modul'), ...fotoEl(g), ...barcodeEl(g.barcode), ...wmzEl(g), ...(g.hk ? [hkmEl(g.hk, id)] : [])] };
  const s = +o.status;
  if (s > 2) Object.assign(o, { ausbau: '', stand: '', grund: '' });
  const b = f1(g, 1);
  return { t: 'AA_METER', a: { ID: id }, c: [...liste(o, 'NR:nr', 'NE:ne', 'TYP:typ', 'STYP:styp', 'SORTNR:sortnr', 'RAUM:raum', 'ZI:zi', 'AUSBAU:ausbau', 'FAKTOR:_', 'AUSBAU_STD:stand', 'AUSBAU_GRD:grund', 'DESCM:name', 'HNAME:herst', 'EJAHR:ejahr', 'HINW:hinw', 'HERSTH:hh', 'HERSTZ:hz', 'MITA_NR:mita', 'MITA_DATE:datum', 'MITA_CODE:code', 'MITA_MEMO:memo', 'STATUS:status', 'RECIDZ:key', 'MODUL_NR:modul'), ...fotoEl({ fotos: [f1(g, 0)] }), ...liste(o, 'STICHTAG_VALUE:stichWert', 'STICHTAG_DATE:stichDatum'), ...(b.f ? [el('MITA_IMG_FILE2', b.f), el('MITA_IMG_DATE2', b.d)] : []), ...barcodeEl(g.barcode), ...wmzEl(g), ...(g.hk ? [hkmEl(g.hk, id)] : []), ...(tauscht(s) && g.zt ? [ztMeter(g, g.zt, ne, mita)] : [])] };
}

const NE_NEU = ['NE_NE', 'STREET', 'LAGE', 'NE_EXT', 'NU_NR', 'NU_NAME', 'NU_TELE', 'EMADRS', 'MITA_NR', 'MITA_DATE', 'MITA_CODE', 'MITA_MEMO', 'MITA_STAT', 'SIG_DATA', 'SIG_DATE', 'SIG_NAME', 'SIG_OPT', 'APPDATA', 'FLAG1', 'FLAG2', 'SIG_DATA_MITA', 'APP_DATA_MITA', 'SIG_DATE_MITA'];

export function erzeugeRuecklauf(exportXml, erf, { mitaNr, jetzt = new Date(), datei, teil = false, kennung = KENNUNG }) {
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
    // Erfolglose Besuche: TM1–TM5 werden komplett neu ans Ende der Nutzeinheit geschrieben
    if ((n.tm || []).some(t => t && t.date)) {
      k.c = k.c.filter(x => typeof x !== 'object' || !/^TM[1-5]$/.test(x.t));
      for (let i = 0; i < 5; i++) { const t = n.tm[i] || {}, p = 'TM' + (i + 1); k.c.push({ t: p, a: {}, c: [el(p + '_DATE', t.date), el(p + '_CODE', t.code), el(p + '_MEMO', mehrzeilig(t.memo))] }); }
    }
  }
  if (teil) {
    const fertig = x => +(erf.ne?.[x.a.ID]?.stat || 0) > 0;
    w.c = w.c.filter(x => typeof x !== 'object' || !(x.t === 'HZT_KEY' || x.t === 'AA_GTW_LIST' || (x.t === 'AA_NE' && !fertig(x))));
    if (!kinder(w, 'AA_NE').length) throw new Error('Für einen Teilabschluss muss mindestens eine Nutzeinheit abgeschlossen sein.');
  }
  return { datei: (datei ? basisName(datei) : (TYPEN[typ].kurz + '-' + text(a, 'NR'))) + '_' + dateistempel(jetzt) + '.XML', xml: xmlSchreiben(w) };
}

// Nach einem Teilabschluss: Auftrag nur noch mit den offenen Nutzeinheiten
export function restAuftrag(exportXml, erf) {
  const w = xmlLesen(exportXml);
  w.c = w.c.filter(x => typeof x !== 'object' || x.t !== 'AA_NE' || !(+(erf.ne?.[x.a.ID]?.stat || 0) > 0));
  setze(kind(w, 'AA_AUFTRAG'), 'MITA_STATUS', '1');
  return { xml: xmlSchreiben(w), offen: kinder(w, 'AA_NE').length };
}

// Alle Fotos, die im Rücklauf stehen (nur diese werden übertragen)
export function fotosImXml(xml) {
  const r = new Set();
  const lauf = k => { for (const x of kinder(k)) { if (/IMG|IMAGE/.test(x.t) && !/DATE/.test(x.t)) { const t = text(x); if (/\.jpg$/i.test(t)) r.add(t); } lauf(x); } };
  lauf(xmlLesen(xml));
  return [...r];
}

// ───────────────────────── Prüfung ─────────────────────────
// Fehler verhindern das Speichern als „fertig“, Hinweise werden nur angezeigt.
export function pruefeGeraet(auftrag, erf, nr, g) {
  const f = [], h = [], s = +g.status, rwm = g.typ === '1500' || g.art === 'rwm';
  const original = g.art === 'bestand' ? auftrag.ne.find(n => n.id === nr)?.geraete.find(x => x.id === g.id) : null;
  const std = (x, name) => { if (x && stand(x) === null) f.push(name + ' ist keine gültige Zahl.'); };
  const dat = (x, name) => { if (x && !istDatum(x)) f.push(name + ' ist kein gültiges Datum.'); };
  const begruendet = !!(g.code || (g.memo || '').trim() || (g.antwort || '').trim());
  dat(g.ausbau, 'Ausbaudatum'); dat(g.stichDatum, 'Stichtag'); std(g.stichWert, 'Stichtagswert');
  if (g.art === 'neu' || g.art === 'rwm') {
    if (!g.nr || !kurzNr(g.nr).trim() || /^0+$/.test(g.nr)) f.push('Gerätenummer fehlt.');
    if (!istDatum(g.einbau)) f.push('Einbaudatum fehlt.');
    if (g.art === 'neu') std(g.stand, 'Einbaustand');
    if (!g.name && !g.artNr) f.push('Gerätetyp fehlt.');
  } else {
    if (!(s >= 1 && s <= 5)) f.push('Bitte wählen, was mit dem Gerät gemacht wurde.');
    if (g.art === 'alt' && (!g.nr || /^0+$/.test(g.nr))) f.push('Gerätenummer des alten Geräts fehlt.');
    if (s === 1 || s === 2) {
      if (!g.ausbau) f.push('Ausbaudatum fehlt.');
      if (!g.grund) f.push('Ausbaugrund fehlt.');
      if (!rwm) { if (!g.stand) { if (!begruendet) f.push('Ausbaustand fehlt (oder Code bzw. Bemerkung angeben).'); } else std(g.stand, 'Ausbaustand'); }
      if (!rwm && original && original.FLD === '1' && original.ABL_STD && stand(g.stand) && +stand(g.stand) < +original.ABL_STD) h.push('Ausbaustand ' + g.stand + ' ist kleiner als die letzte Ablesung (' + original.ABL_STD + ').');
    }
    if (s === 5 && !begruendet) f.push('Warum war kein Tausch möglich? Code oder Bemerkung angeben.');
    if (tauscht(s)) {
      const z = g.zt || {};
      if (!z.nr || /^0+$/.test(z.nr)) f.push('Gerätenummer des neuen Geräts fehlt.');
      if (!istDatum(z.einbau)) f.push('Einbaudatum fehlt.');
      if (!z.name && !z.artNr) f.push('Gerätetyp des neuen Geräts fehlt.');
      if (!rwm) std(z.stand, 'Einbaustand');
      if (!rwm && !z.ejahr) h.push('Eichjahr des neuen Geräts fehlt.');
      if (z.nr && original && z.nr === original.NR) f.push('Neues und altes Gerät haben dieselbe Nummer.');
      if (!(z.fotos || []).some(x => x?.f)) h.push('Kein Foto vom neuen Gerät.');
    }
  }
  const neu = g.art === 'neu' || g.art === 'rwm' ? g : tauscht(s) ? g.zt : null;
  const laenge = rwm ? 12 : 9;
  for (const x of [g.art === 'bestand' ? null : g.nr, neu?.nr]) if (x && x.length > laenge) { f.push('Gerätenummer darf höchstens ' + laenge + ' Stellen haben.'); break; }
  const typ = g.typ || original?.TYP;
  if (neu && typ === '200') { if (!+(neu.hzww || 0)) f.push('Wärmezähler: Heizung oder Warmwasser angeben.'); if (!+(neu.bauart || 0)) f.push('Wärmezähler: Kompakt oder Split angeben.'); }
  if (neu?.nr) for (const [ort, v] of vergeben(auftrag, erf, g)) if (v === typ + '-' + neu.nr) { (ort === nr ? f : h).push('Gerät ' + kurzNr(neu.nr) + ' ist ' + (ort === nr ? 'in dieser Nutzeinheit' : 'in NE ' + ort) + ' schon vorhanden.'); break; }
  if ((s === 1 || s === 2) && g.art !== 'neu' && g.art !== 'rwm' && !(g.fotos || []).some(x => x?.f)) h.push('Kein Foto vom ausgebauten Gerät.');
  return { fehler: f, hinweise: h };
}
function vergeben(auftrag, erf, ausser) {
  const r = [];
  for (const n of auftrag.ne) for (const x of n.geraete) if (x.id !== ausser.id) r.push([n.id, x.TYP + '-' + x.NR]);
  for (const [nr, n] of Object.entries(erf.ne || {})) for (const x of n.geraete || []) {
    if (x === ausser || (x.uid && x.uid === ausser.uid)) continue;
    const t = x.typ || auftrag.ne.find(q => q.id === nr)?.geraete.find(q => q.id === x.id)?.TYP;
    if (x.art !== 'bestand') r.push([nr, t + '-' + x.nr]);
    if (tauscht(x.status) && x.zt) r.push([nr, t + '-' + x.zt.nr]);
  }
  return r;
}

export const leer = () => ({ memo: '', ne: {} });
export const stypVon = typ => STYP_ZU_TYP[String(typ)] || '';
