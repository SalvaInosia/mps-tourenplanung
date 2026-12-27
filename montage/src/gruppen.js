// Heizraum und Nutzergruppen: Welcher Zähler misst was? Farben der Allgemeineinheit und Meldungen an das Büro.
// Reine Rechenregeln ohne Bildschirm. Monteur-App und Büro benutzen dieselben.
import * as K from './kern.js';

export const ARTEN = { ww: 'Warmwasser', hk: 'Heizkörper', fbh: 'Fußbodenheizung', ges: 'Heizung gesamt', son: 'Anderes' };
const BOILER = { boi: 'Zulauf Warmwasserbereiter', son: 'Anderes' };
export const artenFuer = typ => typ === '400' ? BOILER : ARTEN;
export const artName = art => ({ ...ARTEN, ...BOILER })[art] || '';
// einzel und son: ältere Antworten, werden nicht mehr angeboten
export const TRENNUNG = { fehlt: 'Kein Wärmezähler für Warmwasser vorhanden', heiz: 'Nur Heizung, kein zentrales Warmwasser', einzel: 'Summe der Warmwasserzähler in den Wohnungen', son: 'Anders' };
// Energieträger, mehrere je Haus möglich. e = Einheiten (erste ist Vorauswahl), lager = Füllmenge statt Zählerstand, strom = braucht einen eigenen Stromzähler
export const ENERGIE = {
  gas: { t: 'Erdgas', abs: 'Gas', e: ['kWh', 'm³'] }, fern: { t: 'Fern- oder Nahwärme', abs: 'Fernwärme', e: ['kWh', 'MWh'] }, oel: { t: 'Heizöl', abs: 'Öl', e: ['Liter'], lager: true }, fgas: { t: 'Flüssiggas', e: ['Liter', 'kg', 'm³'], lager: true },
  pellet: { t: 'Pellets', e: ['kg', 't'], lager: true }, hack: { t: 'Hackschnitzel', e: ['Schüttraummeter', 't', 'kg'], lager: true }, holz: { t: 'Scheitholz', e: ['Raummeter', 'kg'], lager: true },
  wp: { t: 'Wärmepumpe (Strom)', e: ['kWh'], strom: true }, strom: { t: 'Strom direkt', e: ['kWh'], strom: true }, son: { t: 'Andere Energie', e: ['kWh', 'MWh', 'm³', 'Liter', 'kg', 't'] },
};
// Anlagen, die Energie liefern oder Strom erzeugen, aber kein Brennstoff sind
export const ZUSATZ = { pv: 'Photovoltaik', solar: 'Solarthermie', bhkw: 'Blockheizkraftwerk' };
export const VERSORGT = { hw: 'Heizung und Warmwasser', h: 'Nur Heizung', w: 'Nur Warmwasser' };
export const PV_HEIZT = { ja: 'Ja', nein: 'Nein', unklar: 'Nicht klar' };
const enName = x => x.art === 'son' && x.text?.trim() || ENERGIE[x.art]?.t || '';
export const energieText = x => [enName(x) + (x.stand ? ' ' + x.stand + ' ' + x.einheit : ' (' + x.einheit + ')'), x.nr && 'Zähler ' + x.nr, VERSORGT[x.fuer], x.eigen === 'nein' && 'kein eigener Stromzähler'].filter(Boolean).join(', ');
export const zusatzText = h => Object.keys(ZUSATZ).filter(k => h.zusatz?.[k]).map(k => k === 'pv' ? ['Photovoltaik', h.pvHeizt && 'Strom zum Heizen genutzt: ' + PV_HEIZT[h.pvHeizt], h.pvHeizt === 'ja' && (h.pvStand ? 'eigener Zähler ' + h.pvStand + ' kWh' : h.pvEigen === 'nein' && 'ohne eigenen Zähler')].filter(Boolean).join(', ') : ZUSATZ[k]);
// Was zur Energie fehlt (rot, nur bei der Neuaufnahme) und was das Büro wissen muss (gelb)
function energiePruefen(h, neuauf) {
  const rot = [], gelb = [], l = h.en || [], heiztMitStrom = l.some(x => ENERGIE[x.art]?.strom);
  if (neuauf && !l.length) rot.push('Energieträger fehlt');
  for (const x of l) { if (x.art === 'son' && !x.text?.trim()) gelb.push('Andere Energie ohne Bezeichnung'); if (ENERGIE[x.art]?.strom) { if (x.eigen === 'nein') gelb.push(enName(x) + ' ohne eigenen Stromzähler, Verbrauch für die Abrechnung nicht messbar'); else if (!x.eigen && neuauf) rot.push(enName(x) + ': eigener Stromzähler ja oder nein?'); } }
  if (h.zusatz?.pv && heiztMitStrom) { if (!h.pvHeizt) { if (neuauf) rot.push('Photovoltaik: Wird der Strom zum Heizen genutzt?'); } else if (h.pvHeizt === 'unklar') gelb.push('Photovoltaik: Nutzung zum Heizen nicht klar'); else if (h.pvHeizt === 'ja') { if (h.pvEigen === 'nein') gelb.push('Photovoltaik-Strom zum Heizen ohne eigenen Zähler, Anteil nicht messbar'); else if (!h.pvEigen && neuauf) rot.push('Photovoltaik: eigener Zähler ja oder nein?'); } }
  if (h.zusatz?.bhkw) gelb.push('Blockheizkraftwerk vorhanden, Stromerzeugung bei der Abrechnung beachten');
  return { rot, gelb };
}
export const gruppenName = x => [artName(x.art), x.bez].filter(Boolean).join(' ');
export const istAllgemein = n => /^2\d{3}$/.test(n.id) || /\ballgemein(einheit|bereich|strom|zähler)?\b/i.test((n.LAGE || '') + ' ' + (n.NU_NAME || ''));
export const istNeuaufnahme = d => d.kopf.TYP === '9';
export const istSplit = name => /split/i.test(name || '');
const kurz = nr => K.kurzNr(String(nr || '').trim().replace(/^A(?=\d)/i, '')), gleich = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();
const fotoDa = l => (l || []).some(x => x?.f);

