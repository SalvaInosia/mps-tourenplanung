// Liest aus einem echten Paar (Export + Rücklauf) die Eingaben des Monteurs zurück.
// Nur für Tests: Eingaben → erzeugeRuecklauf() muss wieder genau den Original-Rücklauf ergeben.
import { xmlLesen, HKM_FELDER } from '../src/kern.js';
const kinder = (k, t) => k.c.filter(x => typeof x === 'object' && (!t || x.t === t));
const kind = (k, t) => kinder(k, t)[0];
const t = (k, n) => { const x = k && kind(k, n); return x ? x.c.filter(y => typeof y === 'string').join('') : ''; };
const fotos = (k, m) => [{ f: t(k, 'MITA_IMG_FILE'), d: t(k, 'MITA_IMG_DATE') }, { f: t(k, 'MITA_IMG_FILE2'), d: t(k, 'MITA_IMG_DATE2') }];
const basis = k => ({ nr: t(k, 'NR'), typ: t(k, 'TYP'), styp: t(k, 'STYP'), sortnr: t(k, 'SORTNR'), raum: t(k, 'RAUM'), zi: t(k, 'ZI'), einbau: t(k, 'EINBAU'), ausbau: t(k, 'AUSBAU'), grund: t(k, 'AUSBAU_GRD'), name: t(k, 'DESCM'), herst: t(k, 'HNAME'), herstLeer: !t(k, 'HERSTH'), ejahr: t(k, 'EJAHR'), hinw: t(k, 'HINW'), datum: t(k, 'MITA_DATE'), code: t(k, 'MITA_CODE'), memo: t(k, 'MITA_MEMO'), status: t(k, 'STATUS'), key: t(k, 'RECIDZ'), modul: t(k, 'MODUL_NR'), stichWert: t(k, 'STICHTAG_VALUE'), stichDatum: t(k, 'STICHTAG_DATE'), barcode: t(k, 'BARCODE'), hzww: t(k, 'WMZ_HZWW'), bauart: t(k, 'BAUART'), antwort: t(k, 'ANTWORTM'), fotos: fotos(k), ...hk(k), ...zt(k) });
const hk = k => { const h = kind(k, 'AA_HKM'); return h ? { hk: Object.fromEntries(HKM_FELDER.map(([a, b]) => [b, t(h, a)])) } : {}; };
const zt = k => { const z = kind(k, 'AA_ZT_METER'); return z ? { zt: { ...basis(z), stand: t(z, 'EINBAU_STD') } } : {}; };
const rwm = k => ({ art: 'rwm', nr: t(k, 'NR'), typ: '1500', sortnr: t(k, 'SORTNR'), raum: t(k, 'RAUM'), zi: t(k, 'ZI'), einbau: t(k, 'EINBAU'), artNr: t(k, 'ART_NR'), name: t(k, 'DESC'), prf: t(k, 'PRF1'), datum: t(k, 'MITA_DATE'), memo: t(k, 'MITA_MEMO'), code: t(k, 'MITA_CODE'), lz: t(k, 'LZ'), bis: t(k, 'ATYEAR'), modul: t(k, 'MODULNR'), memo2: t(k, 'MEMO'), key: t(k, 'RECIDZ'), st: t(k, 'STATUS'), barcode: t(k, 'BARCODE'), fotos: [{ f: t(k, 'RWM_IMG_FILE1'), d: t(k, 'RWM_IMG_DATE1') }, { f: t(k, 'RWM_IMG_FILE2'), d: t(k, 'RWM_IMG_DATE2') }] });

export function eingabenAus(exp, imp) {
  const a = xmlLesen(exp), b = xmlLesen(imp), auf = kind(b, 'AA_AUFTRAG'), erf = { memo: t(auf, 'MEMOA'), ne: {} };
  for (const n of kinder(b, 'AA_NE')) {
    const alt = kinder(a, 'AA_NE').find(x => x.a.ID === n.a.ID), e = { geraete: [] };
    if (!alt) { e.neu = true; e.strasse = t(n, 'STREET'); }
    for (const [f, s] of [['name', 'NU_NAME'], ['tele', 'NU_TELE'], ['lage', 'LAGE']]) if (!alt || t(n, s) !== t(alt, s)) e[f] = t(n, s);
    if (t(n, 'MITA_DATE')) Object.assign(e, { datum: t(n, 'MITA_DATE'), code: t(n, 'MITA_CODE'), memo: t(n, 'MITA_MEMO'), stat: t(n, 'MITA_STAT') });
    e.tm = [1, 2, 3].map(i => { const x = kind(n, 'TM' + i); return x && { date: t(x, `TM${i}_DATE`), code: t(x, `TM${i}_CODE`), memo: t(x, `TM${i}_MEMO`) }; });
    for (const g of kinder(n)) {
      if (g.t === 'AA_RWM_NEW') { e.geraete.push(rwm(g)); continue; }
      if (g.t === 'AA_NEW_METER') { e.geraete.push({ art: 'neu', ...basis(g), stand: t(g, 'EINBAU_STD') }); continue; }
      if (g.t !== 'AA_METER' || !t(g, 'NR')) continue;
      const vorher = alt && kinder(alt, 'AA_METER').find(x => x.a.ID === g.a.ID);
      if (!vorher) { e.geraete.push(t(g, 'TYP') === '1500' ? rwm(g) : { art: 'alt', ...basis(g), stand: t(g, 'AUSBAU_STD') }); continue; }
      if (JSON.stringify(vorher) !== JSON.stringify(g)) e.geraete.push({ art: 'bestand', id: g.a.ID, ...basis(g), stand: t(g, 'AUSBAU_STD') });
    }
    erf.ne[n.a.ID] = e;
  }
  const v = t(kind(b, 'SYSTEM'), 'VER_NR');
  return { erf, opt: { mitaNr: t(auf, 'MITA_NR'), teil: t(auf, 'MITA_STATUS') === '1', kennung: { serNr: t(kind(b, 'SYSTEM'), 'SER_NR'), verNr: v, memo: () => t(auf, 'MITA_MEMO') } } };
}
export const zeitAus = datei => { const m = /_(\d{4})-(\d\d)-(\d\d)-(\d\d)-(\d\d)-(\d\d)\.XML$/i.exec(datei).slice(1).map(Number); return new Date(m[0], m[1] - 1, m[2], m[3], m[4], m[5]); };
