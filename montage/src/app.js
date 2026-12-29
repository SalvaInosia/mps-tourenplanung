import * as K from './kern.js';
import * as DB from './speicher.js';
import * as S from './server.js';
import { zip } from './zip.js';
import { scanne } from './scan.js';
import { DEMO_AUFTRAG, DEMO_HEIZRAUM, DEMO_GRUPPEN, DEMO_STAMM, DEMO_HK } from './demo.js';
import { baueFunk } from './funkseite.js';
import { funkNr } from './funk.js';
import { baueAblesung } from './ablseite.js';
import { baueHeizraum } from './heizraum.js';
import * as G from './gruppen.js';
import { baueNachtermin } from './nachtermin.js';
import { logo, zeichen, farbKnopf, starteFarbe, umschalter } from './zeichen.js';
import { baueOhne, trageEin, fehlt as ohneFehlt } from './ohne.js';
import { FORM, fmLesen, fmText, merkmale, fmName, bildchen } from './formen.js';

// ───────────────────────── Zustand ─────────────────────────
starteFarbe();
const Z = { auftraege: [], stamm: null, ich: null, einst: { monteurNr: '' }, weg: [{ s: 'liste' }], suche: '', laedt: false, zuletzt: [], produkt: {}, hkBib: null, artikel: {}, artOffen: [], geraet: '', gruppen: {} };
const $ = (q, w = document) => w.querySelector(q);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const hier = () => Z.weg[Z.weg.length - 1];
const auftrag = (id = hier().a) => Z.auftraege.find(a => a.id === id);
const gelesen = new Map();
const lese = a => { let g = gelesen.get(a.id); if (!g || g.xml !== a.xml) { g = { xml: a.xml, d: K.leseAuftrag(a.xml, a.datei) }; gelesen.set(a.id, g); } return g.d; };
const raumName = c => Z.stamm?.raum.find(r => r[0] === c)?.[1] || c || '';
const nrText = n => /^0+$/.test(n || '') ? 'ohne Nummer' : K.istPlatzhalter(n) ? 'Platzhalter ' + K.kurzNr(n).replace('#', '') : K.kurzNr(n) || '–';
let hinweisUhr;
function melde(t, art = '') { const h = $('#hinweis'); h.textContent = t; h.className = 'da ' + art; clearTimeout(hinweisUhr); hinweisUhr = setTimeout(() => { h.className = ''; }, art === 'schlecht' ? 7000 : 3000); }
const warten = {};
function merke(a, sofort) {
  a.geaendert = Date.now(); clearTimeout(warten[a.id]); planeSicherung(a, sofort ? 1500 : 12000);
  const los = () => { delete warten[a.id]; offen.delete(a.id); return DB.speichereAuftrag(a).catch(e => melde('Speichern auf dem Gerät ist fehlgeschlagen: ' + (e?.message || e), 'schlecht')); };
  if (sofort) return los();
  warten[a.id] = setTimeout(los, 250); offen.set(a.id, los);
}
const offen = new Map();
const alleSichern = () => { for (const [id, los] of offen) if (warten[id]) { clearTimeout(warten[id]); los(); } offen.clear(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) { alleSichern(); sichereAlle(); } });
addEventListener('pagehide', alleSichern);