// Nutzeinheiten des Auftrags samt der vor Ort angelegten
export const einheiten = (d, erf) => [...d.ne, ...Object.entries(erf.ne || {}).filter(([, n]) => n.neu).map(([id, n]) => ({ id, LAGE: n.lage, NU_NAME: n.name, geraete: [] }))].filter(istAllgemein);

// Wärmezähler der Allgemeineinheit, dazu Kaltwasserzähler, die im Heizraum sitzen. Ausgebaute zählen nicht mit.
export function zaehler(d, erf) {
  const l = [], dazu = (ne, typ, raum, x) => { if (typ === '200' || typ === '400' && /^H[RZ]$/.test(raum || '')) l.push({ ne, typ, raum, ...x }); };
  for (const n of einheiten(d, erf)) {
    const e = erf.ne?.[n.id]?.geraete || [];
    for (const g of n.geraete) {
      const x = e.find(y => y.art === 'bestand' && y.id === g.id), s = +(x?.status || 0); if (s === 2 || !x && +g.STATUS === 2) continue;
      const neu = x?.zt?.nr && (s === 1 || s === 3) ? x.zt : null, da = neu ? null : g.ersetzt && +g.STATUS === 1 ? g.ersetzt : null;
      dazu(n.id, String(g.TYP), neu?.raum || x?.raum || g.RAUM, { key: g.id, nr: kurz(neu?.nr || da || x?.nrIst || g.NR), alt: neu || da ? kurz(x?.nrIst || g.NR) : '', name: neu?.name || g.DESCM || g.HERSTZ || '', hzww: neu?.hzww || g.WMZ_HZWW || '', offen: !(+g.STATUS > 0) && !x?.ok, id: g.id, fotos: neu?.fotos || x?.fotos || [] });
    }
    for (const g of e) if (g.art === 'neu' || g.art === 'alt' && +g.status !== 2) {
      const neu = g.art === 'alt' && g.zt?.nr && (+g.status === 1 || +g.status === 3) ? g.zt : null;
      dazu(n.id, String(g.typ), neu?.raum || g.raum, { key: g.uid, nr: kurz(neu?.nr || g.nr), alt: neu ? kurz(g.nr) : '', name: (neu || g).name || '', hzww: (neu || g).hzww || '', offen: !g.ok, uid: g.uid, fotos: (neu || g).fotos || [] });
    }
  }
  return l;
}

// Vorschlag, den der Monteur nur noch bestätigt: gespeicherte Zuordnung (auch die des alten Zählers), sonst die Angabe am Zähler
function vorschlag(z, gruppen, alle) {
  const g = gruppen.find(x => x.nr && [z.nr, z.alt].includes(kurz(x.nr))); if (g) return { g: g.id, art: g.art, bez: g.bez || '', erbe: true };
  if (z.typ !== '200') return null;
  if (!gruppen.length) return +z.hzww === 2 ? { art: 'ww', bez: '' } : null;
  const frei = gruppen.filter(x => x.art !== 'boi' && !x.nr), wmz = alle.filter(x => x.typ === '200' && !gruppen.some(y => y.nr && [x.nr, x.alt].includes(kurz(y.nr))));
  return frei.length === 1 && wmz.length === 1 ? { g: frei[0].id, art: frei[0].art, bez: frei[0].bez || '' } : null;
}

// Stand des Heizraums. vor = { gruppen: [{ id, art, bez, nr }] } aus dem Büro.
export function heizraum(d, erf, vor) {
  const h = erf.hzr || {}, gruppen = vor?.gruppen || [], neuauf = istNeuaufnahme(d), ne = einheiten(d, erf), zl = zaehler(d, erf);
  const liste = zl.map(z => { const w = h.zu?.[z.key] || null; return { ...z, zu: w, vor: w ? null : vorschlag(z, gruppen, zl) }; });
  const wmz = liste.filter(z => z.typ === '200'), rot = [], gelb = [], b = (text, z) => gelb.push({ art: 'heizraum', nr: z?.nr || '', text });
  const offen = ne.flatMap(n => [...n.geraete.filter(g => !(+g.STATUS > 0) && !erf.ne?.[n.id]?.geraete.find(x => x.art === 'bestand' && x.id === g.id)?.ok), ...(erf.ne?.[n.id]?.geraete || []).filter(g => g.art !== 'bestand' && !g.ok)]).length;
  const noetig = !d.typ.rwm && !h.weg && (neuauf || wmz.length > 0);
  if (h.kein) { if (fotoDa(h.tuer)) b('Kein Zugang zum Heizraum'); else rot.push('Foto der verschlossenen Tür fehlt'); }
  else if (h.ohne) b('Vor Ort kein Heizraum vorhanden');
  else {
    if (offen) rot.push(offen === 1 ? '1 Gerät noch offen' : offen + ' Geräte noch offen');
    if (!d.typ.rwm && !h.weg) { const x = energiePruefen(h, neuauf); rot.push(...x.rot); x.gelb.forEach(t => b(t)); }
    if (neuauf && !d.typ.rwm && !h.weg) { if (!fotoDa(h.fotos)) rot.push('Foto vom Heizraum fehlt'); if (!wmz.length && !h.leer) rot.push('Wärmezähler aufnehmen oder „keine Wärmezähler“ ankreuzen'); }
    for (const z of wmz) {
      const name = 'Wärmezähler ' + (z.nr || 'ohne Nummer'), w = z.zu; if (z.offen && !w) continue;
      if (!w) { rot.push(name + ': Zuordnung wählen'); continue; }
      if (w.art === '?') { b(name + ': Zuordnung vor Ort nicht klar', z); continue; }
      if (w.art === 'son' && !w.bez) b(name + ': „Anderes“ ohne Bezeichnung', z);
      const doppelt = wmz.filter(x => x !== z && x.zu && (w.g ? x.zu.g === w.g : x.zu.art === w.art && gleich(x.zu.bez, w.bez)));
      if (doppelt.length) b(name + ': ' + gruppenName(w) + ' gibt es mehrfach, Bezeichnung fehlt', z);
      if (gruppen.length && !(w.g && gruppen.some(g => g.id === w.g))) b(name + ': ' + (gruppenName(w) || 'Zähler') + ' ist in den Nutzergruppen nicht vorgesehen', z);
      if (+z.hzww === 2 && w.art !== 'ww' && w.art !== 'son' || +z.hzww === 1 && w.art === 'ww') b(name + ': Zugeordnet zu ' + gruppenName(w) + ', am Gerät steht „' + (+z.hzww === 2 ? 'Warmwasser' : 'Heizung') + '“', z);
    }
    // Eine Gruppe ohne Zähler fällt nur auf, wenn ihr Zähler nicht einfach außerhalb dieses Auftrags liegt
    if (wmz.length || neuauf) for (const g of gruppen) if (g.art !== 'boi' && !liste.some(z => (z.zu || z.vor)?.g === g.id) && (neuauf || !g.nr) && !h.weg) b('Für die Nutzergruppe ' + gruppenName(g) + ' wurde kein Zähler erfasst');
    if (neuauf && !d.typ.rwm && !h.weg && wwFrage(d, liste)) { if (h.trenn === 'fehlt') { if (!h.wwNach) rot.push('Wärmezähler für Warmwasser: nachrüsten möglich?'); b('Wärmezähler für Warmwasser fehlt' + (h.wwNach ? ', nachrüsten möglich: ' + { ja: 'ja', nein: 'nein', unklar: 'nicht klar' }[h.wwNach] : '')); } else if ((wmz.length || h.leer) && !trennung(d, liste, h).klar) rot.push('Gibt es einen Wärmezähler für Warmwasser?'); }
    if (neuauf && !rot.length && !h.weg && !trennung(d, liste, h).klar) b('Trennung von Heizung und Warmwasser nicht klar');
  }
  // Farbe: rot = noch zu tun, gelb = fertig, aber das Büro muss schauen, grün = eindeutig
  return { noetig, neuauf, ne, liste, offen, rot, gelb, farbe: rot.length ? 'rot' : gelb.length ? 'gelb' : 'gruen', erbe: liste.filter(z => z.vor?.erbe && !z.offen) };
}