// ───────────────────────── Laufende Sicherung ─────────────────────────
// Eingaben und Fotos gehen während der Arbeit in die Cloud. a.sich = { v: Version, am, h/x: Prüfsumme von Eingaben/Auftrag, hoch: Fotos }
const pruefsumme = t => { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return (b >>> 0).toString(36) + (a >>> 0).toString(36) + t.length.toString(36); };
const fotosIn = erf => [...new Set([...JSON.stringify(erf).matchAll(/"f":"([^"]+\.jpg)"/g)].map(m => m[1]))];
const kannSichern = a => !a.demo && !a.rueck && !a.konflikt && !!a.serverId && !!Z.ich && !!Z.einst.monteurNr && S.verbunden();
const sichSumme = a => pruefsumme(JSON.stringify(a.erf) + !!a.teilFix);
const gesichert = a => a.sich?.h === sichSumme(a) && a.sich.x === pruefsumme(a.xml);
const sichUhr = {}, speichereStill = a => Z.auftraege.includes(a) ? DB.speichereAuftrag(a).catch(() => {}) : null;
let sichKette = Promise.resolve();
function planeSicherung(a, ms) { if (!kannSichern(a)) return; clearTimeout(sichUhr[a.id]); sichUhr[a.id] = setTimeout(() => { sichKette = sichKette.then(() => sichere(a)).catch(() => {}); }, ms); }
const sichereAlle = () => { if (navigator.onLine) for (const a of Z.auftraege) if (kannSichern(a) && (a.sich || angefangen(a)) && !gesichert(a)) planeSicherung(a, 0); };
async function sichere(a) {
  // Solange ein Teil auf Versand wartet, steht er nur in der bisherigen Sicherung. Sie darf dann nicht überschrieben werden.
  if (!kannSichern(a) || !navigator.onLine || !Z.auftraege.includes(a) || !(a.sich || angefangen(a)) || gesichert(a) || Z.auftraege.some(x => x !== a && x.datei === a.datei && x.rueck?.status === 'wartet')) return;
  const nr = Z.einst.monteurNr, erf = structuredClone(a.erf), h = sichSumme(a), xml = a.xml, x = pruefsumme(xml), hoch = new Set(a.sich?.hoch), da = [];
  try {
    const fotos = async () => { da.length = 0; for (const f of fotosIn(erf)) { if (!hoch.has(f)) { const b = await DB.foto(f); if (!b) continue; await S.fotoSichern(nr, f, b.blob); hoch.add(f); } da.push(f); } };
    const los = mit => S.sichern({ nr, auftragId: a.serverId, datei: a.id, geraet: Z.geraet, basis: a.sich?.v, xml: mit ? xml : null, erf, fotos: da, teilFix: a.teilFix, zwang: a.zwang });
    await fotos(); let mit = a.sich?.x !== x, r = await los(mit);
    if (r?.xml_fehlt) r = await los(mit = true);
    if (r?.fotos_fehlen) { r.fotos_fehlen.forEach(f => hoch.delete(f)); await fotos(); r = await los(mit); }
    if (r?.konflikt) { a.konflikt = { v: r.version, am: r.am }; if (hier().a === a.id && hier().s === 'auftrag') neuMalen(); }
    else if (r?.version) { a.sich = { v: r.version, am: r.am, h, x, hoch: [...da] }; delete a.zwang; delete a.sichFehler; }
  } catch (e) { a.sichFehler = e.message; if (e.message === S.ABGEMELDET) Z.ich = null; }
  await speichereStill(a); const t = $('#sich'); if (t && hier().a === a.id) t.innerHTML = sichText(a);
}
const uhrzeit = t => new Date(t).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
function sichText(a) {
  if (a.demo || a.rueck || a.konflikt || !angefangen(a) && !a.sich) return '';
  if (!Z.ich) return S.verbunden() ? 'Nicht angemeldet, deine Eingaben liegen nur auf diesem Handy.' : '';
  if (!a.serverId) return 'Von Hand geladener Auftrag, die Eingaben liegen nur auf diesem Handy.';
  return gesichert(a) ? 'In der Cloud gesichert, ' + esc(uhrzeit(a.sich.am)) : (a.sich ? 'Letzte Sicherung ' + esc(uhrzeit(a.sich.am)) + '. ' : 'Noch nicht gesichert. ') + (navigator.onLine && !a.sichFehler ? 'Neue Eingaben werden gleich gesichert.' : 'Wird nachgeholt, sobald Netz da ist.');
}
async function uebernimmSicherung(a, datei) {
  const x = await S.sicherungHolen(Z.einst.monteurNr, datei); if (!x) return false;
  const neu = !a; if (neu) a = { id: datei, datei: K.leseAuftrag(x.xml, datei).datei, serverId: x.auftrag_id, demo: false };
  Object.assign(a, { xml: x.xml, erf: { ...K.leer(), ...x.erf }, fotosOffen: true }); if (x.teilfix) a.teilFix = true; delete a.konflikt; delete a.zwang; delete a.sichFehler;
  a.sich = { v: x.version, am: x.am, h: sichSumme(a), x: pruefsumme(a.xml), hoch: fotosIn(a.erf) }; if (neu) Z.auftraege.push(a);
  await DB.speichereAuftrag(a); return a;
}
// Fotos aus der Sicherung auf dieses Handy holen, Ergebnis = Zahl der noch fehlenden
async function fotosHolen(a) {
  let fehlt = 0; for (const f of fotosIn(a.erf)) if (!await DB.foto(f)) { try { await DB.speichereFoto({ f, auftrag: a.id, blob: await S.fotoLaden(Z.einst.monteurNr, f) }); } catch { fehlt++; } }
  if (!fehlt) { delete a.fotosOffen; await speichereStill(a); } return fehlt;
}
async function sicherungAbgleich() {
  let n = 0;
  for (const m of await S.sicherungen(Z.einst.monteurNr) || []) {
    const a = Z.auftraege.find(x => x.id === m.datei);
    if (a ? a.rueck || a.zwang || m.geraet === Z.geraet && (a.sich || angefangen(a)) || (a.sich?.v || 0) >= m.version || Z.auftraege.some(x => x !== a && x.datei === a.datei && x.rueck?.status === 'wartet') : !m.teilfix) continue;
    if (a && (angefangen(a) || hier().a === a.id && hier().s !== 'auftrag')) { a.konflikt = { v: m.version, am: m.am }; await speichereStill(a); } else if (await uebernimmSicherung(a, m.datei)) n++;
  }
  for (const a of Z.auftraege) if (a.fotosOffen && !a.rueck) fotosHolen(a).then(() => { if (hier().a === a.id && hier().s === 'auftrag') neuMalen(); }).catch(() => {});
  return n;
}
setInterval(() => { sichereAlle(); if (Z.artOffen.length) planeArtikel(0); }, 60000);

// ───────────────────────── Navigation ─────────────────────────
history.scrollRestoration = 'manual';
const hinweisWeg = () => { $('#hinweis').className = ''; };
function gehe(s) { hinweisWeg(); blattZu(); Z.weg.push(s); history.pushState({ n: Z.weg.length }, ''); male(); scrollTo(0, 0); }
const zurueck = () => Z.weg.length > 1 ? history.back() : male();
// Geräte, die nur angesehen und nicht ausgefüllt wurden, nicht als „angefangen“ zurücklassen
function raeumeAuf() {
  if (hier().s === 'ohne') return OHNE.raeume();
  if (hier().s === 'gtw') { const a = auftrag(), g = ger(); if (g && !g.ok && !g.nr && !(g.memo || '').trim() && !g.fotos.some(x => x?.f)) { a.erf.gtw = a.erf.gtw.filter(x => x !== g); merke(a); } return; }
  if (hier().s !== 'geraet') return; const a = auftrag(), g = ger(), e = a?.erf.ne[hier().ne]; if (!g || g.ok) return;
  const foto = [...(g.fotos || []), ...(g.zt?.fotos || []), ...(g.hk?.fotos || [])].some(x => x?.f), leer = g.art === 'bestand' ? !g.status : !g.nr && !g.zt?.nr && !(g.memo || '').trim() && !(g.stand && g.art === 'alt');
  if (!leer || foto) return;
  e.geraete = e.geraete.filter(x => x !== g);
  if (!e.geraete.length && !e.neu && e.datum == null && Object.keys(e).length === 1) delete a.erf.ne[hier().ne];
  merke(a);
}
addEventListener('popstate', () => { if ($('#blatt').open) { $('#blatt').close(); history.pushState({ n: Z.weg.length }, ''); return; } if (Z.weg.length > 1) { hinweisWeg(); raeumeAuf(); Z.weg.pop(); male(); scrollTo(0, hier().y || 0); } });
function blatt(html) { const b = $('#blatt'); b.innerHTML = html; if (!b.open) b.showModal(); b.scrollTop = 0; return b; }
const blattZu = () => { const b = $('#blatt'); if (b.open) b.close(); };

// ───────────────────────── Eingaben ─────────────────────────
const erfNe = (a, nr) => (a.erf.ne[nr] ||= { geraete: [] });
const neListe = a => { const d = lese(a), neu = Object.entries(a.erf.ne).filter(([, n]) => n.neu).map(([id, n]) => ({ id, NE_NE: id, neu: true, LAGE: n.lage, NU_NAME: n.name, NU_TELE: n.tele, STREET: n.strasse, tm: [], geraete: [] })); return [...d.ne, ...neu].filter(n => !a.rueck?.teil || +a.erf.ne[n.id]?.stat > 0).sort((x, y) => x.id < y.id ? -1 : 1); };
const neWert = (a, n) => { const e = a.erf.ne[n.id] || {}; return { name: e.name ?? n.NU_NAME ?? '', tele: e.tele ?? n.NU_TELE ?? '', lage: e.lage ?? n.LAGE ?? '', stat: +(e.datum ? e.stat ?? 0 : n.MITA_STAT || 0) }; };
const eintrag = (a, nr, g) => a.erf.ne[nr]?.geraete.find(x => x.art === 'bestand' && x.id === g.id);
const angefangen = a => Object.keys(a.erf.ne).length > 0 || !!a.erf.memo || gtwZahl(a) > 0 || Object.keys(a.erf.hzr || {}).some(k => k !== 'weg');
const vorErledigt = g => +g.STATUS > 0;
function neFortschritt(a, n) { const e = a.erf.ne[n.id]; const soll = n.geraete.filter(g => !vorErledigt(g)).length, ist = n.geraete.filter(g => !vorErledigt(g) && eintrag(a, n.id, g)?.ok).length; return { soll, ist, extra: (e?.geraete || []).filter(g => g.art !== 'bestand').length }; }
// Nutzeinheit gilt als fertig, sobald alle vorhandenen Geräte erledigt sind; ein gesetzter Nachtermin bleibt bestehen
function neNachfuehren(a, nr) {
  const n = neListe(a).find(x => x.id === nr), e = erfNe(a, nr), f = neFortschritt(a, n);
  e.datum = K.datumZeit(new Date()); e.code ??= ''; e.memo ??= '';
  if (f.soll && f.ist === f.soll && !e.geraete.some(g => !g.ok) && !e.ohne?.some(o => !o.ok)) { e.stat = 1; if (e.code === 'N001') e.code = ''; } else if (+e.stat === 1 || e.stat == null) e.stat = 0;
}
const jetztDatum = () => K.datum(new Date());

// ───────────────────────── Bausteine ─────────────────────────
const kopf = (t, u = '', rechts = '') => `<header><button class="zur" data-t="zurueck" aria-label="Zurück">‹</button><div class="kt"><h1>${esc(t)}</h1>${u ? `<p>${esc(u)}</p>` : ''}</div>${rechts}${farbKnopf}</header>`;
const feld = (n, l, v = '', o = {}) => `<label class="f ${o.k || ''}"><span>${esc(l)}</span>${o.mehr ? `<textarea data-f="${n}" rows="2">${esc(v)}</textarea>` : `<input data-f="${n}" value="${esc(v)}" type="${o.typ || 'text'}" ${o.nur ? 'readonly' : ''} ${o.modus ? `inputmode="${o.modus}"` : ''} ${o.max ? `maxlength="${o.max}"` : ''} enterkeyhint="next" autocomplete="off" autocapitalize="${o.gross || 'off'}" ${o.ph ? `placeholder="${esc(o.ph)}"` : ''}>`}${o.info ? `<small>${esc(o.info)}</small>` : ''}</label>`;
const auswahl = (n, l, v, opt, o = {}) => { const liste = opt.map(x => Array.isArray(x) ? x : [x, x]); if (v && !liste.some(x => x[0] === v)) liste.push([v, v]); return `<label class="f ${o.k || ''}"><span>${esc(l)}</span><select data-f="${n}">${o.leer === false ? '' : `<option value="">${esc(o.leer || 'Bitte wählen')}</option>`}${liste.map(([w, t]) => `<option value="${esc(w)}" ${w === String(v ?? '') ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>${o.info ? `<small>${esc(o.info)}</small>` : ''}</label>`; };
const wahl = (n, l, v, opt) => `<fieldset class="wahl"><legend>${esc(l)}</legend>${opt.map(([w, t]) => `<label><input type="radio" name="${n}" data-f="${n}" value="${w}" ${String(v ?? '') === String(w) ? 'checked' : ''}><span>${esc(t)}</span></label>`).join('')}</fieldset>`;
const marke = (t, art) => `<span class="marke ${art}">${esc(t)}</span>`;
const neMarke = s => marke(['Offen', 'Fertig', 'Nachtermin', 'Manuell fertig'][s] || 'Offen', ['', 'gut', 'warn', 'gut'][s] || '');
const geraetMarke = g => !g ? marke('Offen', '') : !g.ok ? marke('Angefangen', 'warn') : +g.status === 5 ? marke('Nicht möglich', 'warn') : +g.status === 4 ? marke('Erfasst', 'gut') : +g.status === 2 ? marke('Ausgebaut', 'gut') : marke('Fertig', 'gut');
const fotoFeld = (g, pfad, l, max, art = '') => `<div class="fotos"><span class="fl">${esc(l)}</span><div class="fr">${(g || []).map((x, i) => x?.f ? `<button class="foto" data-t="fotoAuf" data-p="${pfad}" data-i="${i}" aria-label="Foto ansehen"><img data-foto="${esc(x.f)}" alt=""></button>` : '').join('')}${(g || []).filter(x => x?.f).length < max ? `<label class="fneu"><input type="file" accept="image/*" capture="environment" data-foto-neu="${pfad}" data-art="${art}"><span>Foto aufnehmen</span></label>` : ''}</div></div>`;
const codes = art => (Z.stamm?.[art] || []).map(([c, t]) => [c, c + ' ' + t]);
const raumText = c => c ? (n => n && n !== c ? n + ' (' + c + ')' : c)(raumName(c)) : '';
// Räume, die in dieser Nutzeinheit schon vorkommen, stehen oben
function raeumeHier() {
  const a = auftrag(), h = hier(), l = h.ne ? [...(neListe(a).find(n => n.id === h.ne)?.geraete || []).map(g => g.RAUM), ...(a.erf.ne[h.ne]?.geraete || []).flatMap(g => [g.raum, g.zt?.raum])] : (a.erf.gtw || []).map(g => g.raum);
  return [...new Set(l.filter(c => c && c !== '?'))].map(c => Z.stamm?.raum.find(r => r[0] === c) || [c, c]);
}
const raumFeld = (pfad, o, l = 'Raum') => `<div class="f raum"><label><span>${esc(l)}</span><input data-raum="${pfad}" value="${esc(raumText(o.raum))}" placeholder="z. B. Bad oder BD" autocomplete="off" autocapitalize="off" role="combobox" aria-expanded="false"></label><div class="vor" hidden></div></div>`;
const raumGrund = (pfad, o) => o.raum === '?' ? feld(pfad.replace(/raum$/, 'raumGrund'), 'Warum ist der Raum unbekannt?', o.raumGrund) : '';
const lagenListe = () => `<datalist id="lagen">${(Z.stamm?.lage || []).map(([c, t]) => `<option value="${esc(c)}">${esc(t)}</option>`).join('')}</datalist>`;

// ───────────────────────── Seite: Auftragsliste ─────────────────────────
function terminText(d) { const k = d.kopf; for (const i of [3, 2, 1]) if (k['T' + i + '_DATE']) return k['T' + i + '_DATE'] + (k['T' + i + '_TIME'] ? ', ' + k['T' + i + '_TIME'] : ''); return ''; }
const terminSort = d => { const t = terminText(d); return t ? K.datumIso(t.slice(0, 10)) + t.slice(10) : '9999'; };
const istBuero = () => ['verwalter', 'buero'].includes(Z.ich?.rolle);
function seiteListe() {
  const q = Z.suche.toLowerCase();
  const alle = Z.auftraege.map(a => ({ a, d: lese(a) })).filter(({ a, d }) => !q || (a.datei + ' ' + d.anlage.AL_STREET + ' ' + d.anlage.AL_ORT + ' ' + d.kopf.DESC + ' ' + d.ne.map(n => n.NU_NAME + ' ' + n.geraete.map(g => K.kurzNr(g.NR)).join(' ')).join(' ')).toLowerCase().includes(q));
  const wann = x => NT.vom(x.a)?.tag || terminSort(x.d), aktiv = alle.filter(x => !x.a.rueck).sort((x, y) => wann(x) < wann(y) ? -1 : 1), weg = alle.filter(x => x.a.rueck).sort((x, y) => y.a.rueck.zeit - x.a.rueck.zeit);
  const karte = ({ a, d }) => { const ne = neListe(a), fertig = ne.filter(n => neWert(a, n).stat > 0).length;
    return `<button class="karte" data-t="auftrag" data-id="${esc(a.id)}"><div class="z1"><b>${esc(d.anlage.AL_STREET || d.kopf.DESC || d.kopf.NR)}</b>${a.rueck ? marke(a.rueck.status === 'gesendet' ? (a.rueck.server === 'pruefung' ? 'Im Büro' : a.rueck.server === 'geschrieben' ? 'In AbSys' : 'Gesendet') : a.rueck.status === 'datei' ? 'Als Datei gespeichert' : 'Wartet auf Versand', a.rueck.status === 'wartet' ? 'warn' : 'gut') : a.vomBuero ? marke('Vom Büro zurück', 'warn') : NT.kurz(a) || (angefangen(a) ? marke('In Arbeit', 'blau') : '')}</div>
      <p>${esc([d.anlage.AL_PLZ, d.anlage.AL_ORT].filter(Boolean).join(' '))}</p><p class="mut">${esc(d.typ.name)} · ${esc(d.kopf.NR)}${a.rest ? ' · Rest' : ''}</p>
      <div class="z2"><span>${NT.vom(a)?.tag ? 'Nachtermin' : terminText(d) ? esc(terminText(d)) : 'Ohne Termin'}</span><span>${fertig} von ${ne.length} NE</span></div><div class="bal"><i style="width:${ne.length ? Math.round(fertig / ne.length * 100) : 0}%"></i></div></button>`; };
  return `<header>${logo}<div class="kt"><h1>Messpilot</h1><p>${Z.ich ? esc(Z.ich.name || '') : S.verbunden() ? 'Nicht angemeldet' : 'Ohne Server'}${Z.einst.monteurNr ? ' · Monteur ' + esc(Z.einst.monteurNr) : ''}</p></div><button class="rund halb${Z.laedt ? ' dreht' : ''}" data-t="holen" ${Z.laedt ? 'disabled' : ''} aria-label="${Z.laedt ? 'Lädt' : 'Aktualisieren'}" title="Aktualisieren"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.3-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14.3 4L20 15M20 20v-5h-5"/></svg></button><button class="rund halb" data-t="einst" aria-label="Einstellungen"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/></svg></button>${farbKnopf}</header>${istBuero() ? umschalter('montage', Z.wartend) : ''}
  <main>${!Z.stamm || Z.stamm.beispiel ? `<div class="tipp warn"><b>Gerätekatalog fehlt.</b> Ohne Stammdaten gibt es keine Räume, Codes und Gerätetypen. <button class="link" data-t="einst">Jetzt laden</button></div>` : ''}${!Z.einst.monteurNr ? `<div class="tipp warn"><b>Monteur-Nummer fehlt.</b> Sie wird für den Rücklauf an AbSys gebraucht. <button class="link" data-t="einst">Eintragen</button></div>` : ''}
  ${Z.auftraege.length > 3 ? `<input class="suche" data-suche placeholder="Adresse, Auftrag, Name oder Gerätenummer" value="${esc(Z.suche)}">` : ''}
  <div id="treffer">${aktiv.map(karte).join('') || (q ? '<p class="leer">Nichts gefunden.</p>' : `<div class="leer"><p>Keine offenen Aufträge auf diesem Gerät.</p><button class="b" data-t="demo">Beispielauftrag ausprobieren</button></div>`)}${weg.length ? `<h2>Abgeschlossen</h2>${weg.map(karte).join('')}` : ''}</div>
  <label class="b zweit datei">Auftrag aus XML-Datei laden<input type="file" accept=".xml,text/xml,application/xml" multiple data-xml></label><button class="b zweit" data-t="abl">Funkablesung prüfen (CSV)</button></main>`;
}

// ───────────────────────── Seite: Auftrag ─────────────────────────
const tel = t => { const n = String(t || '').replace(/[^\d+]/g, ''); return n.length > 4 ? `<a href="tel:${n}">${esc(t)}</a>` : esc(t); };
function seiteAuftrag() {
  const a = auftrag(), d = lese(a), l = d.anlage, adr = [l.AL_STREET, [l.AL_PLZ, l.AL_ORT].filter(Boolean).join(' ')].filter(Boolean).join(', '), q = (hier().q || '').toLowerCase();
  const zeile = (n, v) => v ? `<dt>${esc(n)}</dt><dd>${v}</dd>` : '';
  const ne = neListe(a).filter(n => !q || (n.id + ' ' + neWert(a, n).name + ' ' + neWert(a, n).lage + ' ' + n.geraete.map(g => K.kurzNr(g.NR)).join(' ')).toLowerCase().includes(q));
  return kopf(l.AL_STREET || d.kopf.NR, d.typ.name + ' · ' + d.kopf.NR) + `<main>${a.rueck ? rueckInfo(a) : a.vomBuero ? `<div class="tipp schlecht"><b>Vom Büro zurückgegeben:</b> ${esc(a.vomBuero)}</div>` : ''}
  ${a.konflikt && !a.rueck ? `<div class="tipp warn"><b>Auf einem anderen Handy wurde weitergearbeitet</b> (${esc(uhrzeit(a.konflikt.am))}). Welcher Stand soll gelten? Der andere wird ersetzt.<div class="reihe"><button class="b sm" data-t="standAnderes">Stand vom anderen Handy</button><button class="b zweit sm" data-t="standHier">Stand auf diesem Handy</button></div></div>` : ''}<p id="sich" class="mut">${sichText(a)}</p>
  ${NT.kasten(a)}
  ${HZR.karte(a)}
  <details class="block" ${angefangen(a) ? '' : 'open'}><summary>Auftragsdaten</summary><dl>${zeile('Adresse', adr && `<a href="https://maps.google.com/?q=${encodeURIComponent(adr)}" target="_blank" rel="noopener">${esc(adr)}</a>`)}${zeile('Termin', esc(terminText(d)))}${zeile('Auftrag', esc(d.kopf.DESC))}${zeile('Arbeiten', esc(d.kopf.ARBEIT))}${zeile('Hinweis', esc(l.AL_REMARK_AUFTR))}${zeile('Hausmeister', [esc(l.AL_HM_NAME), tel(l.AL_HM_TELE)].filter(Boolean).join(', '))}${zeile('Verwaltung', [esc(d.hv.HV_NAME), tel(d.hv.HV_TELEFON)].filter(Boolean).join(', '))}${zeile('Bearbeiter', [esc(d.kopf.SB_NAME), tel(d.kopf.SB_TELE)].filter(Boolean).join(', '))}</dl>
  ${d.material.length ? `<h3>Material</h3><ul class="mat">${d.material.map(m => `<li><b>${esc(m.ZA_ANZ)} ×</b> ${esc(m.ZE_HERSTZ || m.ZA_DESC)}</li>`).join('')}</ul>` : ''}</details>
  ${a.rueck || lese(a).typ.rwm ? '' : artKarte(a)}
  ${lese(a).ne.length > 6 ? `<input class="suche" data-nesuche placeholder="Nutzeinheit, Name oder Gerätenummer" value="${esc(hier().q || '')}">` : ''}
  <div id="treffer">${ne.map(n => { const w = neWert(a, n), f = neFortschritt(a, n), am = HZR.neFarbe(a, n), oz = OHNE.neFarbe(a, n); return `<button class="karte ne ${am?.klasse || oz?.klasse || ''}" data-t="ne" data-ne="${esc(n.id)}"><div class="z1"><b>${esc(n.id)}${w.lage ? ' · ' + esc(w.lage) : ''}</b>${am?.marke || oz?.marke || neMarke(w.stat)}</div><p>${esc(w.name || 'Ohne Namen')}</p><p class="mut">${f.soll ? f.ist + ' von ' + f.soll + ' Geräten erledigt' : n.geraete.length ? n.geraete.length + ' Geräte, bereits erledigt' : 'Keine Geräte im Auftrag'}${f.extra ? ' · ' + f.extra + ' zusätzlich' : ''}${oz?.text || ''}</p></button>`; }).join('') || '<p class="leer">Nichts gefunden.</p>'}</div>
  ${gtwHtml(a)}
  ${HZR.knopf(a)}
  <button class="b zweit" data-t="abl">Funkablesung</button>
  ${a.rueck ? '' : `<button class="b zweit" data-t="neNeu">Nutzeinheit hinzufügen</button>${feld('memo', 'Bemerkung zum Auftrag', a.erf.memo, { mehr: 1 })}`}</main>${a.rueck ? '' : `<footer><button class="b" data-t="abschluss">Auftrag abschließen</button></footer>`}`;
}
// ───────────────────────── Artikel der Liegenschaft: Vorauswahl und Schnellerfassung ─────────────────────────
// Gemerkt je Liegenschaft, gemeinsam für alle Monteure und das Büro; ohne Netz auf dem Gerät, der Abgleich folgt später
const anlageNr = a => lese(a).anlage.AL_ANLAGE_NR || lese(a).kopf.ANLAGE_NR || a.id;
const artMerk = a => Z.artikel[anlageNr(a)] || {};
const katalog = () => K.auswahlKatalog(Z.stamm?.geraete), artikel = (a, typ, w) => K.artikelListe(lese(a), katalog(), artMerk(a), typ, w);
// Jede Änderung gilt sofort auf dem Gerät und geht als Schritt { a, t, w, k, was, g, bez } an die Datenbank
function artAnwenden(o) {
  const t = (Z.artikel[o.a] ||= {})[o.t] ||= {}, f = t[o.w] ||= { l: [], fest: '' };
  if (o.was === 'weg') { f.l = f.l.filter(x => x !== o.k); if (f.fest === o.k) f.fest = ''; return; }
  if (o.k && !f.l.includes(o.k)) f.l.push(o.k);
  if (o.g) (f.grund ||= {})[o.k] = o.g; if (o.was === 'fest') f.fest = o.k;
}
function artAendern(a, t, w, k, was, g) {
  const o = { a: anlageNr(a), t: String(t), w, k, was, g: g || '', bez: [lese(a).anlage.AL_STREET, lese(a).anlage.AL_ORT].filter(Boolean).join(', ') };
  artAnwenden(o); if (!a.demo && o.a !== a.id) { Z.artOffen.push(o); planeArtikel(1500); } artSichern();
}
const artSichern = () => Promise.all([DB.setzeWert('artikel', Z.artikel), DB.setzeWert('artOffen', Z.artOffen)]);
let artUhr, artLaeuft = false;
function planeArtikel(ms) { clearTimeout(artUhr); artUhr = setTimeout(() => artAbgleich().catch(() => {}), ms); }
async function artAbgleich() {
  if (artLaeuft || !Z.ich || !navigator.onLine || !S.verbunden()) return; artLaeuft = true;
  try {
    const ops = Z.artOffen.slice(0, 1000), anl = [...new Set([...Z.auftraege.filter(a => !a.demo && anlageNr(a) !== a.id).map(anlageNr), ...ops.map(o => o.a)])]; if (!anl.length) return;
    const l = await S.artikelAbgleich(ops, anl); if (!Array.isArray(l)) return;
    Z.artOffen = Z.artOffen.slice(ops.length); for (const x of anl) Z.artikel[x] = {};
    for (const x of l) { artAnwenden({ a: x.a, t: x.t, w: x.w, k: x.k, was: x.f ? 'fest' : 'dazu', g: x.g }); (Z.artikel[x.a][x.t][x.w].von ||= {})[x.k] = x.von + ', ' + uhrzeit(x.am).split(',')[0]; }
    Z.artOffen.forEach(artAnwenden); await artSichern(); if (['auftrag', 'artikel'].includes(hier().s) && !$('#app :focus')) neuMalen();
  } finally { artLaeuft = false; }
}
function artLerne(a, typ, w, z) { if (!z?.key || !K.istFreieArt(typ)) return; const f = artMerk(a)[typ]?.[w], g = z.abwGrund?.trim() || ''; if (!f?.l.includes(z.key) || g && f.grund?.[z.key] !== g) artAendern(a, typ, w, z.key, 'dazu', g); }
const artGrund = (typ, w, key) => artMerk(auftrag())[typ]?.[w]?.grund?.[key] || '';
const ARTEN = ['100', '200', '500', '300', '400'];
const artTypen = a => [...new Set([...ARTEN, ...neListe(a).flatMap(n => n.geraete.map(g => g.TYP)), ...lese(a).material.map(m => m.TYP), ...Object.keys(artMerk(a))])].filter(t => K.istFreieArt(t) && (ARTEN.includes(t) || artikel(a, t, 'ein').length || artikel(a, t, 'aus').length));
const artName = typ => K.GERAETE[K.stypVon(typ)]?.name || typ;
function artKarte(a) {
  const l = artTypen(a).map(t => [t, artikel(a, t, 'ein').filter(x => x.std)[0]]).filter(x => x[1]);
  return `<button class="karte" data-t="artikel"><div class="z1"><b>Artikel der Liegenschaft</b></div>${l.length ? l.map(([t, x]) => `<p class="mut">${esc(K.kurzArt(t))}: ${esc(x.g.n)}</p>`).join('') : '<p class="mut">Noch kein Artikel vorausgewählt. Hier einmal festlegen, dann ist er bei jedem Gerät eingetragen.</p>'}</button>`;
}
function seiteArtikel() {
  const a = auftrag();
  const teil = (typ, w) => `<h3>${w === 'ein' ? 'Einbau' : 'Ausbau fremder Geräte'}</h3>${artikel(a, typ, w).map(x => `<div class="art"><button data-t="artStd" data-typ="${typ}" data-w="${w}" data-key="${esc(x.g.key)}" class="${x.std ? 'an' : ''}" aria-pressed="${x.std}"><b>${esc(x.g.n)}</b><small>${esc([x.std ? 'Vorausgewählt' : 'Zur Auswahl', x.auftrag && 'aus dem Auftrag', artMerk(a)[typ]?.[w]?.von?.[x.g.key]].filter(Boolean).join(' · '))}</small></button>${x.gemerkt && !x.auftrag ? `<button class="link" data-t="artWeg" data-typ="${typ}" data-w="${w}" data-key="${esc(x.g.key)}">Entfernen</button>` : ''}</div>`).join('')}<button class="b zweit sm" data-t="artNeu" data-typ="${typ}" data-w="${w}">Artikel hinzufügen</button>`;
  return kopf('Artikel der Liegenschaft', lese(a).anlage.AL_STREET || '') + `<main><div class="tipp">Der vorausgewählte Artikel ist bei jedem neuen Gerät schon eingetragen. Antippen schaltet die Vorauswahl um. Artikel, die beim Montieren verwendet werden, kommen von selbst dazu. Die Auswahl gilt für alle Monteure dieser Liegenschaft.</div>${artTypen(a).map(t => `<section class="block"><h2>${esc(artName(t))}</h2>${teil(t, 'ein')}${teil(t, 'aus')}</section>`).join('')}</main>`;
}
// ───────────────────────── Gateway (hängt am Auftrag, nicht an einer Nutzeinheit) ─────────────────────────
const gtwZahl = a => (a.erf.gtw || []).length;
// Ein Teil-Rücklauf enthält keine Gateways, sie gehen mit dem letzten Rücklauf mit
const gtwOffen = a => !a.teilFix && !a.rueck?.teil && !gtwZahl(a) && K.gatewayGeplant(lese(a)).length > 0;
function gtwHtml(a) {
  if (a.teilFix || a.rueck?.teil) return '';
  return `<section class="block"><h2>Gateway</h2>${gtwOffen(a) && !a.rueck ? `<div class="tipp warn">In der Materialliste steht: ${esc(K.gatewayGeplant(lese(a)).map(m => m.ZE_HERSTZ || m.ZA_DESC).join(', '))}</div>` : ''}${(a.erf.gtw || []).map(g => `<button class="karte ger" data-t="gtw" data-uid="${g.uid}"><div class="z1"><b>${esc(g.nr || 'Ohne Nummer')}</b>${geraetMarke(g)}</div><p>${esc([g.name, raumName(g.raum), g.lage].filter(Boolean).join(' · '))}</p></button>`).join('')}${a.rueck ? '' : `<div class="reihe zwei"><button class="b zweit sm" data-t="gtwNeu">Gateway einbauen</button><button class="b zweit sm" data-t="gtwNeu" data-da="1">Vorhandenes aufnehmen</button></div>`}</section>`;
}
function seiteGtw() {
  const g = ger(), a = auftrag(), p = K.pruefeGtw(lese(a), a.erf, g);
  return kopf(g.vorhanden ? 'Vorhandenes Gateway' : 'Gateway einbauen', lese(a).kopf.NR) + `<main><section class="block"><div class="nummer">${feld('nr', 'Gateway-Nummer (8 oder 16 Stellen)', g.nr, { max: 16, gross: 'characters' })}<button class="b" data-t="scan" data-p="">Scannen</button></div>
  <div data-tipp="" ${g.nr && !g.barcode ? '' : 'hidden'}>${auswahl('tippGrund', 'Warum nicht gescannt?', g.tippGrund, K.TIPP_GRUND)}</div>
  ${typFeld(g, '3000', '')}${auswahl('portal', 'Portal', g.portal, K.GTW_PORTALE)}
  <div class="paar">${raumFeld('raum', g)}<label class="f"><span>Lage (Stockwerk)</span><input data-f="lage" list="lagen" value="${esc(g.lage)}" autocomplete="off" placeholder="z. B. EG"></label></div>${lagenListe()}${raumGrund('raum', g)}
  ${feld('standort', 'Standort', g.standort, { info: 'Adresse, bei Bedarf mit genauer Stelle' })}
  ${g.ohneDatum ? '' : feld('einbau', 'Einbaudatum', K.datumIso(g.einbau), { typ: 'date' })}${g.vorhanden ? `<label class="haken"><input type="checkbox" data-f="ohneDatum" ${g.ohneDatum ? 'checked' : ''}> Einbaudatum unbekannt</label>` : ''}
  ${fotoFeld(g.fotos, 'fotos', 'Fotos Gateway (Nummer und Einbauort)', 2, 'GTW')}${feld('memo', 'Bemerkung', g.memo, { mehr: 1 })}</section>
  <div id="pruef">${hier().geprueft || g.ok ? pruefHtml(p) : ''}</div><button class="link rot" data-t="gtwWeg">Gateway löschen</button></main><footer><button class="b" data-t="gtwFertig">Gateway fertig</button></footer>`;
}
const SERVER = { pruefung: 'Gesendet, wartet auf Freigabe im Büro.', offen: 'Freigegeben, Übergabe an AbSys läuft.', geschrieben: 'An AbSys übergeben.' };
const rueckInfo = a => `<div class="tipp ${a.rueck.status === 'wartet' ? 'warn' : 'gut'}"><b>${a.rueck.status === 'gesendet' ? SERVER[a.rueck.server] || 'An das Büro gesendet.' : a.rueck.status === 'datei' ? 'Als Datei gespeichert.' : 'Fertig, aber noch nicht gesendet.'}</b> ${esc(new Date(a.rueck.zeit).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }))}${a.rueck.fehler ? `<br>${esc(a.rueck.fehler)}` : ''}<div class="reihe">${a.rueck.status !== 'gesendet' && Z.ich ? `<button class="b sm" data-t="nochmal">Jetzt senden</button>` : a.rueck.status === 'wartet' && S.verbunden() && !a.demo ? `<button class="b sm" data-t="einst">Anmelden</button>` : ''}<button class="b zweit sm" data-t="zipTeilen">Als ZIP speichern</button>${a.rueck.teil || a.rueck.status === 'gesendet' ? '' : `<button class="b zweit sm" data-t="wiederAuf">Wieder öffnen</button>`}<button class="b zweit sm" data-t="weg">Vom Gerät löschen</button></div></div>`;

// ───────────────────────── Seite: Nutzeinheit ─────────────────────────
// Schritt 1 bleibt offen, bis Name und Lage da und bestätigt sind. Erst danach kommen die Geräte.
function nutzerStand(a, n) {
  const e = a.erf.ne[n.id] || {}, fehlt = K.nutzerFehlt(n.id, neWert(a, n)), geaendert = e.name != null || e.lage != null || e.tele != null;
  return { fehlt, offen: !a.rueck && (hier().nutzerAuf || fehlt.length > 0 || (geaendert && !e.nutzerOk)) };
}
function nutzerTeil(w, st, zu) {
  if (!st.offen) return `<section class="block"><div class="bk"><h2>1. Nutzer und Lage</h2>${zu ? '' : '<button class="link" data-t="nutzerAuf">Ändern</button>'}</div><p><b>${esc(w.name || 'Ohne Namen')}</b>${w.lage ? ' · ' + esc(w.lage) : ''}</p><p class="anruf">${w.tele ? tel(w.tele) : 'Keine Telefonnummer'}</p></section>`;
  return `<section class="block" id="nutzer"><h2>1. Nutzer und Lage</h2>${feld('name', 'Name', w.name, { gross: 'words' })}<div class="reihe zwei"><button class="b zweit sm" data-t="nutzerName" data-n="Leerstand">Leerstand</button><button class="b zweit sm" data-t="nutzerName" data-n="Unbekannt">Name unbekannt</button></div>
  <label class="f"><span>Lage (Stockwerk)</span><input data-f="lage" list="lagen" value="${esc(w.lage)}" autocomplete="off" placeholder="z. B. EG LI"></label>${lagenListe()}
  ${feld('tele', 'Telefon (freiwillig)', w.tele, { typ: 'tel' })}<button class="b" data-t="nutzerFertig">Weiter zu den Geräten</button></section>`;
}
function seiteNe() {
  const a = auftrag(), nr = hier().ne, n = neListe(a).find(x => x.id === nr), w = neWert(a, n), e = a.erf.ne[nr] || { geraete: [] }, rwm = lese(a).typ.rwm, zu = !!a.rueck, aufnahme = lese(a).kopf.TYP === '9', nutzer = nutzerStand(a, n), gesperrt = nutzer.offen && !e.geraete.length;
  const zeile = (typ, attr, num, m, unter, mehr, fertig) => ({ typ: String(typ), fertig, html: `<button class="karte eng ger" ${attr}>${zeichen(typ)}<div><b>${esc(num)}</b><p>${esc(unter.filter(Boolean).join(' · '))}</p>${mehr}</div>${m}</button>` }), neuText = x => x?.zt?.nr ? `<p class="neu">Neu: ${esc(nrText(x.zt.nr))}</p>` : '';
  const alle = [...K.laufweg(n.geraete).map(g => { const x = eintrag(a, nr, g), da = vorErledigt(g) && !x; return zeile(g.TYP, `data-t="geraet" data-id="${esc(g.id)}"`, nrText(g.NR), da ? marke('Bereits erledigt', 'gut') : geraetMarke(x), [[raumName(x?.raum ?? g.RAUM), g.ZI].filter(Boolean).join(' '), g.DESCM || g.DESC], neuText(x) + (g.AUFGABEM ? `<p class="auf">${esc(g.AUFGABEM)}</p>` : ''), da || !!x?.ok); }),
    ...e.geraete.filter(g => g.art !== 'bestand').map(g => zeile(g.typ, `data-t="geraetNeu" data-uid="${g.uid}"`, nrText(g.nr), geraetMarke(g), [raumName(g.raum), g.art === 'alt' || g.vorhanden ? 'Vor Ort aufgenommen' : 'Neu eingebaut'], neuText(g), !!g.ok)), ...OHNE.karten(a, nr)];
  const gruppen = K.nachArt(alle).map(({ typ, l }) => `<section class="artgr"><h3 class="artkopf">${esc(artName(typ))}<small>${l.filter(x => x.fertig).length} von ${l.length} erledigt</small></h3>${l.map(x => x.html).join('')}</section>`).join(''), fertig = alle.filter(x => x.fertig).length;
  const besuche = [0, 1, 2, 3, 4].map(i => e.tm?.[i]?.date ? e.tm[i] : n.tm[i]?.date ? n.tm[i] : null).filter(Boolean);
  return kopf('NE ' + nr + (w.lage ? ' · ' + w.lage : ''), w.name, neMarke(w.stat)) + `<main>
  ${besuche.length ? `<div class="tipp warn"><b>Nicht angetroffen:</b> ${besuche.map(t => esc(t.date)).join('; ')}</div>` : ''}
  ${HZR.neTipp(a, n)}
  ${nutzerTeil(w, nutzer, zu)}
  ${gesperrt ? `<section class="block kompakt"><h2>2. Geräte</h2><p class="mut">${n.geraete.length ? n.geraete.length + ' Geräte im Auftrag. ' : ''}Geht weiter, sobald Name und Lage eingetragen sind.</p></section>` : `<h2 class="schritt">2. Geräte</h2>
  ${alle.length ? `<div class="fort"><span>${fertig} von ${alle.length} erledigt</span><div class="bal"><i style="width:${Math.round(fertig / alle.length * 100)}%"></i></div></div>${gruppen}` : '<p class="leer">Noch keine Geräte erfasst.</p>'}
  ${zu ? '' : `<button class="b zweit" data-t="hinzu">Gerät hinzufügen</button>
  ${bestandHtml(a, nr)}
  <section class="block"><h2>Unterschrift Nutzer (freiwillig)</h2>${e.sig?.f ? `<div class="fr"><button class="foto breit" data-t="sigNeu"><img data-foto="${esc(e.sig.f)}" alt="Unterschrift"></button></div><p class="mut">${esc(e.sig.d)}</p>` : '<button class="b zweit" data-t="sigNeu">Unterschreiben lassen</button>'}</section>
  <section class="block"><h2>3. Abschluss der Nutzeinheit</h2>${auswahl('code', 'Code', e.code ?? '', codes('codeNe'), { leer: 'Kein Code' })}${feld('memo', 'Bemerkung', e.memo ?? '', { mehr: 1 })}</section>`}`}</main>
  ${zu ? '' : `<footer class="${gesperrt ? '' : 'zwei'}">${w.stat > 0 && e.datum ? '<button class="b zweit" data-t="neAuf">Wieder öffnen</button>' : '<button class="b zweit" data-t="nichtDa">Nicht angetroffen</button>'}${gesperrt ? '' : `<button class="b" data-t="neFertig">${w.stat > 0 ? 'Weiter' : 'NE abschließen'}</button>`}</footer>`}`;
}

function bestandHtml(a, nr) {
  if (!a.erf.ne[nr]?.geraete.length) return '';
  const p = K.pruefeNe(lese(a), a.erf, nr);
  return `<section class="block"><h2>Gerätebestand</h2><table class="best"><tr><th>Geräteart</th><th>Vorher</th><th>Nachher</th></tr>${p.zeilen.map(z => `<tr><td>${esc(z.name)}</td><td>${z.vor}</td><td><b>${z.nach}</b></td></tr>`).join('')}</table>${p.fehler.length ? `<div class="tipp schlecht">${p.fehler.map(esc).join('<br>')}</div>` : ''}${p.buero.length ? `<div class="tipp warn"><b>Bitte prüfen, geht zur Freigabe ins Büro:</b><ul>${p.buero.map(x => `<li>${esc(x.text)}</li>`).join('')}</ul></div>` : ''}</section>`;
}
// ───────────────────────── Seite: Gerät ─────────────────────────
const ger = () => { const h = hier(), a = auftrag(); if (h.s === 'hzr') return a.erf.hzr ||= {}; if (h.s === 'ohne') return OHNE.jetzt(); if (h.s === 'gtw') return (a.erf.gtw || []).find(x => x.uid === h.uid); const l = a.erf.ne[h.ne]?.geraete || []; return h.uid ? l.find(x => x.uid === h.uid) : l.find(x => x.art === 'bestand' && x.id === h.id); };
const origin = () => { const h = hier(); return h.id ? neListe(auftrag()).find(n => n.id === h.ne)?.geraete.find(g => g.id === h.id) : null; };
const istRwm = (g, o) => g.art === 'rwm' || (o?.TYP || g.typ) === '1500';
const abweichend = (z, typ) => { const pl = lese(auftrag()).material.filter(m => m.ZE_KEY && m.TYP === typ); return pl.length > 0 && !!z.key && !pl.some(m => m.ZE_KEY === z.key); };
// Schnellerfassung: die übrigen Artikel dieser Liegenschaft direkt unter dem Gerätetyp
const artSchnell = (z, typ, pfad, w) => { const l = K.istFreieArt(typ) ? artikel(auftrag(), typ, w).filter(x => x.g.key !== z.key && !(x.g.als && origin())).slice(0, 4) : []; return l.length ? `<div class="schnell"><small>${z.key ? 'Anderer Artikel dieser Liegenschaft' : 'Artikel dieser Liegenschaft, antippen'}</small>${l.map(x => `<button data-t="artWahl" data-p="${pfad}" data-typ="${typ}" data-w="${w}" data-key="${esc(x.g.key)}">${esc(x.g.n)}</button>`).join('')}</div>` : ''; };
// frei: Geräteart ist änderbar, die Liste zeigt trotzdem zuerst nur die eingestellte Art
const artListe = typ => auswahl('typ', 'Geräteart', typ, Object.values(K.GERAETE).filter(x => x.typ !== '1500').map(x => [x.typ, x.name]), { leer: false });
const typFeld = (z, typ, pfad, frei, w = 'ein') => `${frei ? artListe(typ) : ''}<div class="f"><span>Gerätetyp</span><button class="waehle" data-t="katalog" data-p="${pfad}" data-typ="${typ}" data-w="${w}" ${frei ? 'data-frei="1"' : ''}>${z.name ? `<b>${esc(z.name)}</b><small>${esc(z.herst)}</small>` : z.auswahl ? '<b>Mehrere Typen möglich</b><small>Bitte den richtigen wählen</small>' : 'Gerätetyp wählen'}</button></div>${z.typErkannt ? `<div class="tipp erk"><span><b>Automatisch erkannt.</b> Stimmt der Gerätetyp?</span><button class="b sm" data-t="typOk" data-p="${pfad}">Stimmt</button></div>` : ''}${artSchnell(z, typ, pfad, w)}`;
function wiederTeil(z) {
  return `<p class="mut">Nummer ${esc(K.kurzNr(z.nr))} und Gerätetyp bleiben gleich. Das Büro prüft jede Wiedermontage vor der Übergabe an AbSys.</p><div class="paar">${feld('zt.einbau', 'Montiert am', K.datumIso(z.einbau), { typ: 'date' })}${feld('zt.stand', 'Stand bei Montage', z.stand, { modus: 'decimal' })}</div>${raumFeld('zt.raum', z)}${raumGrund('zt.raum', z)}${fotoFeld(z.fotos, 'zt.fotos', 'Foto nach der Montage', 2)}`;
}
const wmzWahl = (z, typ, p = '') => `${typ === '200' && !K.nurKmz(z.name) ? wahl(p + 'hzww', 'Misst', z.hzww, [[1, 'Heizung'], [2, 'Warmwasser'], [3, 'Beides']]) : ''}${typ === '200' || typ === '500' ? wahl(p + 'bauart', 'Bauart', z.bauart, [[1, 'Kompakt'], [2, 'Split']]) : ''}`;
function neuTeil(z, typ, pfad, rwm) {
  const p = pfad ? pfad + '.' : '';
  return `<div class="nummer">${feld(p + 'nr', 'Gerätenummer', K.kurzNr(z.nr), { modus: 'numeric', max: rwm ? 12 : 9 })}<button class="b" data-t="scan" data-p="${pfad}">Scannen</button></div>
  <div data-tipp="${p}" ${z.nr && !z.barcode ? '' : 'hidden'}>${auswahl(p + 'tippGrund', 'Warum nicht gescannt?', z.tippGrund, K.TIPP_GRUND)}</div>
  ${typFeld(z, typ, pfad, !rwm && !pfad)}${z.vorhanden ? wahl('eigen', 'Wem gehört das Gerät?', z.eigen, [[1, 'Unser Gerät'], [0, 'Fremdgerät']]) : ''}${!rwm && abweichend(z, typ) ? feld(p + 'abwGrund', 'Anderes Gerät als geplant, warum?', z.abwGrund) : ''}
  <div class="paar">${z.ohneDatum ? '' : feld(p + 'einbau', 'Einbaudatum', K.datumIso(z.einbau), { typ: 'date' })}${rwm ? feld(p + 'bis', 'Austausch bis (Jahr)', z.bis, { modus: 'numeric', max: 4 }) : feld(p + 'stand', 'Einbaustand', z.stand, { modus: 'decimal' })}</div>${z.vorhanden ? `<label class="haken"><input type="checkbox" data-f="ohneDatum" ${z.ohneDatum ? 'checked' : ''}> Einbaudatum unbekannt</label>` : ''}
  <div class="paar">${raumFeld(p + 'raum', z)}${rwm ? feld(p + 'zi', 'Zimmer-Nr.', z.zi, { max: 10 }) : feld(p + 'ejahr', 'Eichjahr', z.ejahr, { modus: 'numeric', max: 4 })}</div>${raumGrund(p + 'raum', z)}
  ${wmzWahl(z, typ, p)}
  ${rwm ? '' : `<details class="mini"><summary>Funkmodul und Hinweis</summary>${feld(p + 'modul', 'Funkmodul-Nummer', z.modul, { modus: 'numeric' })}${feld(p + 'hinw', 'Hinweis', z.hinw)}</details>`}
  ${fotoFeld(z.fotos, p + 'fotos', z.vorhanden ? 'Foto mit Nummer' : 'Foto neues Gerät', 2, rwm ? 'RWM' : '')}`;
}
// Heizkörper-Bibliothek: Bauarten aus bisherigen Aufträgen, ohne Kundenbezug
let bibRoh, bibFertig = [];
const bib = () => { const roh = auftrag()?.demo ? DEMO_HK : Z.hkBib; if (roh !== bibRoh) { bibRoh = roh; bibFertig = K.baueBibliothek(roh); } return bibFertig; };
const hkKurz = h => [h.hoch, h.tief].filter(Boolean).join(' × ') + (h.g ? ', ' + (h.grp === '1' ? 'Sicken ' : h.grp === '5' ? 'Glied ' : 'Steg ') + h.g : '');
const hkLang = h => h.lang ? h.lang + (h.grp === '5' ? ' Glieder' : ' mm lang') : 'ohne Länge';
const BAU = ['grp', 'art', 'hoch', 'tief', 'g', 'h', 'i', 'j', 'modell', 'fm'];
function bibTeil(h) {
  if (!h.grp) return '';
  const l = K.sucheBauart(bib(), h), genau = l.length === 1 && BAU.slice(0, 7).every(k => l[0][k] === (h[k] || ''));
  if (genau && (h.fm || !l[0].fm)) return l[0].wert ? `<p class="mut">Bekannte Bauart, in AbSys bewertet als ${esc(l[0].wert)}.</p>` : '<p class="mut">Bekannte Bauart.</p>';
  if (!l.length) return h.art && h.hoch && h.tief ? '<p class="mut">Neue Bauart. Bitte alle Maße aufnehmen, nach dem Senden steht sie allen zur Auswahl.</p>' : '';
  return `<h3>Bekannte Bauarten, antippen zum Übernehmen</h3>${l.slice(0, 5).map(b => `<button class="kz" data-t="bauart" data-id="${esc(b.id)}"><b>${esc(b.art)} · ${esc(hkKurz(b))}</b><small>${esc([b.wert || b.j, b.n + '-mal aufgenommen', b.fm && 'mit Formmerkmalen'].filter(Boolean).join(' · '))}</small></button>`).join('')}${l.length > 5 ? `<p class="mut">${l.length - 5} weitere. Höhe und Tiefe eintragen grenzt ein.</p>` : ''}`;
}
function fmTeil(h) {
  if (!FORM[h.grp]) return '<p class="mut">Zuerst die Heizkörpergruppe wählen.</p>';
  const F = fmLesen(h.fm), M = merkmale(h.grp, h.art, F), oft = K.haeufigeFm(bib(), h.grp, h.art).filter(x => x !== h.fm), da = M.filter(m => F['F' + m.nr] != null).length;
  const kurz = fm => { const G = fmLesen(fm); return merkmale(h.grp, h.art, G).filter(m => G['F' + m.nr] != null && ![3, 8].includes(m.nr)).slice(0, 4).map(m => { const w = m.werte.find(x => String(x[0]) === G['F' + m.nr]); return w ? `<span>${bildchen(w[2]) || ''}<small>${esc(m.name)}</small>${esc(w[1])}</span>` : ''; }).join(''); };
  return `${!da && oft.length ? `<h3>Häufige Kombinationen, antippen zum Übernehmen</h3>${oft.map(x => `<button class="kombi" data-t="fmKombi" data-fm="${esc(x)}">${kurz(x)}</button>`).join('')}` : ''}
  <button class="b zweit sm" data-t="fmStart">${da ? 'Formmerkmale ändern' : 'Nach Bildern wählen'}</button>
  ${da ? `<div class="fml">${M.map(m => { const v = F['F' + m.nr], w = m.werte.find(x => String(x[0]) === v); return `<button data-t="fmEins" data-nr="${m.nr}"><i>${w ? bildchen(w[2]) : ''}</i><span><small>${m.nr}. ${esc(m.name)}</small>${v != null ? esc(fmName(h.grp, m.nr, v)) : '<em>offen</em>'}</span></button>`; }).join('')}</div><button class="link" data-t="fmLeer">Formmerkmale löschen</button>` : ''}
  <label class="haken"><input type="checkbox" data-f="fm.X1" ${F.X1 === '1' ? 'checked' : ''}> Fernfühler</label>`;
}
// Formmerkmal für Merkmal: Bild antippen, danach kommt das nächste
let fmLauf = null;
function fmBlatt(nr, weiter) {
  const h = ger().hk, F = fmLesen(h.fm), M = merkmale(h.grp, h.art, F), m = M.find(x => x.nr === nr), i = M.indexOf(m); fmLauf = { nr, weiter };
  blatt(`<div class="bk"><h2>${esc(m.name)}</h2><button class="link" data-t="fmFertig">Fertig</button></div><p class="mut">Formmerkmal ${nr}${weiter ? ` · ${i + 1} von ${M.length}` : ''}</p><div class="fmg">${m.werte.map(([v, t, b]) => `<button data-t="fmWert" data-v="${v}" class="${F['F' + nr] === String(v) ? 'an' : ''}">${bildchen(b)}<span>${esc(t)}</span><small>${v}</small></button>`).join('')}</div>${weiter ? `<div class="reihe zwei"><button class="b zweit" data-t="fmZurueck" ${i ? '' : 'disabled'}>Zurück</button><button class="b zweit" data-t="fmWeiter">Überspringen</button></div>` : ''}`);
}
function hkTeil(g, offen) {
  const h = g.hk || {}, L = K.hkFeld(h.grp, h.art), P = K.HK_BEISPIEL[h.grp] || {}, frei = !!h.g && !K.SICKEN.includes(h.g) || h.gFrei;
  const m = (k, o = {}) => feld('hk.' + k, L[k], h[k], { ...(k === 'lang' && h.grp === '5' ? { modus: 'numeric', max: 3 } : P[k] || K.hkMass(h.grp, k, '1/2') ? { max: 20, ph: P[k] } : { modus: 'decimal', max: 7 }), ...o });
  return `<details class="block" ${g.hk || offen ? 'open' : ''}><summary>Heizkörper-Aufmaß</summary>${hkVorhandene(g).length ? '<button class="b zweit" data-t="hkWahl">Heizkörper aus diesem Auftrag übernehmen</button>' : ''}
  ${auswahl('hk.grp', 'Heizkörpergruppe', h.grp, Object.entries(K.HK_GRUPPEN))}<label class="f"><span>Heizkörperart</span><input data-f="hk.art" list="hkart" value="${esc(h.art)}" autocomplete="off" autocapitalize="characters"><small id="arttext">${esc(K.artText(h.grp, h.art))}</small></label><datalist id="hkart">${(K.HK_ARTEN[h.grp] || []).map(x => `<option value="${x}">`).join('')}</datalist>
  <div class="paar">${m('hoch')}${m('tief')}</div><div id="bib">${bibTeil(h)}</div>
  <div class="paar">${m('lang')}${!h.grp || h.grp === '1' ? auswahl('hk.gw', L.g, frei ? 'frei' : h.g, [...K.SICKEN.map(x => [x, x.replace('.', ',')]), ['frei', 'Andere Zahl']]) : m('g')}</div>${frei && (!h.grp || h.grp === '1') ? feld('hk.g', 'Andere Sickenteilung', h.g, { modus: 'decimal', max: 7 }) : ''}
  <div class="paar">${m('h')}${m('i')}</div>
  <div class="paar">${feld('hk.j', 'Hersteller', h.j)}${feld('hk.modell', 'Modell', h.modell)}</div>
  <div class="paar">${auswahl('hk.l', 'Montagepunkt', h.l, K.HK_MONTAGE)}${auswahl('hk.ahkv', 'HKV am Heizkörper', h.ahkv, ['1', '2', '3', '4'], { leer: false })}</div>
  ${fotoFeld(h.fotos, 'hk.fotos', 'Fotos Heizkörper', 4, 'HK')}
  <section class="fmb"><h3>Formmerkmale</h3>${fmTeil(h)}</section>${feld('hk.bem', 'Bemerkung zum Aufmaß', h.bem)}</details>`;
}
// Alle Heizkörper, die in diesem Auftrag schon aufgemessen sind, gleiche nur einmal, neueste zuerst
function hkVorhandene(g) {
  const a = auftrag(), da = new Set(), n0 = hier().ne;
  return Object.entries(a.erf.ne).flatMap(([ne, n]) => n.geraete.filter(x => x !== g && x.hk?.grp && x.hk.art && !x.hkGleich).map(x => ({ ne, hk: x.hk, raum: x.zt?.raum || x.raum || neListe(a).find(q => q.id === ne)?.geraete.find(q => q.id === x.id)?.RAUM })))
    .sort((x, y) => (y.ne === n0) - (x.ne === n0) || (y.hk.zeit || 0) - (x.hk.zeit || 0)).filter(x => { const k = [...BAU, 'lang', 'l'].map(q => x.hk[q] || '').join('|'); return !da.has(k) && da.add(k); });
}
function seiteGeraet() {
  const g = ger(), o = origin(), rwm = istRwm(g, o), s = +g.status, typ = o?.TYP || g.typ, a = auftrag();
  const neuNur = g.art === 'neu' || g.art === 'rwm', aus = !neuNur && (s === 1 || s === 2) && !g.fort && !g.leer, platz = K.istPlatzhalter(o?.NR), ein = s === 1 || s === 3;
  const titel = o ? (K.kurzArt(typ) || o.STYP) + ' ' + nrText(o.NR) : { alt: 'Altes Gerät', neu: 'Neues Gerät', rwm: g.vorhanden ? 'Vorhandener Rauchmelder' : 'Rauchmelder' }[g.art];
  const p = K.pruefeGeraet(lese(a), a.erf, hier().ne, g), zeige = hier().geprueft || g.ok;
  const bits = o ? +(o.AUFGABEB || 0) : 0, zko = lese(a).kopf.TYP === '12';
  const statusWahl = (o || g.art === 'alt') ? wahl('status', platz ? 'Was ist vor Ort?' : 'Was ist mit dem alten Gerät?', g.wieder ? 'W' : g.fort ? 'F' : g.leer ? 'N' : g.status, (platz ? ['N', 1, 2, 4, 'F', 5] : [...(K.istVirtuell(o) ? ['N'] : []), 1, ...(rwm ? [] : ['W']), 2, 'F', 4, 5]).filter(x => g.art !== 'alt' || x !== 'F').map(x => [x, x === 'F' ? (platz ? 'Kein Gerät vorhanden, keins eingebaut' : 'Nicht mehr vorhanden, kein neues Gerät') : x === 'N' ? 'Neues Gerät eingebaut, vorher keins da' + (platz ? '' : ' (virtueller Zähler)') : x === 'W' ? 'Altgerät wieder montiert' : rwm && x === 4 ? 'Nicht nötig, alles in Ordnung' : K.STATUS[x]])) : '';
  const lauf = o ? laufListe(a, hier().ne) : [], platzNr = lauf.findIndex(x => x.id === o?.id) + 1, mehr = platzNr && naechstes(a, hier().ne, o.id);
  return kopf(titel, 'NE ' + hier().ne + (platzNr ? ` · Gerät ${platzNr} von ${lauf.length}` : ''), mehr ? '<button class="rund" data-t="ueberspringen">Überspringen</button>' : '') + `<main>
  ${o || g.vorhanden ? '' : artLeiste(g, a)}
  ${o ? `<section class="block kompakt"><p>${esc(o.DESCM || o.DESC || (platz ? 'In AbSys ist hier noch keine Gerätenummer bekannt.' : ''))}</p><p class="mut">${esc(raumName(o.RAUM))}${o.ZI ? ' ' + esc(o.ZI) : ''}${o.EINBAU ? ' · eingebaut ' + esc(o.EINBAU) : ''}${o.EJAHR ? ' · Eichjahr ' + esc(o.EJAHR) : ''}</p>${o.ABL_STD ? `<p>Letzte Ablesung: <b>${esc(o.ABL_STD.replace('.', ','))}</b> ${esc(o.UNIT)} am ${esc(o.ABL_DATE)}</p>` : ''}${o.MODUL_NR ? `<p class="mut">Funkmodul ${esc(o.MODUL_NR)}</p>` : ''}${o.HINW ? `<p class="mut">Hinweis: ${esc(o.HINW)}</p>` : ''}</section>` : ''}
  ${o?.ersetzt ? `<div class="tipp warn"><b>In AbSys schon durch ${esc(K.kurzNr(o.ersetzt))} ersetzt, aber noch aktiv.</b> Hängt dieses Gerät nicht mehr, bitte „${platz ? 'Kein Gerät vorhanden, keins eingebaut' : 'Nicht mehr vorhanden, kein neues Gerät'}“ wählen.</div>` : ''}
  ${o?.AUFGABEM || bits ? `<div class="tipp warn"><b>Aufgabe:</b> ${esc([o.AUFGABEM, ...Object.entries(rwm ? K.ZKO_AUFGABEN_RWM : K.ZKO_AUFGABEN).filter(([i]) => bits >> i & 1).map(x => x[1])].filter(Boolean).join(', '))}</div>` : ''}
  ${g.art === 'alt' ? `<section class="block"><h2>Altes Gerät</h2><div class="nummer">${feld('nr', 'Gerätenummer', K.kurzNr(g.nr), { max: 9 })}<button class="b" data-t="scan" data-p="" data-alt="1">Scannen</button></div>${typFeld(g, g.typ, '', 1, 'aus')}<div class="paar">${raumFeld('raum', g)}${feld('ejahr', 'Eichjahr', g.ejahr, { modus: 'numeric', max: 4 })}</div>${raumGrund('raum', g)}</section>` : ''}
  ${neuNur ? `<section class="block"><h2>${g.vorhanden ? 'Vorhandener Rauchmelder' : 'Einbau'}</h2>${neuTeil(g, g.typ, '', rwm)}</section>` : statusWahl}
  ${o && s && !g.leer && !g.fort && !g.wieder ? `<section class="block"><h2>Nummer am alten Gerät</h2>${platz ? '' : `<label class="haken"><input type="checkbox" data-f="nrFalsch" ${g.nrFalsch ? 'checked' : ''}> Vor Ort steht eine andere Nummer als ${esc(nrText(o.NR))}</label>`}${platz || g.nrFalsch ? feld('nrIst', 'Tatsächliche Gerätenummer', K.kurzNr(g.nrIst), { max: 12 }) : ''}</section>` : ''}
  ${g.fort ? `<section class="block"><h2>Nicht mehr vorhanden</h2><p class="mut">Das Gerät wird in AbSys als ausgebaut gemeldet. Ist es nur unzugänglich, bitte „Kein Tausch, nicht möglich“ wählen.</p><div class="paar">${feld('ausbau', 'Festgestellt am', K.datumIso(g.ausbau), { typ: 'date' })}</div>${auswahl('grund', 'Ausbaugrund', g.grund, K.ausbauGruende(typ))}${fotoFeld(g.fotos, 'fotos', 'Foto der Stelle', 2, rwm ? 'RWM' : '')}</section>` : ''}
  ${aus ? `<section class="block"><h2>Ausbau</h2><div class="paar">${rwm ? '' : feld('stand', 'Ausbaustand', g.stand, { modus: 'decimal', k: 'gross' })}${feld('ausbau', 'Ausbaudatum', K.datumIso(g.ausbau), { typ: 'date' })}</div><div id="standinfo">${standInfo(g, o)}</div>${rwm ? '' : auswahl('ohneStand', 'Stand nicht feststellbar?', g.ohneStand, K.OHNE_STAND, { leer: 'Stand ist eingetragen' })}${auswahl('grund', 'Ausbaugrund', g.grund, K.ausbauGruende(typ), { info: g.grundAuto ? 'Vom vorigen Gerät übernommen' : '' })}${fotoFeld(g.fotos, 'fotos', 'Foto altes Gerät mit Stand', 2, rwm ? 'RWM' : '')}</section>` : ''}
  ${aus && !rwm && K.hatStichtag(typ) ? `<section class="block"><h2>Stichtagswert altes Gerät</h2>${g.stichNein ? '' : `<div class="paar">${feld('stichWert', 'Wert am Stichtag', g.stichWert, { modus: 'decimal' })}${feld('stichDatum', 'Stichtag', K.datumIso(g.stichDatum), { typ: 'date' })}</div>`}<label class="haken"><input type="checkbox" data-f="stichNein" ${g.stichNein ? 'checked' : ''}> Nicht ablesbar</label></section>` : ''}
  ${!neuNur && s >= 4 ? `<section class="block"><h2>Dokumentation</h2>${s === 5 ? auswahl('warum', 'Warum nicht möglich?', g.warum, K.WARUM_NICHT) : ''}${g.art === 'bestand' && !rwm ? raumFeld('raum', { raum: g.raum ?? o.RAUM }) + (g.raum != null && g.raum !== o.RAUM ? raumGrund('raum', g) : '') : ''}${g.art === 'alt' ? feld('hinw', 'Aktueller Stand oder Hinweis', g.hinw) + (s === 4 ? wmzWahl(g, typ) : '') : ''}${fotoFeld(g.fotos, 'fotos', 'Foto', 2, rwm ? 'RWM' : '')}</section>` : ''}
  ${!neuNur && ein && g.zt ? `<section class="block"><h2>${g.wieder ? 'Wiedermontage' : 'Einbau neues Gerät'}</h2>${g.wieder ? wiederTeil(g.zt) : neuTeil(g.zt, typ, 'zt', rwm)}</section>` : ''}
  ${!neuNur && !rwm && s && s !== 3 && !g.fort && !g.leer && !(aus && K.hatStichtag(typ)) ? `<details class="block" ${g.stichWert ? 'open' : ''}><summary>Stichtagswert</summary><div class="paar">${feld('stichWert', 'Wert am Stichtag', g.stichWert, { modus: 'decimal' })}${feld('stichDatum', 'Stichtag', K.datumIso(g.stichDatum), { typ: 'date' })}</div></details>` : ''}
  ${typ === '100' && !neuNur && ein && !platz ? wahl('hkGleich', 'Heizkörper', g.hkGleich ? '1' : g.hk || g.hkNeu ? '0' : '', [[1, 'Unverändert'], [0, 'Neu oder geändert, Aufmaß erfassen']]) : ''}
  ${typ === '100' && (neuNur || (s === 2 && !g.fort) || s >= 4 || (ein && (platz || !g.hkGleich && (g.hk || g.hkNeu)))) ? hkTeil(g, neuNur || platz || g.hkNeu || (g.art === 'alt' && s === 4)) : ''}
  ${s || neuNur ? `<section class="block"><h2>Bemerkung</h2>${auswahl('code', 'Code', g.code, codes(rwm ? 'codeRm' : 'codeMe'), { leer: 'Kein Code' })}${feld('memo', 'Bemerkung', g.memo, { mehr: 1 })}${zko && o ? feld('antwort', 'Antwort an das Büro', g.antwort, { mehr: 1 }) + `<fieldset class="haken"><legend>Durchgeführt</legend>${Object.entries(rwm ? K.ZKO_ANTWORTEN_RWM : K.ZKO_AUFGABEN).map(([i, t]) => `<label><input type="checkbox" data-bit="${i}" ${(+g.antwortBits || 0) >> i & 1 ? 'checked' : ''}> ${esc(t)}</label>`).join('')}</fieldset>` : ''}</section>` : ''}
  <div id="pruef">${zeige ? pruefHtml(p) : ''}</div><button class="link rot" data-t="verwerfen">${g.art === 'bestand' ? 'Eingaben zu diesem Gerät verwerfen' : 'Gerät löschen'}</button></main>
  <footer class="lauf"><button class="b" id="fuss1"></button><button class="b zweit" id="fuss2" data-t="geraetFertig" ${s || neuNur ? '' : 'disabled'}></button></footer>`;
}
// ───────────────────────── Zug um Zug durch die Nutzeinheit ─────────────────────────
const laufListe = (a, nr) => K.laufweg((neListe(a).find(n => n.id === nr)?.geraete || []).filter(g => !vorErledigt(g)));
// Nächstes offenes Gerät in Laufrichtung, übersprungene kommen am Ende dran
function naechstes(a, nr, id) { const l = laufListe(a, nr), i = l.findIndex(x => x.id === id); return [...l.slice(i + 1), ...l.slice(0, Math.max(i, 0))].find(x => !eintrag(a, nr, x)?.ok) || null; }
const schritt = () => K.naechsterSchritt(lese(auftrag()), auftrag().erf, hier().ne, ger());
// Der untere Knopf führt immer zum nächsten fehlenden Punkt, erst danach zum nächsten Gerät. Die Knöpfe bleiben stehen, nur der Text wechselt.
function fuss() {
  const b = $('#fuss1'), z = $('#fuss2'), g = b && hier().s === 'geraet' && ger(); if (!g) return;
  const x = schritt(), mehr = g.art !== 'bestand' || !!naechstes(auftrag(), hier().ne, g.id);
  const t = x ? ['geraetWeiter', 'Weiter: ' + x.text] : g.art === 'bestand' ? mehr ? ['geraetNaechstes', 'Fertig, nächstes Gerät'] : ['geraetFertig', 'Fertig, zur Nutzeinheit'] : ['geraetNaechstes', 'Fertig, nächstes Gerät'];
  if (b.dataset.t !== t[0]) b.dataset.t = t[0]; if (b.textContent !== t[1]) b.textContent = t[1]; z.hidden = !x && !mehr; const u = x ? 'Was fehlt?' : 'Zur Liste'; if (z.textContent !== u) z.textContent = u;
}
// auto: nur hinblättern, nichts öffnen, was der Monteur nicht angetippt hat
function geheZu(x, auto) {
  if (!x) return $('#fuss1')?.focus({ preventScroll: true });
  if (x.art === 'pruef') return auto ? null : TUN.geraetFertig();
  if (x.art === 'scan') return auto === 'scan' || !auto ? TUN.scan({ dataset: { p: x.ziel }, still: !!auto }) : null;
  const el = x.art === 'foto' ? $(`[data-foto-neu="${x.ziel}"]`) : x.art === 'raum' ? $(`[data-raum="${x.ziel}"]`) : x.art === 'katalog' ? $(`.waehle[data-p="${x.ziel}"]`) : x.art === 'typ' ? $(`[data-t=typOk][data-p="${x.ziel}"]`) : $(`#app [data-f="${x.ziel}"]`);
  if (!el) return auto ? null : TUN.geraetFertig();
  for (let d = el.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
  const kasten = el.closest('.fneu,.f,.wahl,.erk') || el; kasten.scrollIntoView({ block: 'center' });
  document.querySelectorAll('.jetzt').forEach(y => y.classList.remove('jetzt')); kasten.classList.add('jetzt');
  if (x.art === 'foto' || x.art === 'katalog') { if (!auto) el.click(); } else if (x.art === 'raum') { if (!auto) el.focus(); } else if (el.tagName === 'SELECT') { if (!auto) { el.focus(); try { el.showPicker?.(); } catch { /* öffnet dann der Monteur */ } } } else if (el.type !== 'radio') el.focus({ preventScroll: true });
}
function geheStatt(s) { hinweisWeg(); Z.weg[Z.weg.length - 1] = s; male(); scrollTo(0, 0); }
function oeffneBestand(a, nr, o) { if (!eintrag(a, nr, o)) erfNe(a, nr).geraete.push({ art: 'bestand', id: o.id, typ: o.TYP, uid: uid(), status: '', code: '', memo: '', fotos: [] }); return { s: 'geraet', a: a.id, ne: nr, id: o.id }; }
// Geräteart in der offenen Maske wechseln, ohne sie zu verlassen
function artLeiste(g, a) {
  if (lese(a).typ.rwm) return ''; const l = [...ARTEN, ...(g.art === 'alt' ? [] : ['1500'])], kurz = { 100: 'HKV', 200: 'Wärme&shy;zähler', 500: 'Kälte&shy;zähler', 300: 'Warm&shy;wasser', 400: 'Kalt&shy;wasser', 1500: 'Rauch&shy;melder' };
  return `<div class="arten" role="group" aria-label="Geräteart">${l.map(t => `<button data-t="artWechsel" data-typ="${t}" class="${g.typ === t ? 'an' : ''}" aria-pressed="${g.typ === t}">${kurz[t]}</button>`).join('')}</div>`;
}
function standInfo(g, o) {
  const typ = o?.TYP || g.typ; if (!o?.ABL_STD || !['200', '500', '300', '400'].includes(typ) || !g.stand || K.stand(g.stand) === null) return '';
  const x = K.pruefeGeraet(lese(auftrag()), auftrag().erf, hier().ne, g).buero.find(y => y.art === 'stand'), v = (+K.stand(g.stand) - +o.ABL_STD).toLocaleString('de-DE', { maximumFractionDigits: 3 });
  return x ? `<div class="tipp warn"><b>Stand bitte noch einmal ablesen.</b> ${esc(x.text)}.</div>` : `<p class="mut">Verbrauch seit der letzten Ablesung: ${v} ${esc(o.UNIT || '')}</p>`;
}
const pruefHtml = p => (p.buero.length ? `<div class="tipp"><b>Geht zur Freigabe ins Büro</b><ul>${p.buero.map(x => `<li>${esc(x.text)}</li>`).join('')}</ul></div>` : '') + (p.fehler.length ? `<div class="tipp schlecht"><b>Noch zu ergänzen</b><ul>${p.fehler.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '') + (p.hinweise.length ? `<div class="tipp warn"><b>Bitte prüfen</b><ul>${p.hinweise.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '');

// ───────────────────────── Seite: Abschluss ─────────────────────────
const w0 = (a, n) => neWert(a, n).stat;
const hzrPruefe = (a, ids, teil) => { if (!G.dabei(lese(a), a.erf, ids, teil)) return { fehler: [], buero: [] }; const r = G.abschluss(lese(a), a.erf, HZR.vor(a)); return { fehler: r.fehler, buero: r.buero.map(x => ({ ne: '', ...x })) }; };
// ntWahl: Nutzeinheiten, die einen Nachtermin bekommen. Geprüft wird dann nur, was jetzt wirklich gesendet wird.
const ntTeile = (a, wahl) => K.teileFuerNachtermin({ ...lese(a), ne: neListe(a) }, a.erf, wahl);
function abschlussLage(a, ntWahl) {
  if (!a.rueck) trageEin(a.erf, Z.stamm?.geraete); if (ntWahl) a = { ...a, erf: ntTeile(a, ntWahl).jetzt };
  const d = lese(a), f = a.konflikt ? ['Auf einem anderen Handy wurde weitergearbeitet. Bitte zuerst im Auftrag wählen, welcher Stand gilt.'] : [], h = [], ne = neListe(a);
  for (const n of ne) {
    const e = a.erf.ne[n.id], w = neWert(a, n);
    for (const g of e?.geraete || []) { const name = 'NE ' + n.id + ', Gerät ' + nrText(g.nr || n.geraete.find(x => x.id === g.id)?.NR), p = K.pruefeGeraet(d, a.erf, n.id, g); if (!g.ok) f.push(name + ': ' + (p.fehler[0] || 'noch nicht als fertig bestätigt.')); else if (p.fehler.length) f.push(name + ': ' + p.fehler[0]); p.hinweise.forEach(x => h.push(name + ': ' + x)); }
    for (const o of e?.ohne || []) if (!o.ok) f.push('NE ' + n.id + ', Messstelle ' + o.nr + ': ' + (ohneFehlt(o)[0] ? 'Fehlt noch: ' + ohneFehlt(o).join(', ') : 'noch nicht übernommen') + '.');
    if (+w.stat === 1 || +w.stat === 3) K.pruefeNe(d, a.erf, n.id).fehler.forEach(x => f.push('NE ' + n.id + ': ' + x));
    if (a.teilFix && !w.stat) f.push('NE ' + n.id + ' ist noch offen.');
    if (e && (+w.stat === 1 || +w.stat === 3)) K.nutzerFehlt(n.id, w).forEach(x => f.push('NE ' + n.id + ': ' + x + ' fehlt.'));
  }
  if (!a.teilFix) for (const g of a.erf.gtw || []) { const p = K.pruefeGtw(d, a.erf, g); if (!g.ok || p.fehler.length) f.push('Gateway ' + (g.nr || 'ohne Nummer') + ': ' + (p.fehler[0] || 'noch nicht als fertig bestätigt.')); }
  // Beim Teilabschluss geht der Heizraum mit der Allgemeineinheit, sonst mit dem letzten Teil
  const hz = hzrPruefe(a, ne.filter(n => w0(a, n) > 0).map(n => n.id), !!a.teilFix || !!ntWahl || !!hier().teil); f.push(...hz.fehler);
  return { ne, fertig: ne.filter(n => neWert(a, n).stat > 0), offen: ne.filter(n => !neWert(a, n).stat), f, h, b: [...K.pruefeAuftrag(d, a.erf, null, !!a.teilFix), ...hz.buero] };
}
function seiteAbschluss() {
  const a = auftrag(), kann = NT.moeglich(a), teil = kann && hier().teil == null ? 'nt' : hier().teil, nt = teil === 'nt', l = abschlussLage(a, nt ? NT.stellen(a).map(x => x.ne) : null), d = lese(a), zahl = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, neu: 0 };
  Object.values(a.erf.ne).forEach(n => n.geraete.forEach(g => { if (g.art === 'neu' || g.art === 'rwm') zahl.neu++; else if (zahl[g.status] != null) zahl[g.status]++; }));
  const fehltNr = !Z.einst.monteurNr && !a.demo;
  return kopf('Auftrag abschließen', d.kopf.NR) + `<main><section class="block"><h2>Zusammenfassung</h2><dl class="zahlen"><dt>Nutzeinheiten fertig</dt><dd>${l.fertig.length} von ${l.ne.length}</dd>${Object.entries({ 1: 'Geräte getauscht', 2: 'Nur ausgebaut', 3: 'Nur eingebaut', 4: 'Nur erfasst', 5: 'Nicht möglich', neu: 'Zusätzlich eingebaut' }).filter(([k]) => zahl[k]).map(([k, t]) => `<dt>${t}</dt><dd>${zahl[k]}</dd>`).join('')}</dl></section>
  ${l.f.length ? `<div class="tipp schlecht"><b>Vor dem Abschluss ergänzen</b><ul>${l.f.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}${l.b.length ? `<div class="tipp"><b>Geht zuerst zur Freigabe ins Büro</b><ul>${l.b.map(x => `<li>${x.ne ? `NE ${esc(x.ne)}${x.nr ? ', ' + esc(x.nr) : ''}: ` : ''}${esc(x.text)}</li>`).join('')}</ul></div>` : ''}${l.h.length ? `<details class="tipp warn"><summary><b>${l.h.length === 1 ? '1 Hinweis' : l.h.length + ' Hinweise'}</b></summary><ul>${l.h.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}
  ${gtwOffen(a) && !teil ? '<div class="tipp warn"><b>Gateway noch nicht erfasst.</b> Es steht in der Materialliste. Wurde es eingebaut, bitte im Auftrag unter „Gateway“ eintragen.</div>' : ''}${gtwZahl(a) && teil ? '<div class="tipp">Das Gateway wird mit dem letzten Teil des Auftrags gesendet.</div>' : ''}
  ${l.offen.length && !nt ? `<div class="tipp warn"><b>${l.offen.length} Nutzeinheit${l.offen.length > 1 ? 'en' : ''} noch offen:</b> ${l.offen.slice(0, 12).map(n => esc(n.id)).join(', ')}${l.offen.length > 12 ? ' …' : ''}</div>` : ''}
  ${kann || l.offen.length && l.fertig.length ? wahl('teil', 'Wie geht es weiter?', nt ? 'nt' : teil ? 1 : 0, [...(kann ? [['nt', 'Nachtermin für das, was offen ist. Der Auftrag bleibt offen.']] : []), ...(l.offen.length && l.fertig.length || nt && NT.stellen(a).some(x => x.art === 'offen') && l.fertig.length ? [[1, 'Ich arbeite hier noch weiter. Nur Fertiges senden.']] : []), [0, 'Ganz abschließen, auch mit offenen Geräten']]) : ''}
  ${nt ? `<h2 class="schritt">Noch offen</h2>${NT.uebersicht(a)}` : ''}
  ${fehltNr ? `<div class="tipp schlecht"><b>Monteur-Nummer fehlt.</b> <button class="link" data-t="einst">Eintragen</button></div>` : ''}
  ${a.demo ? '<div class="tipp">Das ist ein Beispielauftrag. Er wird nicht gesendet, die Rücklauf-Datei können Sie ansehen und speichern.</div>' : !Z.ich ? '<div class="tipp">Ohne Anmeldung wird der Rücklauf als ZIP-Datei mit XML und Fotos gespeichert.</div>' : ''}</main>
  <footer>${nt ? `<button class="b" data-t="ntSuche" ${l.f.length || fehltNr ? 'disabled' : ''}>Weiter zum Nachtermin</button></footer>` : `<button class="b" data-t="senden" ${l.f.length || fehltNr ? 'disabled' : ''}>${Z.ich && !a.demo ? 'Abschließen und senden' : 'Abschließen'}</button></footer>`}`;
}

// ───────────────────────── Seite: Einstellungen ─────────────────────────
function seiteEinst() {
  const buero = ['verwalter', 'buero'].includes(Z.ich?.rolle);
  return kopf('Einstellungen') + `<main><section class="block"><h2>Anmeldung</h2>${Z.ich ? `<p><b>${esc(Z.ich.name)}</b></p><button class="b zweit sm" data-t="abmelden">Abmelden</button>` : S.verbunden() ? `${feld('email', 'E-Mail', '', { typ: 'email' })}${feld('pass', 'Passwort', '', { typ: 'password' })}<button class="b" data-t="anmelden">Anmelden</button><p class="mut">Dieselben Zugangsdaten wie in der Tourenplanung.</p>` : '<p>Keine Verbindung zur Tourenplanung eingerichtet. Aufträge können als XML-Datei geladen und als ZIP-Datei gespeichert werden.</p>'}</section>
  <section class="block"><h2>Monteur-Nummer in AbSys</h2>${buero && Z.ich.monteure?.length ? auswahl('monteurNr', 'Aufträge laden und melden für', Z.einst.monteurNr, Z.ich.monteure.map(m => [m.nr, m.name + ' (' + m.nr + ')'])) : Z.ich?.absys_nr ? `<p>${esc(Z.ich.absys_nr)} <span class="mut">(aus der Tourenplanung)</span></p>` : feld('monteurNr', 'Nummer', Z.einst.monteurNr, { modus: 'numeric', max: 6 })}</section>
  <section class="block"><h2>Stammdaten</h2>${Z.stamm ? `<p>Stand ${esc(Z.stamm.stand || 'unbekannt')}: ${Z.stamm.geraete.length} Gerätetypen, ${Z.stamm.raum.length} Räume.</p>` : '<p>Noch keine Stammdaten geladen.</p>'}<label class="b zweit datei">AbSys.XML laden<input type="file" accept=".xml,text/xml,application/xml" data-stamm></label><p class="mut">Übernommen werden nur Räume, Lagen, Codes und Gerätetypen. Passwörter und Lizenzdaten aus der Datei werden nicht gespeichert.${buero ? ' Als Büro geben Sie die Stammdaten damit für alle Monteure frei.' : ''}</p></section>
  <section class="block"><h2>Funk (Test)</h2><p class="mut">Zeigt, welche Geräte mit einem Funkempfänger zu hören sind. An den Aufträgen ändert sich nichts.</p><button class="b zweit" data-t="funk">Funk mithören</button><button class="b zweit" data-t="fkey">Funkschlüssel</button></section></main>`;
}

// ───────────────────────── Funk ─────────────────────────
// Gerätenummern aus allen Aufträgen auf dem Handy, alte und neue: Nummer → Auftrag und Nutzeinheit
function funkEigene() {
  const m = new Map(), dazu = (nr, wo) => { const f = nr && !K.istPlatzhalter(nr) && funkNr(String(nr).replace(/^A/i, '')); if (f && !m.has(f.nr)) m.set(f.nr, wo); };
  for (const a of Z.auftraege) { const d = lese(a), nr = d.kopf?.NR || a.id.replace(/^[A-Z]+-|_.*|\.XML$/g, ''); for (const [ne, e] of Object.entries(a.erf.ne || {})) for (const g of e.geraete || []) { dazu(g.nr, nr + ', NE ' + ne); dazu(g.zt?.nr, nr + ', NE ' + ne + ' (neu)'); } for (const n of d.ne) for (const g of n.geraete) dazu(g.NR, nr + ', NE ' + n.id); }
  return m;
}
const FUNK = baueFunk({ Z, esc, melde, gehe, kopf, male: () => male(), hier, eigene: funkEigene });
const HZR = baueHeizraum({ Z, esc, melde, gehe, kopf, hier, lese, auftrag, merke, neuMalen: () => neuMalen(), frage: (...x) => frage(...x), feld, auswahl, wahl, fotoFeld, marke, raumName, neWert, neListe, anlageNr, nachtermin: (a, nr, memo) => { const e = erfNe(a, nr); Object.assign(e, { datum: K.datumZeit(new Date()), stat: 2, code: e.code ?? '', memo: e.memo || memo }); } });
const OHNE = baueOhne({ esc, melde, gehe, kopf, hier, lese, auftrag, erfNe, merke, neuMalen: () => neuMalen(), zurueck: () => zurueck(), frage: (...x) => frage(...x), loescheFoto: f => DB.loescheFoto(f), feld, wahl, fotoFeld, raumFeld, raumName, marke, neWert, neListe, uid: () => uid(), zeit: () => K.datumZeit(new Date()), katalog: () => Z.stamm?.geraete });
const ABL = baueAblesung({ Z, esc, melde, gehe, kopf, male: () => male(), hier, lese, neListe, neWert, raumName, bund: FUNK.bund, oeffne: (a, ne, id, uid) => {
  // Zuerst die Nutzeinheit auf den Weg legen, dann das Gerät: „Zurück“ führt so in die Einheit
  hier().y = scrollY; gehe({ s: 'ne', a, ne }); if (auftrag().rueck) return;
  // Nur wenn die Einheit das Gerät schon anbietet, sonst fehlen dort noch Name oder Lage
  document.querySelector(id ? `[data-t=geraet][data-id="${CSS.escape(id)}"]` : `[data-t=geraetNeu][data-uid="${CSS.escape(uid)}"]`)?.click();
} });

// ───────────────────────── Zeichnen ─────────────────────────
const NT = baueNachtermin({ Z, esc, melde, gehe, zurueck: () => zurueck(), kopf, hier, lese, auftrag, merke, neuMalen: () => neuMalen(), feld, marke, raumName, neWert, neListe, abschliessen: w => schliesseAb(w),
  pruefe: async (a, wahl) => { const f = abschlussLage(a, wahl).f; if (!f.length && a.fotosOffen && await fotosHolen(a)) f.push('Es sind noch nicht alle Fotos aus der Sicherung auf diesem Handy. Bitte mit Netz noch einmal versuchen.'); return f; } });
const SEITEN = { ...NT.seiten, ...FUNK.seiten, ...ABL.seiten, ...HZR.seiten, ...OHNE.seiten, liste: seiteListe, auftrag: seiteAuftrag, ne: seiteNe, geraet: seiteGeraet, gtw: seiteGtw, artikel: seiteArtikel, abschluss: seiteAbschluss, einst: seiteEinst };
const bildUrl = new Map();
function male() {
  const h = hier();
  if (h.a && !auftrag()) { Z.weg = [{ s: 'liste' }]; }
  if (['geraet', 'gtw'].includes(hier().s) && !ger()) { Z.weg.pop(); }
  $('#app').innerHTML = SEITEN[hier().s](); $('#app').dataset.seite = hier().s; bilder(); fuss();
}
function neuMalen() { const y = scrollY, x = $('.tage')?.scrollLeft; male(); scrollTo(0, y); if (x && $('.tage')) $('.tage').scrollLeft = x; }
async function bilder(w = document) { for (const i of w.querySelectorAll('img[data-foto]')) { const f = i.dataset.foto; if (!bildUrl.has(f)) { const x = await DB.foto(f); if (x) bildUrl.set(f, URL.createObjectURL(x.blob)); } if (bildUrl.has(f)) i.src = bildUrl.get(f); else i.alt = 'Foto fehlt'; } }

const hol = (o, p) => p ? p.split('.').reduce((x, k) => x?.[k], o) : o;
function setz(o, p, v) { const t = p.split('.'), l = t.pop(); let x = o; for (const k of t) x = (x[k] ||= {}); x[l] = v; }

function neuesZt(o, rwm) { const b = { nr: '', einbau: jetztDatum(), raum: o.RAUM || '', zi: o.ZI || '', fotos: [], barcode: '' }; return rwm ? { ...b, name: o.DESC || '', artNr: o.ART_NR || '', lz: '10', bis: String(new Date().getFullYear() + 10), key: '' } : { ...b, stand: '0.000', ejahr: String(new Date().getFullYear()), ...geraetAls(o) }; }
// Vorausgewählter Artikel der Liegenschaft: fest eingestellt, aus dem Auftrag oder zuletzt verbaut
function geraetAls(o, w = 'ein') { const g = artikel(auftrag(), o.TYP, w).find(x => x.std && !(o.id && x.g.als))?.g; return { ...(g ? { key: g.key, name: g.n, herst: g.h } : { key: '', name: '', herst: '' }), ...(w === 'ein' ? { abwGrund: artGrund(o.TYP, w, g?.key) } : {}) }; }
const geplant = (a, typ) => lese(a).material.filter(m => m.ZE_KEY).map(m => katalog().find(g => g.key === m.ZE_KEY && g.typ === typ)).filter(Boolean);

// Split-Zähler am Namen erkennen; der Monteur kann es ändern
function splitVor(z, typ) { if (!z || typ !== '200' && typ !== '500') return; if (G.istSplit(z.name)) { if (!+(z.bauart || 0)) { z.bauart = '2'; z.splitAuto = true; } } else if (z.splitAuto) { z.bauart = ''; delete z.splitAuto; } }
function geaendert(g) { queueMicrotask(fuss); g.ok = false; splitVor(g, g.typ); splitVor(g.zt, g.typ); const a = auftrag(), e = a.erf.ne[hier().ne]; if (e && +e.stat === 1) e.stat = 0; merke(a); }

document.addEventListener('input', ev => {
  const t = ev.target;
  if (t.dataset.suche != null) { Z.suche = t.value; const d = document.createElement('div'); d.innerHTML = seiteListe(); $('#treffer').innerHTML = $('#treffer', d).innerHTML; return; }
  if (t.dataset.nesuche != null) { hier().q = t.value; const d = document.createElement('div'); d.innerHTML = seiteAuftrag(); $('#treffer').innerHTML = $('#treffer', d).innerHTML; return; }
  if (t.dataset.katsuche != null) { katalogListe(t.value); return; }
  if (t.dataset.raum != null) return raumListe(t);
  if (t.dataset.f && ['text', 'tel', 'textarea', 'password', 'email'].includes(t.type)) uebernimm(t);
});
document.addEventListener('change', ev => {
  const t = ev.target;
  if (t.dataset.xml != null) return ladeDateien([...t.files]);
  if (t.dataset.stamm != null) return ladeStamm(t.files[0]);
  if (t.dataset.fotoNeu) return nimmFoto(t.dataset.fotoNeu, t.dataset.art, t.files[0]);
  if (t.dataset.bit) { const g = ger(), b = 1 << +t.dataset.bit; g.antwortBits = t.checked ? (+g.antwortBits || 0) | b : (+g.antwortBits || 0) & ~b; return geaendert(g); }
  if (t.dataset.f) uebernimm(t, true);
});
function uebernimm(t, fertig) {
  const s = hier().s, f = t.dataset.f; let v = t.type === 'checkbox' ? (t.checked ? '1' : '') : t.value;
  if (t.type === 'date') v = K.isoDatum(v);
  if (s === 'einst') { if (f === 'monteurNr') { Z.einst.monteurNr = v.replace(/\D/g, ''); DB.setzeWert('einst', Z.einst); if (fertig && Z.ich) holen(); } return; }
  if (s === 'abschluss') { hier().teil = v === 'nt' ? 'nt' : v === '1'; return neuMalen(); }
  const a = auftrag();
  if (s === 'auftrag') { a.erf.memo = v; return merke(a); }
  if (s === 'ne') { const e = erfNe(a, hier().ne); e[f] = v; e.datum = K.datumZeit(new Date()); e.stat ??= 0; e.code ??= ''; e.memo ??= ''; return merke(a); }
  if (s === 'hzr') return HZR.eingabe(f, v, fertig, ['text', 'tel', 'textarea'].includes(t.type));
  if (s === 'ntsuche' || s === 'ntpruefe') return NT.eingabe(f, v);
  if (s === 'ohne') return OHNE.eingabe(f, v, fertig, t.type === 'text');
  if (s === 'gtw') {
    const g = ger();
    if (f === 'nr') { v = v.replace(/[\s:-]/g, '').toUpperCase(); if (g.barcode && K.barcodeGtw(g.barcode)?.nr !== v) g.barcode = ''; const w = $('[data-tipp=""]'); w.hidden = !v || !!g.barcode; }
    if (f === 'ohneDatum') { v = v === '1'; if (v) g.einbau = ''; }
    g[f] = v; geaendert(g); if (fertig && f === 'ohneDatum') neuMalen(); else if (fertig && hier().geprueft) $('#pruef').innerHTML = pruefHtml(K.pruefeGtw(lese(a), a.erf, g));
    return;
  }
  if (s !== 'geraet') return;
  const g = ger(), o = origin(), rwm = istRwm(g, o);
  if (f === 'ohneDatum') { g.ohneDatum = v === '1'; if (g.ohneDatum) g.einbau = ''; geaendert(g); return neuMalen(); }
  if (f === 'hkGleich') { g.hkGleich = v === '1'; g.hkNeu = v === '0'; geaendert(g); return neuMalen(); }
  if (f === 'hk.gw') { g.hk ||= {}; g.hk.gFrei = v === 'frei'; g.hk.g = v === 'frei' ? '' : v; g.hk.ahkv ||= '1'; g.hk.zeit = Date.now(); geaendert(g); return neuMalen(); }
  if (/^hk\.(lang|hoch|tief|g|h|i)$/.test(f)) { const n = K.hkMass(g.hk?.grp, f.slice(3), v); if (n !== null) { if (fertig) v = n; } if (fertig) t.value = v; }
  if (f === 'hk.art' && fertig) { v = K.hkArt(g.hk?.grp, v); t.value = v; }
  // In einer anderen Gruppe bedeuten Art, Zusatzfelder und Formmerkmale etwas anderes
  if (f === 'hk.grp' && g.hk?.grp && g.hk.grp !== v) Object.assign(g.hk, { art: '', g: '', h: '', i: '', fm: '', gFrei: false });
  if (f === 'nrFalsch') { g.nrFalsch = v === '1'; if (!g.nrFalsch) g.nrIst = ''; geaendert(g); return neuMalen(); }
  if (f === 'nrIst') v = v.trim().toUpperCase();
  if (f === 'status') { const w = v === 'W', fo = v === 'F', le = v === 'N'; if (w || le) v = '1'; if (le !== !!g.leer) { g.leer = le; g.grund = le ? 'Modernisierung' : ''; if (le) Object.assign(g, { stand: '', ohneStand: '', stichWert: '', stichDatum: '', stichNein: false, nrFalsch: false, nrIst: '' }); } if (fo) v = '2'; if (fo !== !!g.fort) { g.fort = fo; g.grund = ''; if (fo) { Object.assign(g, { stand: '', ohneStand: '', stichWert: '', stichDatum: '', stichNein: false, nrFalsch: false, nrIst: '' }); if ((o?.TYP || g.typ) === '100') g.grund = 'Heizkörpertausch ohne Altgerät'; } } if (w !== !!g.wieder) { g.zt = null; g.wieder = w; } }
  if (/(^|\.)nr$/.test(f)) { v = v.trim() ? K.geraeteNr(v, rwm) : ''; const p = f.slice(0, -2) + 'barcode', alt = hol(g, p); if (alt && K.geraeteNr(K.barcode(alt)?.nr || '', rwm) !== v) setz(g, p, ''); const w = $(`[data-tipp="${f.slice(0, -2)}"]`); if (w) w.hidden = !v || !!hol(g, p); }
  if (/(^|\.)(stand|stichWert)$/.test(f)) { const n = K.stand(v); if (n !== null) v = n; if (fertig) t.value = v; }
  if (f.startsWith('fm.')) setz(g, 'hk.fm', fmText({ ...fmLesen(g.hk?.fm), [f.slice(3)]: v }));
  else setz(g, f, v);
  if (/^(hk|fm)\./.test(f)) { g.hk.ahkv ||= '1'; g.hk.zeit = Date.now(); }
  if (/^hk\.(art|lang|hoch|tief|g|h|i)$/.test(f) && $('#bib')) { $('#bib').innerHTML = bibTeil(g.hk); if (f === 'hk.art') $('#arttext').textContent = K.artText(g.hk.grp, g.hk.art); }
  if (f === 'status') {
    if (+v === 1 || +v === 2) { g.ausbau ||= jetztDatum(); if (!g.grund && !g.fort && !g.leer && !g.wieder) { g.grund = K.letzterGrund(lese(a), a.erf, hier().ne, String(o?.TYP || g.typ)); g.grundAuto = !!g.grund; } if (g.wieder || g.fort || g.leer) g.grundAuto = false; }
    if (g.wieder && !g.zt) { g.grund ||= (o?.TYP || g.typ) === '100' ? 'Heizkörpertausch mit Altgerät' : ''; g.zt = { nr: K.ohneA(o?.NR || g.nr), raum: o?.RAUM || g.raum || '', zi: o?.ZI || '', einbau: jetztDatum(), stand: g.stand || '', standAuto: true, name: o ? o.HERSTZ || o.DESCM || '' : g.name, herst: o ? o.HERSTH || o.HNAME || '' : g.herst, key: o ? o.RECIDZ || '' : g.key, ejahr: o ? o.EJAHR : g.ejahr, hzww: o?.WMZ_HZWW, bauart: o?.BAUART, fotos: [], barcode: '' }; }
    if ((+v === 1 || +v === 3) && !g.zt) g.zt = neuesZt(o || { TYP: g.typ, RAUM: g.raum }, rwm);
  }
  if (f === 'grund') g.grundAuto = false;
  if (f === 'typ') stelleArt(g, v);
  if (g.wieder && g.zt) { if (f === 'zt.stand') g.zt.standAuto = false; if (f === 'stand' && g.zt.standAuto) { g.zt.stand = v; const x = $('[data-f="zt.stand"]'); if (x) x.value = v; } if (f === 'nr') g.zt.nr = K.ohneA(v); for (const k of ['ejahr', 'name', 'herst', 'key']) if (g.art === 'alt') g.zt[k] = g[k]; }
  if (f === 'stichWert' && v && !g.stichDatum) { g.stichDatum = letzterStichtag(a); const x = $('[data-f="stichDatum"]'); if (x) x.value = K.datumIso(g.stichDatum); }
  if (f === 'stichNein') g.stichNein = v === '1';
  if (g.hk && !g.hk.grp && !['art', 'lang', 'hoch', 'tief', 'g', 'h', 'i', 'j', 'l', 'fm', 'bem', 'cmid', 'modell'].some(k => g.hk[k]) && !g.hk.gFrei && !(g.hk.fotos || []).length) delete g.hk;
  if (f === 'zt.einbau' && +g.status === 1) g.ausbau = v;
  geaendert(g); if ((f === 'stand' || f === 'ohneStand') && $('#standinfo')) $('#standinfo').innerHTML = standInfo(g, o);
  if (fertig && (['status', 'typ', 'hk.grp', 'zt.einbau', 'stichNein'].includes(f) || f === 'hk.art' && g.hk?.grp === '7')) { neuMalen(); if (f === 'status') geheZu(schritt(), true); }
  else if (fertig && hier().geprueft) $('#pruef').innerHTML = pruefHtml(K.pruefeGeraet(lese(a), a.erf, hier().ne, g));
}

// Andere Geräteart: Gerätetyp und Aufmaß der bisherigen Art gelten nicht mehr
function stelleArt(g, typ) {
  g.typ = typ; g.styp = K.stypVon(typ); if (g.grund && !K.ausbauGruende(typ).includes(g.grund)) { g.grund = ''; g.grundAuto = false; } const vorschlag = w => ({ ...geraetAls({ TYP: typ }, w), typErkannt: false, auswahl: null });
  Object.assign(g, vorschlag(g.art === 'neu' ? 'ein' : 'aus')); if (g.zt) Object.assign(g.zt, vorschlag());
  if (typ !== '100') { delete g.hk; delete g.hkGleich; delete g.hkNeu; }
}

// ───────────────────────── Raum: tippen und Vorschlag antippen ─────────────────────────
let raumTippt = false;
function raumListe(i) {
  const q = i.value.trim(), g = ger(), jetzt = raumText(hol(g, i.dataset.raum)), oben = raeumeHier(), such = !q || i.value === jetzt ? '' : q, alle = K.sucheRaum(Z.stamm?.raum || [], such), l = such ? alle : [...oben, ...alle.filter(r => !oben.some(o => o[0] === r[0])), ...(Z.stamm?.raum || []).filter(r => r[0] === '?')];
  const v = i.closest('.raum').querySelector('.vor'); v.hidden = false; i.setAttribute('aria-expanded', 'true');
  v.innerHTML = l.map(([c, t], n) => `${!such && oben.length && n === 0 ? '<small>In dieser Nutzeinheit</small>' : ''}${!such && oben.length && n === oben.length ? '<small>Alle Räume</small>' : ''}<button type="button" data-t="raumWahl" data-p="${i.dataset.raum}" data-c="${esc(c)}">${esc(t || c)} <i>${esc(c)}</i></button>`).join('') || '<p class="mut">Kein Raum gefunden.</p>';
}
function setzeRaum(pfad, c) {
  const g = ger(), alt = hol(g, pfad); if (alt === c) return neuMalen();
  setz(g, pfad, c); if (c !== '?') setz(g, pfad.replace(/raum$/, 'raumGrund'), '');
  // Das neue Gerät kommt fast immer in denselben Raum
  if (pfad === 'raum' && g.zt && (!g.zt.raum || g.zt.raum === alt)) g.zt.raum = c;
  geaendert(g); neuMalen();
}
// Eingabetaste führt zum nächsten fehlenden Punkt
document.addEventListener('keydown', ev => { const i = ev.target; if (ev.key !== 'Enter' || hier().s !== 'geraet' || !i.matches?.('#app input[data-f]')) return; ev.preventDefault(); i.blur(); const x = schritt(); if (x && x.art !== 'pruef' && x.ziel !== i.dataset.f) geheZu(x, true); });
document.addEventListener('focusin', ev => { const i = ev.target; if (i.dataset?.raum == null) return; i.select(); raumListe(i); });
document.addEventListener('pointerdown', ev => { raumTippt = !!ev.target.closest?.('.vor'); });
document.addEventListener('keydown', ev => { const i = ev.target; if (i.dataset?.raum == null || ev.key !== 'Enter') return; ev.preventDefault(); const b = i.closest('.raum').querySelector('.vor button'); if (b) { raumTippt = true; i.blur(); raumTippt = false; setzeRaum(i.dataset.raum, b.dataset.c); } });
document.addEventListener('focusout', ev => {
  const i = ev.target; if (i.dataset?.raum == null || raumTippt) return;
  const pfad = i.dataset.raum, g = ger(), q = i.value.trim(), alt = hol(g, pfad) || ''; i.closest('.raum').querySelector('.vor').hidden = true; i.setAttribute('aria-expanded', 'false');
  if (!g || i.value === raumText(hol(g, pfad)) || (!alt && !q)) return;
  // Eindeutig Getipptes übernehmen, sonst bleibt der bisherige Raum stehen
  const l = K.sucheRaum(Z.stamm?.raum || [], q), genau = l.filter(r => [r[0], r[1]].some(x => x.toLowerCase() === q.toLowerCase())), c = !q ? '' : (genau[0] || (l.length === 1 ? l[0] : null))?.[0];
  if (c == null) { i.value = raumText(alt); melde(l.length ? 'Bitte den Raum aus den Vorschlägen antippen.' : 'Diesen Raum gibt es in AbSys nicht.', 'schlecht'); return; }
  setz(g, pfad, c); if (pfad === 'raum' && g.zt && (!g.zt.raum || g.zt.raum === alt)) g.zt.raum = c; i.value = raumText(c); geaendert(g);
  if (c === '?' || alt === '?') setTimeout(neuMalen);
});

// Letzter vergangener Stichtag der Anlage, sonst 31.12.
function letzterStichtag(a) { const m = /^(\d\d)\.(\d\d)/.exec(lese(a).anlage.AL_STICHTAG || '') || [0, '31', '12'], j = new Date().getFullYear(), d = new Date(j, +m[2] - 1, +m[1]); return K.datum(d < new Date() ? d : new Date(j - 1, +m[2] - 1, +m[1])); }

// ───────────────────────── Fotos ─────────────────────────
let letzteZeit = 0;
async function nimmFoto(pfad, art, datei) {
  if (!datei) return;
  const a = auftrag(), g = ger();
  try {
    const bild = await createImageBitmap(datei, { imageOrientation: 'from-image' }), k = Math.min(1, 1600 / Math.max(bild.width, bild.height)), c = document.createElement('canvas');
    c.width = Math.round(bild.width * k); c.height = Math.round(bild.height * k); const kx = c.getContext('2d'); kx.drawImage(bild, 0, 0, c.width, c.height); bild.close?.(); const urteil = K.pruefeFoto(kx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
    const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.82));
    if (!blob) throw new Error('Bild konnte nicht umgewandelt werden');
    letzteZeit = Math.max(Date.now(), letzteZeit + 1);
    const f = K.fotoName(lese(a).datei, art, letzteZeit);
    await DB.speichereFoto({ f, auftrag: a.id, blob });
    const l = hol(g, pfad) || []; setz(g, pfad, [...l.filter(x => x?.f), { f, d: K.datumZeit(new Date()) }]);
    if (pfad === 'hk.fotos' && !g.hk.ahkv) g.hk.ahkv = '1';
    geaendert(g); await merke(a, true); neuMalen(); const erstes = hol(g, pfad).length === 1, weiter = () => { if (hier().s === 'geraet' && erstes) geheZu(schritt(), 'scan'); };
    if (urteil.unscharf || urteil.dunkel) {
      blatt(`<h2>Foto ist ${urteil.dunkel ? 'zu dunkel' : 'unscharf'}</h2><img class="gross" data-foto="${esc(f)}" alt="Aufgenommenes Foto"><p>Sind Nummer und Stand gut lesbar?</p><div class="reihe zwei"><button class="b" data-t="fotoNochmal" data-p="${esc(pfad)}" data-name="${esc(f)}">Neu aufnehmen</button><button class="b zweit" data-t="ja">Lesbar, verwenden</button></div>`); bilder($('#blatt')); frage.f = weiter;
    } else weiter();
  } catch (e) { melde('Foto nicht gespeichert: ' + (e?.name === 'QuotaExceededError' ? 'Speicher voll.' : e?.message || e), 'schlecht'); }
}

// ───────────────────────── Gerätekatalog ─────────────────────────
let kat = null;
function katBlatt() { blatt(`<div class="bk"><h2>${esc(artName(kat.typ))}</h2><button class="link" data-t="blattZu">Schließen</button></div><input class="suche" data-katsuche placeholder="${kat.typ === '1500' ? 'z. B. Sontex oder Fremd' : kat.typ === '3000' ? 'z. B. Qundis' : kat.typ === '100' ? 'z. B. Qundis' : 'z. B. Qundis 80'}" autocomplete="off"><div id="katl"></div>`); katalogListe(); $('[data-katsuche]').focus(); }
function katalogListe(q = '') {
  // Nur die eingestellte Geräteart. Andere Arten erst auf ausdrücklichen Wunsch (kat.alle)
  const frei = kat.frei, alle = K.sucheGeraete(K.imAngebot(katalog(), frei || kat.anlage || !origin()), q, t => t === kat.typ || frei && kat.alle && K.istFreieArt(t)), hier = alle.filter(g => g.typ === kat.typ), weg = new Set();
  const zeile = g => `<button class="kz" data-t="katWahl" data-typ="${g.typ}" data-key="${esc(g.key)}"><b>${esc(g.n)}</b><small>${esc([g.typ !== kat.typ && K.GERAETE[K.stypVon(g.typ)]?.name, g.h, g.funk && 'Funk'].filter(Boolean).join(' · '))}</small></button>`;
  const gr = (t, l) => { l = l.filter(g => g && !weg.has(g.key)); l.forEach(g => weg.add(g.key)); return l.length ? `<h3>${esc(t)}</h3>${l.map(zeile).join('')}` : ''; }, da = k => alle.find(g => g.key === k), art = t => K.GERAETE[K.stypVon(t)]?.name || 'Alle';
  const plan = kat.anlage || kat.w !== 'ein' ? [] : alle.filter(g => lese(auftrag()).material.some(m => m.ZE_KEY === g.key)), lieg = K.istFreieArt(kat.typ) ? artikel(auftrag(), kat.typ, kat.w).map(x => da(x.g.key)) : [];
  $('#katl').innerHTML = gr('Passt zum Barcode', kat.vor.map(da)) + gr('Im Auftrag geplant', plan.filter(g => q.trim() || g.typ === kat.typ)) + gr('Artikel dieser Liegenschaft', lieg) + gr('Zuletzt verwendet', Z.zuletzt.map(da).filter(g => g && (q.trim() || g.typ === kat.typ)).slice(0, 5)) + gr(art(kat.typ), hier) + gr('Im Auftrag geplant, andere Geräteart', plan)
    + (q.trim() ? Object.values(K.GERAETE).filter(x => x.typ !== kat.typ).map(x => gr(x.name, alle.filter(g => g.typ === x.typ))).join('') : '') || '<p class="leer">Kein Gerätetyp gefunden.</p>';
  if (frei && q.trim() && !kat.alle) $('#katl').insertAdjacentHTML('beforeend', `<button class="link" data-t="katAlle">Auch in anderen Gerätearten suchen</button>`);
}

// ───────────────────────── Laden und Senden ─────────────────────────
function nimmAuftrag(xml, datei, mehr = {}) {
  const d = K.leseAuftrag(xml, datei);
  if (d.typ.gesperrt) throw new Error(d.typ.name + ' wird noch nicht unterstützt. Bitte weiter in der AbSys-App bearbeiten.');
  if (!K.dateiErlaubt(d.datei)) throw new Error('Unerwarteter Dateiname: ' + d.datei);
  const id = d.datei, alt = Z.auftraege.find(a => a.id === id);
  if (alt && alt.xml === xml && !mehr.ersetzen) { if (mehr.serverId && !alt.rueck) alt.serverId = mehr.serverId; return 'vorhanden'; }
  // Solange ein (Teil-)Rücklauf noch auf Versand wartet, kennt der Server den Reststand nicht
  if (!mehr.ersetzen && Z.auftraege.some(a => a.datei === d.datei && a.rueck?.status === 'wartet' && !a.demo)) return 'vorhanden';
  if (alt && (alt.rueck ? alt.rueck.status !== 'gesendet' : angefangen(alt)) && !mehr.ersetzen) { if (mehr.serverId) alt.serverId = mehr.serverId; return 'vorhanden'; }
  if (alt?.rueck && !mehr.ersetzen && (alt.serverId === mehr.serverId || alt.xml === xml)) return 'vorhanden';
  const a = { id, datei: d.datei, xml, erf: K.leer(), serverId: mehr.serverId ?? null, rest: !!mehr.rest, demo: !!mehr.demo };
  Z.auftraege = [...Z.auftraege.filter(x => x.id !== id), a]; merke(a, true); return 'neu';
}
async function ladeDateien(l) {
  let neu = 0; const fehler = [];
  for (const f of l) try { const r = nimmAuftrag(await f.text(), f.name); if (r === 'neu') neu++; else fehler.push(f.name + ' ist schon auf dem Gerät.'); } catch (e) { fehler.push(f.name + ': ' + e.message); }
  male(); melde(fehler.length ? fehler.join(' ') : neu === 1 ? 'Auftrag geladen.' : neu + ' Aufträge geladen.', fehler.length ? 'schlecht' : 'gut');
}
async function ladeStamm(f) {
  if (!f) return;
  try { Z.stamm = K.leseStammdaten(await f.text()); await DB.setzeWert('stamm', Z.stamm); if (['verwalter', 'buero'].includes(Z.ich?.rolle)) await S.setzeStammdaten(Z.stamm); melde(Z.stamm.geraete.length + ' Gerätetypen geladen.', 'gut'); } catch (e) { melde(e.message, 'schlecht'); }
  neuMalen();
}
async function holen(leise) {
  if (Z.laedt) return;
  if (!S.verbunden() || !(await S.sitzung().catch(() => null))) { if (!leise) { if (navigator.onLine) { Z.ich = null; FUNK.wirf(); } melde('Bitte zuerst anmelden.', 'schlecht'); gehe({ s: 'einst' }); } return; }
  Z.laedt = true; if (hier().s === 'liste') male();
  try {
    Z.ich = await S.ich().catch(async e => { if (/freigegeben/.test(e.message)) await FUNK.wirf(); throw e; }); await DB.setzeWert('ich', Z.ich);
    if (Z.ich.rolle === 'monteur' && Z.ich.absys_nr) { Z.einst.monteurNr = String(Z.ich.absys_nr); await DB.setzeWert('einst', Z.einst); }
    else if (!Z.einst.monteurNr && Z.ich.absys_nr) { Z.einst.monteurNr = String(Z.ich.absys_nr); await DB.setzeWert('einst', Z.einst); }
    const st = await S.stammdaten(); if (st?.geraete?.length) { Z.stamm = st; await DB.setzeWert('stamm', st); }
    if (istBuero()) Z.wartend = await S.wartend().catch(() => null);
    // Ohne Bibliothek geht alles andere trotzdem
    await S.heizkoerper().then(async x => { if (x?.mass) { Z.hkBib = x; await DB.setzeWert('hkBib', x); } }).catch(() => {});
    await sendeWartende();
    let neu = 0, wieder = false; const probleme = [];
    if (Z.einst.monteurNr) {
      for (const x of await S.rueckstand(Z.einst.monteurNr) || []) { const a = Z.auftraege.find(y => y.rueck?.datei === x.datei && y.rueck.status === 'gesendet'); if (a) { if (x.status === 'zurueck') await holeZurueck(a, x.notiz); else if (a.rueck.server !== x.status) { a.rueck.server = x.status; await merke(a, true); } } }
      const l = await S.auftraege(Z.einst.monteurNr) || [];
      for (const x of l) try { if (nimmAuftrag(x.inhalt, x.datei, { serverId: x.id, rest: x.rest }) === 'neu') neu++; } catch (e) { probleme.push(x.datei + ': ' + e.message); }
      // Im Büro zurückgezogene, noch unberührte Aufträge verschwinden vom Gerät
      const da = new Set(l.map(x => x.id));
      for (const a of [...Z.auftraege]) if (a.serverId && !a.rueck && !Z.auftraege.some(x => x.datei === a.datei && x.rueck?.status === 'wartet') && !angefangen(a) && !da.has(a.serverId)) { Z.auftraege = Z.auftraege.filter(x => x !== a); await DB.loescheAuftrag(a.id); }
      // Sicherung und Artikel dürfen das Laden der Aufträge nicht aufhalten
      const zurueckgeholt = await sicherungAbgleich().catch(() => 0); if (zurueckgeholt) wieder = true; sichereAlle();
      await artAbgleich().catch(() => {});
      await gruppenHolen().catch(() => {});
      await NT.abgleich().catch(() => {});
      await FUNK.auffrischen().catch(() => {});
    }
    if (probleme.length) melde(probleme.join(' '), 'schlecht'); else if (wieder) melde('Angefangene Arbeit aus der Sicherung geladen.', 'gut'); else if (!leise) melde(neu ? neu + (neu === 1 ? ' neuer Auftrag.' : ' neue Aufträge.') : 'Alles aktuell.', 'gut');
  } catch (e) { if (!leise) melde(e.message, 'schlecht'); }
  Z.laedt = false; if (['liste', 'einst'].includes(hier().s)) neuMalen();
}
// Nutzergruppen der eigenen Liegenschaften, bleiben für die Arbeit ohne Netz auf dem Gerät
async function gruppenHolen() {
  const anl = [...new Set(Z.auftraege.filter(a => !a.demo && !a.rueck && anlageNr(a) !== a.id).map(anlageNr))]; if (!anl.length) return; const x = await S.gruppen(anl); if (!Array.isArray(x?.gruppen)) return;
  const l = Object.fromEntries(anl.map(n => [n, { ...(x.heizung.find(h => h.a === n) || {}), gruppen: x.gruppen.filter(g => g.a === n) }])); Z.gruppen = { ...Z.gruppen, ...l, '': { hzt: x.hzt || '' } }; await DB.setzeWert('gruppen', Z.gruppen); if (hier().s === 'auftrag') neuMalen();
}
async function schliesseAb(ntWahl) {
  const a = auftrag(), l = abschlussLage(a, ntWahl); if (l.f.length) return neuMalen();
  if (a.fotosOffen) { const n = await fotosHolen(a); if (n) throw new Error((n === 1 ? '1 Foto' : n + ' Fotos') + ' aus der Sicherung sind noch nicht auf diesem Handy. Bitte mit Netz noch einmal versuchen.'); }
  const nt = ntWahl && ntTeile(a, ntWahl), ganz = a.erf, jetzt = new Date();
  // Nichts Fertiges dabei: es gibt noch keinen Rückläufer, nur die Nutzeinheiten gehen auf „offen“
  if (nt && !l.fertig.length) { a.erf = { ...nt.rest, memo: ganz.memo, ...(ganz.hzr && { hzr: ganz.hzr }) }; await merke(a, true); Z.weg = [{ s: 'liste' }, { s: 'auftrag', a: a.id }]; male(); return scrollTo(0, 0); }
  const teil = !!nt || !a.teilFix && !!hier().teil && l.offen.length > 0 && l.fertig.length > 0, fertigIds = l.fertig.map(n => n.id); if (nt) a.erf = nt.jetzt;
  try { return await schliesseTeil(a, l, teil, nt, ganz, fertigIds, jetzt); } catch (e) { if (nt && a.erf === nt.jetzt) a.erf = ganz; throw e; }
}
async function schliesseTeil(a, l, teil, nt, ganz, fertigIds, jetzt) {
  const r = K.erzeugeRuecklauf(a.xml, a.erf, { mitaNr: Z.einst.monteurNr || (a.demo ? '99' : ''), jetzt, datei: a.datei, teil: teil || !!a.teilFix });
  const ids = teil ? fertigIds : Object.keys(a.erf.ne), erfTeil = { memo: a.erf.memo, ne: Object.fromEntries(ids.filter(n => a.erf.ne[n]).map(n => [n, structuredClone(a.erf.ne[n])])), gtw: teil || a.teilFix ? [] : structuredClone(a.erf.gtw || []) };
  const mitHzr = G.dabei(lese(a), a.erf, ids, teil || !!a.teilFix) && !!a.erf.hzr && !a.erf.hzr.weg, vor = HZR.vor(a); if (mitHzr) { erfTeil.hzr = structuredClone(G.fest(lese(a), a.erf, vor)); if (['2', '9'].includes(lese(a).kopf.TYP) && G.hztFrei(Z.gruppen['']?.hzt, erfTeil.hzr.anlage)) r.xml = G.setzeHzt(r.xml, G.hztFelder(lese(a), a.erf, vor)); }
  const unterschriften = []; for (const n of ids) { const x = a.erf.ne[n]?.sig; if (x?.f && await DB.foto(x.f)) unterschriften.push({ ne: n, name: x.name, d: x.d, f: x.f }); }
  const rueck = { ...r, fotos: K.fotosImXml(r.xml).filter(f => f.startsWith(K.basisName(a.datei) + '-')), teil: teil || !!a.teilFix, erf: erfTeil, pruefung: [...K.pruefeAuftrag(lese(a), a.erf, ids, teil || !!a.teilFix), ...hzrPruefe(a, ids, teil || !!a.teilFix).buero], unterschriften, zeit: +jetzt, status: 'wartet', mitaNr: Z.einst.monteurNr, serverId: a.serverId, gesichert: a.sich?.hoch || [] };
  // Fotos aus einem früheren Durchgang liegen nicht auf diesem Gerät und müssen auch nicht erneut übertragen werden
  const da = []; for (const f of rueck.fotos) if (await DB.foto(f)) da.push(f); rueck.fotos = da;
  // Heizraumfotos, die nicht in der AbSys-Datei stehen, bleiben wie Unterschriften nur in unserem System
  if (mitHzr) for (const x of [...(erfTeil.hzr.fotos || []), ...(erfTeil.hzr.tuer || [])]) if (x?.f && !da.includes(x.f) && await DB.foto(x.f)) unterschriften.push({ ne: '', name: 'Heizraum', d: x.d, f: x.f });
  for (const n of Object.values(erfTeil.ne)) for (const x of (n.ohne || []).flatMap(o => o.fotos)) if (x?.f && !da.includes(x.f) && await DB.foto(x.f)) unterschriften.push({ ne: '', name: 'Messstelle ohne Zähler', d: x.d, f: x.f });
  if (teil) {
    const rest = K.restAuftrag(a.xml, a.erf, nt?.zurueck); rueck.rest = rest.xml;
    const erf = K.leer(); erf.gtw = a.erf.gtw || []; if (mitHzr) erf.hzr = { weg: true }; else if (a.erf.hzr) erf.hzr = a.erf.hzr; if (nt) erf.ne = nt.rest.ne; else for (const n of l.offen) if (a.erf.ne[n.id]) erf.ne[n.id] = a.erf.ne[n.id];
    const fertig = { ...a, id: r.datei, rueck }; for (const k of ['vomBuero', 'sich', 'konflikt', 'zwang']) delete fertig[k]; await DB.speichereAuftrag(fertig);
    for (const f of [...rueck.fotos, ...unterschriften.map(u => u.f)]) { const x = await DB.foto(f); await DB.speichereFoto({ ...x, auftrag: fertig.id }); }
    Z.auftraege.push(fertig); Object.assign(a, { xml: rest.xml, erf, rest: true });
    await merke(a, true); Z.weg = [{ s: 'liste' }, { s: 'auftrag', a: fertig.id }];
  } else { a.rueck = rueck; delete a.vomBuero; await merke(a, true); Z.weg = [{ s: 'liste' }, { s: 'auftrag', a: a.id }]; }
  male(); scrollTo(0, 0);
  if (Z.ich && !a.demo) await versende(auftrag());
}
async function versende(a) {
  const r = a.rueck; if (!r || r.laeuft) return; r.laeuft = true;
  try { const x = await S.sende(r, DB.foto); r.status = 'gesendet'; r.server = x?.status || ''; r.fehler = ''; melde(r.server === 'pruefung' ? 'Gesendet. Das Büro prüft den Auftrag.' : 'Gesendet.', 'gut'); } catch (e) { if (e.message === S.ABGEMELDET) { Z.ich = null; r.fehler = e.message + ' Bitte neu anmelden, danach wird automatisch gesendet. Deine Eingaben und Fotos bleiben auf dem Gerät.'; } else r.fehler = e.message + ' Wird automatisch erneut versucht.'; }
  delete r.laeuft; await merke(a, true); sichereAlle(); if (['auftrag', 'liste'].includes(hier().s)) neuMalen();
}
// Vom Büro zurückgegeben: mit allen Eingaben wieder öffnen; ein Teil-Rücklauf bleibt auf seine Nutzeinheiten beschränkt
async function holeZurueck(a, notiz) {
  if (a.rueck.teil) { const ids = Object.keys(a.rueck.erf.ne); a.xml = K.nurNutzeinheiten(a.xml, ids); a.erf = a.rueck.erf; a.teilFix = true; }
  delete a.rueck; a.vomBuero = notiz || 'Bitte prüfen.'; await merke(a, true);
}
async function sendeWartende() { for (const a of Z.auftraege) if (a.rueck?.status === 'wartet' && !a.demo) await versende(a); }
addEventListener('online', () => { if (Z.ich) sendeWartende().then(() => { sichereAlle(); planeArtikel(0); }); });
async function alsZip(a) {
  // Wiedermontagen dürfen auch auf diesem Weg nicht ungeprüft eingelesen werden: andere Endung, AbSys übergeht die Datei
  const zu = (a.rueck.pruefung || []).some(x => x.art === 'wieder'); if (zu) melde('Enthält eine Wiedermontage. Die XML ist im ZIP gesperrt, bitte im Büro abgeben.');
  const enc = new TextEncoder(), l = [{ name: a.rueck.datei + (zu ? '.gesperrt' : ''), daten: enc.encode(a.rueck.xml) }];
  for (const f of a.rueck.fotos) { const x = await DB.foto(f); if (x) l.push({ name: f, daten: new Uint8Array(await x.blob.arrayBuffer()) }); }
  const name = a.rueck.datei.replace(/\.XML$/i, '.zip'), b = zip(l), datei = new File([b], name, { type: 'application/zip' });
  if (/Android|iPhone|iPad/i.test(navigator.userAgent) && navigator.canShare?.({ files: [datei] })) { try { await navigator.share({ files: [datei], title: name }); } catch (e) { if (e.name === 'AbortError') return; throw e; } }
  else { const x = document.createElement('a'); x.href = URL.createObjectURL(b); x.download = name; x.click(); setTimeout(() => URL.revokeObjectURL(x.href), 60000); }
  if (a.rueck.status === 'wartet' && !Z.ich) { a.rueck.status = 'datei'; await merke(a, true); neuMalen(); }
}
// Leere Maske für ein weiteres Gerät. art: alt, neu, rwm; da = vorhandener Rauchmelder
function legeAn(a, ne, art, da, wieTyp, raum = '') {
  const e = erfNe(a, ne), l = [...e.geraete].reverse().find(g => g.art === art), typ = art === 'rwm' ? '1500' : wieTyp && wieTyp !== '1500' ? wieTyp : '100', id = uid(), grund = art === 'alt' ? K.letzterGrund(lese(a), a.erf, ne, typ) : '';
  const nr = String(neListe(a).find(n => n.id === ne).geraete.length + e.geraete.filter(g => g.art !== 'bestand').length + 1);
  const g = { art, uid: id, typ, styp: K.stypVon(typ), nr: '', sortnr: nr, raum, code: '', memo: '', fotos: [], barcode: '' };
  if (art === 'alt') Object.assign(g, { status: '1', ausbau: jetztDatum(), grund, grundAuto: !!grund, ...geraetAls({ TYP: typ }, 'aus') }), g.zt = neuesZt({ TYP: typ }, false);
  if (art === 'neu') Object.assign(g, { status: '1', einbau: jetztDatum(), stand: '0.000', ejahr: String(new Date().getFullYear()), ...geraetAls({ TYP: typ }) });
  if (art === 'rwm' && da) Object.assign(g, { vorhanden: true, eigen: '', einbau: '', name: '', artNr: '', lz: '10', bis: '', key: '' });
  else if (art === 'rwm') { const k = Z.stamm?.geraete.find(x => x.key === Z.zuletzt.find(z => Z.stamm.geraete.some(y => y.key === z && y.typ === '1500'))) || Z.stamm?.geraete.find(x => x.art === '05-01-0003') || Z.stamm?.geraete.find(x => x.typ === '1500'); const v = l?.vorhanden ? null : l; Object.assign(g, { einbau: jetztDatum(), name: v?.name || k?.n || '', artNr: v?.artNr || k?.art || '', lz: '10', bis: String(new Date().getFullYear() + 10), key: '' }); }
  e.geraete.push(g); if (+e.stat === 1) e.stat = 0; merke(a); return id;
}
const frage = (t, ja, f) => { blatt(`<h2>${esc(t)}</h2><div class="reihe zwei"><button class="b zweit" data-t="blattZu">Abbrechen</button><button class="b" data-t="ja">${esc(ja)}</button></div>`); frage.f = f; };

// ───────────────────────── Tasten ─────────────────────────
const TUN = {
  ...NT.tun, ...FUNK.tun, ...ABL.tun, ...HZR.tun, ...OHNE.tun,
  zurueck, blattZu, ja: () => { blattZu(); return frage.f?.(); },
  einst: () => gehe({ s: 'einst' }), holen: () => holen(),
  demo: async () => { if (!Z.stamm) Z.stamm = DEMO_STAMM; nimmAuftrag(DEMO_HEIZRAUM, 'ZTA-A-2026-9001.XML', { demo: true, ersetzen: true }); Z.gruppen[anlageNr(Z.auftraege.at(-1))] = DEMO_GRUPPEN; DB.setzeWert('gruppen', Z.gruppen); male(); },
  auftrag: t => { hier().y = scrollY; gehe({ s: 'auftrag', a: t.dataset.id }); },
  ne: t => { hier().y = scrollY; gehe({ s: 'ne', a: hier().a, ne: t.dataset.ne }); },
  geraet: t => {
    const a = auftrag(); if (a.rueck) return melde('Der Auftrag ist abgeschlossen.');
    const nr = hier().ne, o = neListe(a).find(n => n.id === nr).geraete.find(g => g.id === t.dataset.id);
    if (!eintrag(a, nr, o) && vorErledigt(o)) return melde('Dieses Gerät ist in AbSys schon erledigt.');
    hier().y = scrollY; gehe(oeffneBestand(a, nr, o));
  },
  ueberspringen: () => { const a = auftrag(), h = hier(), o = naechstes(a, h.ne, h.id); if (!o) return zurueck(); raeumeAuf(); geheStatt(oeffneBestand(a, h.ne, o)); },
  geraetWeiter: () => geheZu(schritt()),
  geraetNaechstes: () => TUN.geraetFertig(null, true),
  artWechsel: t => {
    const a = auftrag(), g = ger(), typ = t.dataset.typ; if (typ === g.typ) return;
    if (typ !== '1500' && g.typ !== '1500') { stelleArt(g, typ); geaendert(g); return neuMalen(); }
    if (g.nr || (g.memo || '').trim() || [...g.fotos, ...(g.hk?.fotos || [])].some(x => x?.f)) return melde('Bitte dieses Gerät zuerst fertig machen oder löschen.', 'schlecht');
    const e = a.erf.ne[hier().ne]; e.geraete = e.geraete.filter(x => x !== g); geheStatt({ s: 'geraet', a: a.id, ne: hier().ne, uid: legeAn(a, hier().ne, typ === '1500' ? 'rwm' : 'neu', false, typ, g.raum) });
  },
  geraetNeu: t => { if (auftrag().rueck) return melde('Der Auftrag ist abgeschlossen.'); hier().y = scrollY; gehe({ s: 'geraet', a: hier().a, ne: hier().ne, uid: t.dataset.uid }); },
  hinzu: () => { const a = auftrag(), auf = lese(a).kopf.TYP === '9', k = (art, t, da, haupt) => `<button class="b ${haupt ? '' : 'zweit'}" data-t="dazu" data-art="${art}" ${da ? 'data-da="1"' : ''}>${t}</button>`; if (a.rueck) return;
    blatt(`<div class="bk"><h2>Was möchtest du hinzufügen?</h2><button class="link" data-t="blattZu">Schließen</button></div>${lese(a).typ.rwm ? '' : `<h3>Zähler und Heizkostenverteiler</h3>${auf ? k('neu', 'Neues Gerät einbauen', 0, 1) + k('alt', 'Vorhandenes Gerät aufnehmen') : k('alt', 'Altes Gerät aufnehmen') + k('neu', 'Neues Gerät ohne Vorgänger')}${OHNE.knopf(a)}`}<h3>Rauchmelder</h3>${k('rwm', 'Rauchmelder einbauen')}${k('rwm', 'Vorhandenen Rauchmelder aufnehmen', 1)}`); },
  dazu: t => { blattZu(); if (auftrag().rueck) return melde('Der Auftrag ist abgeschlossen.'); const a = auftrag(), h = hier(), l = (a.erf.ne[h.ne]?.geraete || []).filter(g => g.art === t.dataset.art); h.y = scrollY; gehe({ s: 'geraet', a: a.id, ne: h.ne, uid: legeAn(a, h.ne, t.dataset.art, !!t.dataset.da, l[l.length - 1]?.typ) }); },
  gtw: t => { if (auftrag().rueck) return melde('Der Auftrag ist abgeschlossen.'); hier().y = scrollY; gehe({ s: 'gtw', a: hier().a, uid: t.dataset.uid }); },
  gtwNeu: t => {
    const a = auftrag(), da = !!t.dataset.da, id = uid(), l = lese(a).anlage, p = geplant(a, '3000');
    (a.erf.gtw ||= []).push({ uid: id, typ: '3000', nr: '', vorhanden: da, raum: '', lage: '', standort: l.AL_STREET || '', einbau: da ? '' : jetztDatum(), fotos: [], barcode: '', memo: '', ...(!da && p.length === 1 ? { key: p[0].key, name: p[0].n.trim(), herst: p[0].h, artNr: p[0].art, portal: K.portalVon(p[0].h + ' ' + p[0].n) } : { key: '', name: '', herst: '', artNr: '', portal: '' }) });
    merke(a); hier().y = scrollY; gehe({ s: 'gtw', a: a.id, uid: id });
  },
  gtwFertig: () => { const a = auftrag(), g = ger(), p = K.pruefeGtw(lese(a), a.erf, g); hier().geprueft = true; if (p.fehler.length) { $('#pruef').innerHTML = pruefHtml(p); $('#pruef').scrollIntoView({ block: 'center' }); return; } g.ok = true; g.status = g.vorhanden ? '4' : ''; g.datum = K.datumZeit(new Date()); merke(a, true); zurueck(); },
  gtwWeg: () => frage('Dieses Gateway löschen?', 'Löschen', async () => { const a = auftrag(), g = ger(); for (const x of g.fotos) if (x?.f) await DB.loescheFoto(x.f); a.erf.gtw = a.erf.gtw.filter(x => x !== g); await merke(a, true); zurueck(); }),
  raumWahl: t => { raumTippt = false; setzeRaum(t.dataset.p, t.dataset.c); },
  geraetFertig: (t, weiter) => {
    const a = auftrag(), g = ger(), p = K.pruefeGeraet(lese(a), a.erf, hier().ne, g); hier().geprueft = true;
    if (p.fehler.length) { $('#pruef').innerHTML = pruefHtml(p); $('#pruef').scrollIntoView({ block: 'center' }); return; }
    const fertig = () => { if (g.art === 'neu') artLerne(a, g.typ, 'ein', g); if (g.art === 'alt') artLerne(a, g.typ, 'aus', g); if (g.zt && !g.wieder && +g.status !== 2) artLerne(a, origin()?.TYP || g.typ, 'ein', g.zt); g.ok = true; g.datum = K.datumZeit(new Date()); if (g.zt && g.art === 'alt') g.zt.datum = g.datum; const k = g.zt?.key || (g.art === 'neu' && g.key); if (k) { Z.zuletzt = [k, ...Z.zuletzt.filter(x => x !== k)].slice(0, 20); DB.setzeWert('zuletzt', Z.zuletzt); } neNachfuehren(a, hier().ne); merke(a, true); danach(); };
    const danach = () => {
      const h = hier(), o = weiter && g.art === 'bestand' ? naechstes(a, h.ne, g.id) : null;
      if (o) { geheStatt(oeffneBestand(a, h.ne, o)); return melde('Fertig. Weiter mit dem nächsten Gerät.', 'gut'); }
      if (weiter && g.art !== 'bestand') { geheStatt({ s: 'geraet', a: a.id, ne: h.ne, uid: legeAn(a, h.ne, g.art, !!g.vorhanden, g.typ) }); return melde('Fertig. Nächstes Gerät.', 'gut'); }
      // Letztes Gerät: gleich zum Abschluss der Nutzeinheit
      if (g.art === 'bestand' && !naechstes(a, h.ne, g.id) && Z.weg.length > 1) Z.weg[Z.weg.length - 2].y = 1e6;
      zurueck();
    };
    // Auffälliger Stand: gleich vor Ort nachfragen, solange das Gerät noch in der Hand liegt
    const st = g.standOk === g.stand ? [] : p.buero.filter(x => x.art === 'stand' && g.stand).map(x => x.text + '. Bitte noch einmal ablesen.'), hin = [...st, ...p.hinweise];
    if (hin.length) { blatt(`<h2>Bitte prüfen</h2><ul>${hin.map(x => `<li>${esc(x)}</li>`).join('')}</ul><div class="reihe zwei"><button class="b zweit" data-t="blattZu">Korrigieren</button><button class="b" data-t="ja">So übernehmen</button></div>`); frage.f = () => { if (st.length) g.standOk = g.stand; fertig(); }; } else fertig();
  },
  verwerfen: () => frage(ger().art === 'bestand' ? 'Eingaben zu diesem Gerät verwerfen?' : 'Dieses Gerät löschen?', 'Verwerfen', async () => {
    const a = auftrag(), g = ger(), e = a.erf.ne[hier().ne];
    for (const x of [...(g.fotos || []), ...(g.zt?.fotos || []), ...(g.hk?.fotos || [])]) if (x?.f) await DB.loescheFoto(x.f);
    e.geraete = e.geraete.filter(x => x !== g); neNachfuehren(a, hier().ne); await merke(a, true); zurueck();
  }),
  neNeu: () => { blatt(`<h2>Nutzeinheit hinzufügen</h2><label class="f"><span>Nummer (4 Stellen)</span><input id="nneu" inputmode="numeric" maxlength="4"></label><p class="mut">3000 steht für Fremd- oder Reserveeinheiten, 2000 für Allgemein.</p><div class="reihe zwei"><button class="b zweit" data-t="blattZu">Abbrechen</button><button class="b" data-t="neAnlegen">Hinzufügen</button></div>`); $('#nneu').focus(); },
  neAnlegen: () => { const a = auftrag(), v = $('#nneu').value.trim(); if (!/^\d{1,4}$/.test(v)) return melde('Bitte eine Nummer eingeben.', 'schlecht'); const nr = v.padStart(4, '0'); if (neListe(a).some(n => n.id === nr)) return melde('Die Nutzeinheit ' + nr + ' gibt es schon.', 'schlecht'); a.erf.ne[nr] = { neu: true, geraete: [], name: '', tele: '', lage: '', strasse: lese(a).ne[0]?.STREET || '' }; merke(a); blattZu(); gehe({ s: 'ne', a: a.id, ne: nr }); },
  nutzerAuf: () => { hier().nutzerAuf = true; neuMalen(); },
  nutzerName: t => { const a = auftrag(), e = erfNe(a, hier().ne); Object.assign(e, { name: t.dataset.n, datum: K.datumZeit(new Date()) }); e.stat ??= 0; e.code ??= ''; e.memo ??= ''; merke(a); neuMalen(); },
  nutzerFertig: () => {
    const a = auftrag(), n = neListe(a).find(x => x.id === hier().ne), fehlt = K.nutzerFehlt(n.id, neWert(a, n));
    if (fehlt.length) { melde('Bitte noch ausfüllen: ' + fehlt.join(' und ') + '.', 'schlecht'); return $(`#app [data-f="${fehlt[0] === 'Name' ? 'name' : 'lage'}"]`).focus(); }
    if (a.erf.ne[n.id]) { a.erf.ne[n.id].nutzerOk = true; merke(a); } delete hier().nutzerAuf; hinweisWeg(); neuMalen();
  },
  nichtDa: () => frage((a => a.erf.ne[hier().ne]?.geraete.length ? 'Hier sind schon Geräte erfasst. Trotzdem als „nicht angetroffen“ mit Nachtermin melden?' : 'Nutzer jetzt als nicht angetroffen eintragen?')(auftrag()), 'Eintragen', () => {
    const a = auftrag(), nr = hier().ne, n = neListe(a).find(x => x.id === nr), e = erfNe(a, nr), d = K.datumZeit(new Date());
    e.tm ||= [0, 1, 2, 3, 4].map(i => n.tm[i] || { date: '', code: '', memo: '' });
    const i = e.tm.findIndex(t => !t.date); if (i < 0) return melde('Es sind schon fünf Besuche eingetragen.', 'schlecht');
    e.tm[i] = { date: d, code: 'N001', memo: e.memo || '' }; Object.assign(e, { datum: d, code: 'N001', memo: e.memo || '', stat: 2 }); merke(a, true); zurueck();
  }),
  neAuf: () => {
    const a = auftrag(), e = erfNe(a, hier().ne), i = (e.tm || []).findIndex(t => t.date && t.date === e.datum);
    if (+e.stat === 2 && i >= 0) { e.tm[i] = { date: '', code: '', memo: '' }; if (!e.tm.some(t => t.date)) delete e.tm; e.code = ''; }
    e.stat = 0; merke(a, true); neuMalen(); melde('Nutzeinheit ist wieder offen.');
  },
  neFertig: () => {
    const a = auftrag(), nr = hier().ne, n = neListe(a).find(x => x.id === nr), e = erfNe(a, nr), f = neFortschritt(a, n);
    if (e.geraete.some(g => !g.ok)) return melde('Ein Gerät ist angefangen, aber noch nicht fertig.', 'schlecht');
    if (e.ohne?.some(o => !o.ok)) return melde('Eine Messstelle ohne Zähler ist angefangen, aber noch nicht fertig.', 'schlecht');
    if (+e.stat > 0) return zurueck();
    const wer = K.nutzerFehlt(nr, neWert(a, n)); if (wer.length) { melde('Unter „Nutzer und Lage“ fehlt noch: ' + wer.join(' und ') + '.', 'schlecht'); return $('#nutzer')?.scrollIntoView({ block: 'center' }); }
    const fehlt = K.pruefeNe(lese(a), a.erf, nr).fehler; if (fehlt.length) return melde(fehlt.join(' '), 'schlecht');
    const ab = (s, memo) => { Object.assign(e, { stat: s, datum: K.datumZeit(new Date()), code: e.code ?? '', memo: e.memo || memo || '' }); merke(a, true); zurueck(); };
    if (!n.geraete.length && !e.geraete.length && !e.ohne) { blatt(`<h2>Keine Geräte erfasst</h2><p>In dieser Nutzeinheit ist noch kein Gerät eingetragen. Wie soll sie gemeldet werden?</p><button class="b" data-t="blattZu">Geräte noch erfassen</button><button class="b zweit" data-t="neStat" data-s="2">Nachtermin nötig</button><button class="b zweit" data-t="neStat" data-s="1" data-memo="Keine Geräte vorhanden">Es gibt hier keine Geräte</button>`); TUN.neStat.f = ab; return; }
    if (f.ist >= f.soll) return ab(1);
    if (!e.code && !(e.memo || '').trim()) return melde('Es sind noch ' + (f.soll - f.ist) + ' Geräte offen. Bitte Code oder Bemerkung angeben.', 'schlecht');
    blatt(`<h2>Noch ${f.soll - f.ist} Geräte offen</h2><p>Wie soll die Nutzeinheit gemeldet werden?</p><button class="b" data-t="neStat" data-s="2">Nachtermin nötig</button><button class="b zweit" data-t="neStat" data-s="3">Trotzdem abschließen</button><button class="b zweit" data-t="blattZu">Abbrechen</button>`); TUN.neStat.f = ab;
  },
  neStat: t => { blattZu(); TUN.neStat.f(+t.dataset.s, t.dataset.memo); },
  katalog: t => { if (!Z.stamm) return melde('Bitte zuerst die Stammdaten in den Einstellungen laden.', 'schlecht'); { const z = t.dataset.p ? hol(ger(), t.dataset.p) : ger(); kat = { typ: t.dataset.typ, p: t.dataset.p, vor: z.auswahl || [], frei: !!t.dataset.frei, w: t.dataset.w || 'ein' }; } katBlatt(); },
  katAlle: () => { kat.alle = true; katalogListe($('[data-katsuche]').value); },
  artikel: () => { if (!Z.stamm) return melde('Bitte zuerst die Stammdaten in den Einstellungen laden.', 'schlecht'); hier().y = scrollY; gehe({ s: 'artikel', a: hier().a }); },
  artNeu: t => { kat = { typ: t.dataset.typ, w: t.dataset.w, vor: [], anlage: true }; katBlatt(); },
  artStd: t => { const a = auftrag(), { typ, w, key } = t.dataset; artAendern(a, typ, w, artMerk(a)[typ]?.[w]?.fest === key ? '' : key, 'fest'); neuMalen(); },
  artWeg: t => { const { typ, w, key } = t.dataset; artAendern(auftrag(), typ, w, key, 'weg'); neuMalen(); },
  artWahl: t => { kat = { typ: t.dataset.typ, p: t.dataset.p, w: t.dataset.w, vor: [] }; TUN.katWahl(t); },
  katWahl: t => {
    if (kat.anlage) { const a = auftrag(), k = t.dataset.key; artAendern(a, kat.typ, kat.w, k, kat.typ === '100' || !artikel(a, kat.typ, kat.w).some(x => x.std) ? 'fest' : 'dazu'); blattZu(); return neuMalen(); }
    const g = ger(), k = katalog().find(x => x.key === t.dataset.key && x.typ === t.dataset.typ), z = kat.p ? hol(g, kat.p) : g; if (kat.frei && k.typ !== g.typ) stelleArt(g, k.typ); Object.assign(z, { key: k.typ === '1500' ? '' : k.key, name: k.n.trim(), herst: k.h, typErkannt: false, auswahl: null }); if (kat.w === 'ein' && K.istFreieArt(k.typ)) z.abwGrund = artGrund(k.typ, 'ein', k.key); if (k.typ === '1500' || k.typ === '3000') { z.artNr = k.art; if (k.typ === '3000') z.portal = K.portalVon(k.h + ' ' + k.n) || z.portal; else if (z.vorhanden && /fremd/i.test(k.h + k.n)) z.eigen = '0'; if (k.typ === '1500') { Z.zuletzt = [k.key, ...Z.zuletzt.filter(x => x !== k.key)].slice(0, 20); DB.setzeWert('zuletzt', Z.zuletzt); } } const pr = z.barcode && K.barcode(z.barcode)?.a.PRODUCT; if (pr) { Z.produkt[pr + '|' + k.typ] = k.key; DB.setzeWert('produkt', Z.produkt); } geaendert(g); blattZu(); neuMalen(); },
  typOk: t => { const g = ger(), z = t.dataset.p ? hol(g, t.dataset.p) : g; z.typErkannt = false; geaendert(g); neuMalen(); },
  scan: async t => {
    const pfad = t.dataset.p, g = ger(), z = pfad ? hol(g, pfad) : g, o = origin(), rwm = istRwm(g, o);
    blatt('<div class="scan"><video playsinline muted></video><i></i></div><p id="scant">Barcode in den Rahmen halten.</p><div class="reihe zwei"><button class="b zweit" data-t="licht">Licht</button><button class="b zweit" data-t="blattZu">Abbrechen</button></div>');
    try {
      const s = await scanne($('#blatt video')); TUN.licht.s = s; $('#blatt').addEventListener('close', s.stopp, { once: true }); if (!$('#blatt').open) return s.stopp();
      const roh = await s.ergebnis; if (!roh) return;
      navigator.vibrate?.(60); blattZu(); scanErgebnis(g, z, roh, rwm);
    } catch (e) { if ($('#scant')) blattZu(); if (!t.still) melde(e.name === 'NotAllowedError' ? 'Kein Zugriff auf die Kamera. Bitte im Browser erlauben oder die Nummer eintippen.' : e.message, 'schlecht'); }
  },
  licht: async () => { TUN.licht.an = !TUN.licht.an; if (TUN.licht.s && !(await TUN.licht.s.licht(TUN.licht.an))) melde('Dieses Gerät hat kein schaltbares Licht.'); },
  hkWahl: () => {
    const l = hkVorhandene(ger()); TUN.hkNimm.l = l;
    blatt(`<div class="bk"><h2>Heizkörper übernehmen</h2><button class="link" data-t="blattZu">Schließen</button></div><p class="mut">Das Foto wird immer neu gemacht.</p>${l.map((x, i) => { const b = (x.hk.fotos || []).find(q => q?.f); return `<section class="hkw">${b ? `<img data-foto="${esc(b.f)}" alt="">` : '<i></i>'}<div><b>${esc(x.hk.art)} · ${esc(hkKurz(x.hk))}</b><p class="mut">${esc([hkLang(x.hk), 'NE ' + x.ne, raumName(x.raum)].filter(Boolean).join(' · '))}</p></div><button class="b sm" data-t="hkNimm" data-i="${i}">Gleicher Heizkörper</button><button class="b zweit sm" data-t="hkNimm" data-i="${i}" data-laenge="1">${x.hk.grp === '5' ? 'Andere Gliederzahl' : 'Andere Länge'}</button></section>`; }).join('')}`); bilder($('#blatt'));
  },
  hkNimm: t => { const g = ger(), h = structuredClone(TUN.hkNimm.l[+t.dataset.i].hk), neu = !!t.dataset.laenge; g.hkGleich = false; g.hk = { ...h, lang: neu ? '' : h.lang, fotos: g.hk?.fotos || [], bem: '', cmid: '', zeit: Date.now() }; geaendert(g); blattZu(); neuMalen(); if (neu) $('[data-f="hk.lang"]')?.focus(); },
  bauart: t => { const g = ger(), b = bib().find(x => x.id === t.dataset.id), h = g.hk ||= {}; for (const k of BAU) if (b[k] || !['j', 'modell', 'fm'].includes(k)) h[k] = b[k]; h.gFrei = false; h.ahkv ||= '1'; h.zeit = Date.now(); geaendert(g); neuMalen(); if (!h.lang) $('[data-f="hk.lang"]')?.focus(); },
  fmKombi: t => { const g = ger(), x = fmLesen(g.hk.fm).X1; g.hk.fm = fmText({ ...fmLesen(t.dataset.fm), X1: x }); geaendert(g); neuMalen(); },
  fmStart: () => { const h = ger().hk; fmBlatt(merkmale(h.grp, h.art, fmLesen(h.fm))[0].nr, true); }, fmEins: t => fmBlatt(+t.dataset.nr, false),
  fmWert: t => { const g = ger(), F = fmLesen(g.hk.fm); F['F' + fmLauf.nr] = t.dataset.v; const ok = new Set(merkmale(g.hk.grp, g.hk.art, F).map(m => 'F' + m.nr).concat('X1')); g.hk.fm = fmText(Object.fromEntries(Object.entries(F).filter(([k]) => ok.has(k)))); g.hk.ahkv ||= '1'; geaendert(g); if (fmLauf.weiter) TUN.fmWeiter(); else TUN.fmFertig(); },
  fmWeiter: () => { const h = ger().hk, n = merkmale(h.grp, h.art, fmLesen(h.fm)).find(m => m.nr > fmLauf.nr); if (n) fmBlatt(n.nr, true); else TUN.fmFertig(); },
  fmZurueck: () => { const h = ger().hk, n = merkmale(h.grp, h.art, fmLesen(h.fm)).filter(m => m.nr < fmLauf.nr).pop(); if (n) fmBlatt(n.nr, true); },
  fmFertig: () => { blattZu(); neuMalen(); }, fmLeer: () => { const g = ger(); g.hk.fm = fmText({ X1: fmLesen(g.hk.fm).X1 }); geaendert(g); neuMalen(); },
  fotoAuf: t => { const g = ger(), x = hol(g, t.dataset.p).filter(y => y?.f)[+t.dataset.i]; blatt(`<img class="gross" data-foto="${esc(x.f)}" alt="Foto"><p class="mut">${esc(x.d)}</p><div class="reihe zwei"><button class="b zweit" data-t="fotoWeg" data-p="${t.dataset.p}" data-f="${esc(x.f)}">Löschen</button><button class="b" data-t="blattZu">Schließen</button></div>`); bilder($('#blatt')); },
  // Kamera sofort wieder öffnen: muss im selben Tipp geschehen, das Löschen folgt danach
  fotoNochmal: async t => { const g = ger(), { p, name } = t.dataset; setz(g, p, hol(g, p).filter(x => x?.f !== name)); geaendert(g); blattZu(); neuMalen(); $(`[data-foto-neu="${p}"]`)?.click(); await DB.loescheFoto(name); },
  fotoWeg: async t => { const g = ger(), f = t.dataset.name || t.getAttribute('data-f'); setz(g, t.dataset.p, hol(g, t.dataset.p).filter(x => x?.f !== f)); await DB.loescheFoto(f); geaendert(g); blattZu(); neuMalen(); },
  sigNeu: () => {
    blatt('<h2>Unterschrift</h2><p class="mut">Ich bestätige die Arbeiten und die angezeigten Gerätenummern und Stände.</p><canvas id="sig" width="1200" height="500"></canvas><div class="reihe zwei"><button class="b zweit" data-t="blattZu">Abbrechen</button><button class="b" data-t="sigOk">Übernehmen</button></div>');
    const c = $('#sig'), x = c.getContext('2d'); let da = false; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.lineWidth = 6; x.lineCap = x.lineJoin = 'round'; x.strokeStyle = '#1d2733'; TUN.sigOk.striche = 0;
    const o = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height]; };
    c.onpointerdown = e => { da = true; c.setPointerCapture(e.pointerId); x.beginPath(); x.moveTo(...o(e)); }; c.onpointermove = e => { if (!da) return; x.lineTo(...o(e)); x.stroke(); TUN.sigOk.striche++; }; c.onpointerup = c.onpointercancel = () => { da = false; };
  },
  sigOk: async () => {
    if (TUN.sigOk.striche < 3) return melde('Bitte zuerst unterschreiben.', 'schlecht');
    const a = auftrag(), nr = hier().ne, e = erfNe(a, nr), blob = await new Promise(ok => $('#sig').toBlob(ok, 'image/jpeg', 0.8)), f = K.basisName(a.datei) + '-SIG-' + nr + '-' + Date.now() + '.jpg';
    await DB.speichereFoto({ f, auftrag: a.id, blob }); if (e.sig?.f) await DB.loescheFoto(e.sig.f); e.sig = { f, d: K.datumZeit(new Date()), name: neWert(a, neListe(a).find(n => n.id === nr)).name }; await merke(a, true); blattZu(); neuMalen();
  },
  abschluss: () => { const a = auftrag(), l = abschlussLage(a); gehe({ s: 'abschluss', a: a.id, teil: NT.moeglich(a) ? 'nt' : !auftrag().teilFix && l.offen.length > 0 && l.fertig.length > 0 }); },
  senden: async t => { const a = auftrag(), l = abschlussLage(a); t.disabled = true; const los = () => schliesseAb().catch(e => { melde('Abschluss nicht möglich: ' + e.message, 'schlecht'); neuMalen(); }); if (l.offen.length && !hier().teil) { t.disabled = false; return frage((gtwOffen(a) ? 'Das geplante Gateway ist nicht erfasst. ' : '') + l.offen.length + ' Nutzeinheiten sind noch offen. Den ganzen Auftrag trotzdem abschließen?', 'Abschließen', los); } if (gtwOffen(a) && !hier().teil) { t.disabled = false; return frage('In der Materialliste steht ein Gateway, erfasst ist keins. Trotzdem abschließen?', 'Ohne Gateway abschließen', los); } await los(); },
  standHier: () => { const a = auftrag(); delete a.konflikt; a.zwang = true; merke(a, true); neuMalen(); },
  standAnderes: () => frage('Eingaben auf diesem Handy durch den Stand vom anderen Handy ersetzen?', 'Ersetzen', async () => { const a = auftrag(); if (!await uebernimmSicherung(a, a.id)) throw new Error('Der andere Stand ist nicht mehr da.'); neuMalen(); fotosHolen(a).then(() => { if (hier().a === a.id) neuMalen(); }); melde('Stand übernommen.', 'gut'); }),
  nochmal: () => versende(auftrag()), zipTeilen: () => alsZip(auftrag()).catch(e => melde('ZIP nicht gespeichert: ' + e.message, 'schlecht')),
  wiederAuf: () => frage('Auftrag wieder öffnen? Beim nächsten Abschluss entsteht ein neuer Rücklauf.', 'Öffnen', async () => { const a = auftrag(); delete a.rueck; await merke(a, true); male(); }),
  weg: () => { const a = auftrag(); frage(a.rueck?.status === 'wartet' ? 'Dieser Rücklauf wurde noch NICHT gesendet. Trotzdem samt Fotos löschen?' : 'Auftrag und Fotos von diesem Gerät löschen?', 'Löschen', async () => { Z.auftraege = Z.auftraege.filter(x => x !== a); await DB.loescheAuftrag(a.id); Z.weg = [{ s: 'liste' }]; male(); }); },
  anmelden: async t => { t.disabled = true; try { await S.anmelden($('[data-f=email]').value.trim(), $('[data-f=pass]').value); await holen(); } catch (e) { melde(e.message, 'schlecht'); t.disabled = false; } },
  abmelden: async () => { await S.abmelden(); Z.ich = null; await DB.setzeWert('ich', null); await FUNK.wirf(); ABL.wirf(); male(); },
};
export function scanErgebnis(g, z, roh, rwm) {
  if (hier().s === 'gtw') {
    const b = K.barcodeGtw(roh); if (!b) return melde('Barcode gelesen, aber keine Gateway-Nummer erkannt. Bitte eintippen.', 'schlecht');
    Object.assign(g, { nr: b.nr, barcode: roh, tippGrund: '' });
    const k = (Z.stamm?.geraete || []).filter(x => x.typ === '3000' && (/Lobaro/.test(b.a.STATUS) ? /inosia Gateway/i : /Qundis-Gateway/.test(b.a.STATUS) ? /Q Gateway/i : /^$/).test(x.n));
    if (!g.name && k.length === 1) Object.assign(g, { key: k[0].key, name: k[0].n.trim(), herst: k[0].h, artNr: k[0].art, portal: K.portalVon(k[0].h + ' ' + k[0].n), typErkannt: true });
    geaendert(g); neuMalen(); return melde('Gateway ' + b.nr + ' erkannt.', 'gut');
  }
  const b = K.barcode(roh); if (!b) return melde('Barcode gelesen, aber keine Gerätenummer erkannt. Bitte eintippen.', 'schlecht');
  z.nr = K.geraeteNr(b.nr, rwm); z.barcode = roh; if (b.jahr) z.ejahr = b.jahr; if (b.bis && rwm) z.bis = b.bis;
  z.tippGrund = ''; z.auswahl = null;
  // Gerätetyp vorschlagen: eindeutig → bestätigen lassen, mehrere → aus wenigen wählen, geplantes Gerät hat Vorrang
  let typ = origin()?.TYP || g.typ, k = rwm ? [] : K.erkenneTyp(roh, typ, katalog(), Z.produkt);
  // Zähler tragen einen Artikelcode: Gehört er zu einer anderen Geräteart, stellt sie sich um
  if (!k.length && z === g && (g.art === 'neu' || g.art === 'alt')) {
    const andere = Object.values(K.GERAETE).filter(x => x.typ !== typ && K.istFreieArt(x.typ)).flatMap(x => K.barcode(roh).a.PRODUCT ? K.erkenneTyp(roh, x.typ, katalog(), Z.produkt) : []);
    if (new Set(andere.map(x => x.typ)).size === 1) { typ = andere[0].typ; stelleArt(g, typ); k = andere; } else if (andere.length) k = andere;
  }
  const w = g.art === 'alt' && z === g ? 'aus' : 'ein', lieg = rwm || !K.istFreieArt(typ) ? [] : artikel(auftrag(), typ, w), st = lieg.find(x => x.std && k.includes(x.g)); if (st) k = [st.g];
  if (k.length > 1) { const pl = geplant(auftrag(), typ).filter(x => k.includes(x)), zu = Z.zuletzt.find(x => k.some(y => y.key === x)); if (pl.length === 1) k = pl; else if (zu) k = k.filter(y => y.key === zu); }
  if (k.length === 1) Object.assign(z, { key: k[0].key, name: k[0].n, herst: k[0].h, typErkannt: !lieg.some(x => x.std && x.gemerkt && x.g === k[0]), ...(w === 'ein' && !rwm ? { abwGrund: z.key === k[0].key && z.abwGrund || artGrund(typ, w, k[0].key) } : {}) }); else if (k.length) Object.assign(z, { key: '', name: '', herst: '', auswahl: k.map(x => x.key), typErkannt: false });
  geaendert(g); neuMalen(); melde('Gerät ' + K.kurzNr(z.nr) + ' erkannt.', 'gut'); if (hier().s === 'geraet') geheZu(schritt(), true);
}
document.addEventListener('click', ev => { const t = ev.target.closest('[data-t]'); if (!t || t.disabled) return; ev.preventDefault(); if (document.activeElement?.matches?.('input,textarea') && document.activeElement !== t) document.activeElement.blur(); Promise.resolve(TUN[t.dataset.t]?.(t)).catch(e => melde('Fehler: ' + (e?.message || e), 'schlecht')); });