// Trennung Heizung und Warmwasser. mode wie HZT_HZWW_MODE in AbSys; klar = ergibt sich ohne Nachfrage.
export function trennung(d, liste, h) {
  const l = liste.filter(z => z.zu && z.zu.art !== '?'), ww = l.filter(z => z.zu.art === 'ww'), heiz = l.filter(z => ['hk', 'fbh', 'ges'].includes(z.zu.art)), boi = l.filter(z => z.zu.art === 'boi');
  if (ww.length === 1 && heiz.length === 1) return { mode: 3, text: 'Je ein Wärmezähler für Heizung und Warmwasser', klar: true, me: [heiz[0], ww[0]] };
  if (ww.length === 1 && !heiz.length) return { mode: 2, text: 'Wärmezähler für Warmwasser', klar: true, me: [ww[0]] };
  if (ww.length) return { mode: 5, text: 'Mehrere Wärmezähler nach Nutzergruppen', klar: true, me: [], sonst: 'Nutzergruppen, siehe Bemerkung' };
  if (boi.length === 1) return { mode: 0, text: 'Kaltwasserzähler vor dem Warmwasserbereiter', klar: true, me: [boi[0]] };
  if (h.trenn === 'heiz') return { mode: 4, text: TRENNUNG.heiz, klar: true, me: [] };
  if (h.trenn === 'fehlt') return { mode: 1, text: TRENNUNG.fehlt, klar: true, me: [] };
  if (h.trenn === 'einzel') return { mode: 1, text: TRENNUNG.einzel, klar: true, me: [] };
  if (h.trenn === 'son') return { mode: 5, text: h.trennText || '', klar: !!(h.trennText || '').trim(), me: [], sonst: h.trennText || '' };
  return { mode: '', text: '', klar: false, me: [] };
}

// Frage nach dem Wärmezähler für Warmwasser: nur solange die Zähler sie nicht schon beantworten
export const wwFrage = (d, liste) => !liste.some(z => z.typ === '200' && (!z.zu || z.zu.art === '?')) && !trennung(d, liste, {}).klar;

// Geht der Heizraum mit diesem Rücklauf mit? Beim Teilabschluss nur zusammen mit der Allgemeineinheit, sonst mit dem Rest.
export const dabei = (d, erf, ids, teil) => !teil || einheiten(d, erf).some(n => ids.includes(n.id));

// Was vor dem Abschluss fehlt. Wurde die Allgemeineinheit am Zählertausch nicht bearbeitet, hält das niemanden auf, das Büro erfährt es.
export function abschluss(d, erf, vor) {
  const r = heizraum(d, erf, vor); if (!r.noetig && !erf.hzr?.kein) return { fehler: [], buero: r.farbe === 'gelb' ? r.gelb : [] };
  const h = erf.hzr || {}, zu = r.ne.every(n => +(erf.ne?.[n.id]?.stat ?? 0) !== 1 && +(erf.ne?.[n.id]?.stat ?? 0) !== 3);
  if (r.rot.length && !r.neuauf && !h.kein && zu) return { fehler: [], buero: [...r.gelb, { art: 'heizraum', nr: '', text: 'Allgemeineinheit nicht vollständig bearbeitet: ' + r.rot.join(', ') }] };
  return { fehler: r.rot.filter(t => !/noch offen$/.test(t) || r.neuauf).map(t => 'Heizraum: ' + t + '.'), buero: r.gelb };
}

// Fester Stand für den Rücklauf: daraus übernimmt die Datenbank nach der Freigabe die Zählernummern der Gruppen
export function fest(d, erf, vor) {
  const r = heizraum(d, erf, vor), a = d.anlage;
  return { ...(erf.hzr || {}), anlage: a.AL_ANLAGE_NR || d.kopf.ANLAGE_NR || '', adr: [a.AL_STREET, a.AL_ORT].filter(Boolean).join(', '), liste: r.liste.filter(z => z.zu).map(z => ({ key: z.key, nr: z.nr, alt: z.alt, art: z.zu.art, bez: (z.zu.bez || '').trim(), wohn: z.zu.wohn || '', g: z.zu.g || null })) };
}

// Block HZT_KEY für AbSys. Erst nach dem Testimport freigegeben, siehe README. In AbSys gibt es kein Feld für Nutzergruppen, sie stehen lesbar in der Bemerkung.
const FELDER = ['HZWW_MODE', 'HZWW_TXT', 'ME1', 'ME2', 'NE1', 'NE2', 'TYPE', 'BRST_TXT', 'BRST_STD', 'PRZ_HZ', 'PRZ_WW', 'TEMP_KW', 'TEMP_WW', 'ABR_DATE', 'MEMO', 'IMAGE1', 'IMAGE2', 'IMAGE3', 'IMAGE4', 'IMG_DATE'];
// Mehrere Energieträger: AbSys hat nur ein Textfeld und einen Stand. Der Text nennt alle, die Stände stehen in der Bemerkung.
export function hztFelder(d, erf, vor) {
  const h = erf.hzr || {}, en = h.en || [], r = heizraum(d, erf, vor), t = trennung(d, r.liste, h), f = (h.fotos || []).filter(x => x?.f).slice(0, 4), me = i => t.me[i], prz = x => x == null || x === '' ? '' : (+x).toFixed(2), temp = x => x ? (+String(x).replace(',', '.')).toFixed(1) : '';
  const gr = r.liste.filter(z => z.zu).map(z => (z.zu.art === '?' ? 'Zuordnung offen' : gruppenName(z.zu)) + ': ' + z.nr + (z.zu.wohn ? ' (NE ' + z.zu.wohn + ')' : ''));
  return { HZWW_MODE: t.mode, HZWW_TXT: t.mode === 5 ? t.sonst : '', ...Object.fromEntries([0, 1].flatMap(i => [['ME' + (i + 1), me(i) ? me(i).nr.padStart(9, '0') : ''], ['NE' + (i + 1), me(i)?.ne || '']])), TYPE: t.mode === 0 ? '400' : t.mode === 2 || t.mode === 3 ? '200' : '',
    BRST_TXT: en.map(x => (ENERGIE[x.art]?.abs || enName(x)) + ' (' + x.einheit + ')').join(' + '), BRST_STD: en.length === 1 ? en[0].stand || '' : '', PRZ_HZ: prz(vor?.gk_hz), PRZ_WW: prz(vor?.gk_ww), TEMP_KW: h.tempWW ? '10.0' : '', TEMP_WW: temp(h.tempWW), ABR_DATE: vor?.beginn ? K.isoDatum(vor.beginn) : '',
    MEMO: [h.kein && 'Kein Zugang zum Heizraum', h.ohne && 'Kein Heizraum vorhanden', gr.join('; '), en.length > 1 || en.some(x => x.nr || x.eigen) ? en.map(energieText).join('; ') : '', zusatzText(h).join('; '), (h.memo || '').trim()].filter(Boolean).join(' | '), ...Object.fromEntries([0, 1, 2, 3].map(i => ['IMAGE' + (i + 1), f[i]?.f || ''])), IMG_DATE: f[0]?.d || '' };
}
export function setzeHzt(xml, felder) {
  const w = K.xmlLesen(xml), neu = { t: 'HZT_KEY', a: {}, c: FELDER.map(k => ({ t: 'HZT_' + k, a: {}, c: felder[k] === '' || felder[k] == null ? [] : [String(felder[k])] })) }, i = w.c.findIndex(x => x.t === 'HZT_KEY'), n = w.c.findIndex(x => x.t === 'AA_NE');
  if (i >= 0) w.c[i] = neu; else w.c.splice(n < 0 ? w.c.length : n, 0, neu); return K.xmlSchreiben(w);
}
// Freigabe: „ja“ für alle, sonst nur die aufgezählten Liegenschaften (Testimport)
export const hztFrei = (wert, anlage) => wert === 'ja' || !!anlage && String(wert || '').split(/[\s,;]+/).includes(anlage);