// ───────────────────────── Start ─────────────────────────
(async () => {
  try { [Z.auftraege, Z.stamm, Z.ich, Z.zuletzt, Z.produkt, Z.hkBib, Z.artikel, Z.artOffen, Z.geraet, Z.gruppen, Z.nachtermine] = await Promise.all([DB.alleAuftraege(), DB.wert('stamm'), DB.wert('ich'), DB.wert('zuletzt').then(x => x || []), DB.wert('produkt').then(x => x || {}), DB.wert('hkBib'), DB.wert('artikel').then(x => x || {}), DB.wert('artOffen'), DB.wert('geraet'), DB.wert('gruppen').then(x => x || {}), DB.wert('nachtermine').then(x => x || {})]); Z.einst = await DB.wert('einst') || Z.einst; }
  catch { $('#app').innerHTML = '<main><div class="tipp schlecht"><b>Dieser Browser kann keine Daten auf dem Gerät speichern.</b> Bitte kein privates Fenster verwenden.</div></main>'; return; }
  for (const a of [...Z.auftraege]) { if (a.rueck) delete a.rueck.laeuft; try { lese(a); } catch { Z.auftraege = Z.auftraege.filter(x => x !== a); } }
  if (!Z.geraet) { Z.geraet = (uid() + uid()).replace(/[^a-z0-9]/g, ''); DB.setzeWert('geraet', Z.geraet); }
  // Artikel aus der Zeit vor dem gemeinsamen Stand einmal an die Datenbank geben
  if (!Z.artOffen) { const demo = K.leseAuftrag(DEMO_AUFTRAG).anlage.AL_ANLAGE_NR; Z.artOffen = Object.entries(Z.artikel).filter(([a]) => a !== demo && !/\.XML$/i.test(a)).flatMap(([a, T]) => Object.entries(T).flatMap(([t, W]) => Object.entries(W).flatMap(([w, f]) => [...f.l.map(k => ({ a, t, w, k, was: 'dazu', g: f.grund?.[k] || '' })), ...(f.fest ? [{ a, t, w, k: f.fest, was: 'fest' }] : [])]))); artSichern(); }
  if (!Z.stamm && Z.auftraege.some(a => a.demo)) Z.stamm = DEMO_STAMM;
  navigator.storage?.persist?.().catch(() => {});
  male();
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (await S.start()) { const s = await S.sitzung().catch(() => null); if (!s && navigator.onLine) { Z.ich = null; FUNK.wirf(); } if (['liste', 'einst'].includes(hier().s)) male(); if (s) holen(true); }
})();
globalThis.MPS_TEST = { scan: roh => { const g = ger(), o = origin(); if (hier().s === 'gtw') return scanErgebnis(g, g, roh, false); scanErgebnis(g, g.zt && !g.wieder && +g.status !== 2 && g.art !== 'neu' ? g.zt : g, roh, istRwm(g, o)); }, zustand: () => Z, funk: FUNK };
