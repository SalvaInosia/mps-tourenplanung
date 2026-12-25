import * as K from './kern.js';
import * as DB from './speicher.js';
import * as S from './server.js';
import { zip } from './zip.js';
import { scanne } from './scan.js';
import { DEMO_AUFTRAG, DEMO_STAMM } from './demo.js';

// ───────────────────────── Zustand ─────────────────────────
const Z = { auftraege: [], stamm: null, ich: null, einst: { monteurNr: '' }, weg: [{ s: 'liste' }], suche: '', laedt: false, zuletzt: [], produkt: {} };
const $ = (q, w = document) => w.querySelector(q);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const hier = () => Z.weg[Z.weg.length - 1];
const auftrag = (id = hier().a) => Z.auftraege.find(a => a.id === id);
const gelesen = new Map();
const lese = a => { let g = gelesen.get(a.id); if (!g || g.xml !== a.xml) { g = { xml: a.xml, d: K.leseAuftrag(a.xml, a.datei) }; gelesen.set(a.id, g); } return g.d; };
const raumName = c => Z.stamm?.raum.find(r => r[0] === c)?.[1] || c || '';
const nrText = n => K.kurzNr(n) || '–';
let hinweisUhr;
function melde(t, art = '') { const h = $('#hinweis'); h.textContent = t; h.className = 'da ' + art; clearTimeout(hinweisUhr); hinweisUhr = setTimeout(() => { h.className = ''; }, art === 'schlecht' ? 7000 : 3000); }
const warten = {};
function merke(a, sofort) {
  a.geaendert = Date.now(); clearTimeout(warten[a.id]);
  const los = () => { delete warten[a.id]; offen.delete(a.id); return DB.speichereAuftrag(a).catch(e => melde('Speichern auf dem Gerät ist fehlgeschlagen: ' + (e?.message || e), 'schlecht')); };
  if (sofort) return los();
  warten[a.id] = setTimeout(los, 250); offen.set(a.id, los);
}
const offen = new Map();
const alleSichern = () => { for (const [id, los] of offen) if (warten[id]) { clearTimeout(warten[id]); los(); } offen.clear(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) alleSichern(); });
addEventListener('pagehide', alleSichern);

// ───────────────────────── Navigation ─────────────────────────
const hinweisWeg = () => { $('#hinweis').className = ''; };
function gehe(s) { hinweisWeg(); Z.weg.push(s); history.pushState({ n: Z.weg.length }, ''); male(); scrollTo(0, 0); }
const zurueck = () => Z.weg.length > 1 ? history.back() : male();
// Geräte, die nur angesehen und nicht ausgefüllt wurden, nicht als „angefangen“ zurücklassen
function raeumeAuf() {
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
const angefangen = a => Object.keys(a.erf.ne).length > 0 || !!a.erf.memo;
const vorErledigt = g => +g.STATUS > 0;
function neFortschritt(a, n) { const e = a.erf.ne[n.id]; const soll = n.geraete.filter(g => !vorErledigt(g)).length, ist = n.geraete.filter(g => !vorErledigt(g) && eintrag(a, n.id, g)?.ok).length; return { soll, ist, extra: (e?.geraete || []).filter(g => g.art !== 'bestand').length }; }
// Nutzeinheit gilt als fertig, sobald alle vorhandenen Geräte erledigt sind; ein gesetzter Nachtermin bleibt bestehen
function neNachfuehren(a, nr) {
  const n = neListe(a).find(x => x.id === nr), e = erfNe(a, nr), f = neFortschritt(a, n);
  e.datum = K.datumZeit(new Date()); e.code ??= ''; e.memo ??= '';
  if (f.soll && f.ist === f.soll && !e.geraete.some(g => !g.ok)) { e.stat = 1; if (e.code === 'N001') e.code = ''; } else if (+e.stat === 1 || e.stat == null) e.stat = 0;
}
const jetztDatum = () => K.datum(new Date());

// ───────────────────────── Bausteine ─────────────────────────
const kopf = (t, u = '', rechts = '') => `<header><button class="zur" data-t="zurueck" aria-label="Zurück">‹</button><div class="kt"><h1>${esc(t)}</h1>${u ? `<p>${esc(u)}</p>` : ''}</div>${rechts}</header>`;
const feld = (n, l, v = '', o = {}) => `<label class="f ${o.k || ''}"><span>${esc(l)}</span>${o.mehr ? `<textarea data-f="${n}" rows="2">${esc(v)}</textarea>` : `<input data-f="${n}" value="${esc(v)}" type="${o.typ || 'text'}" ${o.modus ? `inputmode="${o.modus}"` : ''} ${o.max ? `maxlength="${o.max}"` : ''} autocomplete="off" autocapitalize="${o.gross || 'off'}" ${o.ph ? `placeholder="${esc(o.ph)}"` : ''}>`}${o.info ? `<small>${esc(o.info)}</small>` : ''}</label>`;
const auswahl = (n, l, v, opt, o = {}) => { const liste = opt.map(x => Array.isArray(x) ? x : [x, x]); if (v && !liste.some(x => x[0] === v)) liste.push([v, v]); return `<label class="f ${o.k || ''}"><span>${esc(l)}</span><select data-f="${n}">${o.leer === false ? '' : `<option value="">${esc(o.leer || 'Bitte wählen')}</option>`}${liste.map(([w, t]) => `<option value="${esc(w)}" ${w === String(v ?? '') ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`; };
const wahl = (n, l, v, opt) => `<fieldset class="wahl"><legend>${esc(l)}</legend>${opt.map(([w, t]) => `<label><input type="radio" name="${n}" data-f="${n}" value="${w}" ${String(v ?? '') === String(w) ? 'checked' : ''}><span>${esc(t)}</span></label>`).join('')}</fieldset>`;
const marke = (t, art) => `<span class="marke ${art}">${esc(t)}</span>`;
const neMarke = s => marke(['Offen', 'Fertig', 'Nachtermin', 'Manuell fertig'][s] || 'Offen', ['', 'gut', 'warn', 'gut'][s] || '');
const geraetMarke = g => !g ? marke('Offen', '') : !g.ok ? marke('Angefangen', 'warn') : +g.status === 5 ? marke('Nicht möglich', 'warn') : +g.status === 4 ? marke('Erfasst', 'gut') : +g.status === 2 ? marke('Ausgebaut', 'gut') : marke('Fertig', 'gut');
const fotoFeld = (g, pfad, l, max, art = '') => `<div class="fotos"><span class="fl">${esc(l)}</span><div class="fr">${(g || []).map((x, i) => x?.f ? `<button class="foto" data-t="fotoAuf" data-p="${pfad}" data-i="${i}" aria-label="Foto ansehen"><img data-foto="${esc(x.f)}" alt=""></button>` : '').join('')}${(g || []).filter(x => x?.f).length < max ? `<label class="fneu"><input type="file" accept="image/*" capture="environment" data-foto-neu="${pfad}" data-art="${art}"><span>Foto aufnehmen</span></label>` : ''}</div></div>`;
const codes = art => (Z.stamm?.[art] || []).map(([c, t]) => [c, c + ' ' + t]);
const raeume = () => (Z.stamm?.raum || []).map(([c, t]) => [c, t + ' (' + c + ')']);

// ───────────────────────── Seite: Auftragsliste ─────────────────────────
function terminText(d) { const k = d.kopf; for (const i of [3, 2, 1]) if (k['T' + i + '_DATE']) return k['T' + i + '_DATE'] + (k['T' + i + '_TIME'] ? ', ' + k['T' + i + '_TIME'] : ''); return ''; }
const terminSort = d => { const t = terminText(d); return t ? K.datumIso(t.slice(0, 10)) + t.slice(10) : '9999'; };
function seiteListe() {
  const q = Z.suche.toLowerCase();
  const alle = Z.auftraege.map(a => ({ a, d: lese(a) })).filter(({ a, d }) => !q || (a.datei + ' ' + d.anlage.AL_STREET + ' ' + d.anlage.AL_ORT + ' ' + d.kopf.DESC + ' ' + d.ne.map(n => n.NU_NAME + ' ' + n.geraete.map(g => K.kurzNr(g.NR)).join(' ')).join(' ')).toLowerCase().includes(q));
  const aktiv = alle.filter(x => !x.a.rueck).sort((x, y) => terminSort(x.d) < terminSort(y.d) ? -1 : 1), weg = alle.filter(x => x.a.rueck).sort((x, y) => y.a.rueck.zeit - x.a.rueck.zeit);
  const karte = ({ a, d }) => { const ne = neListe(a), fertig = ne.filter(n => neWert(a, n).stat > 0).length;
    return `<button class="karte" data-t="auftrag" data-id="${esc(a.id)}"><div class="z1"><b>${esc(d.anlage.AL_STREET || d.kopf.DESC || d.kopf.NR)}</b>${a.rueck ? marke(a.rueck.status === 'gesendet' ? 'Gesendet' : a.rueck.status === 'datei' ? 'Als Datei gespeichert' : 'Wartet auf Versand', a.rueck.status === 'wartet' ? 'warn' : 'gut') : angefangen(a) ? marke('In Arbeit', 'blau') : ''}</div>
      <p>${esc([d.anlage.AL_PLZ, d.anlage.AL_ORT].filter(Boolean).join(' '))}</p><p class="mut">${esc(d.typ.name)} · ${esc(d.kopf.NR)}${a.rest ? ' · Rest' : ''}</p>
      <div class="z2"><span>${terminText(d) ? esc(terminText(d)) : 'Ohne Termin'}</span><span>${fertig} von ${ne.length} NE</span></div><div class="bal"><i style="width:${ne.length ? Math.round(fertig / ne.length * 100) : 0}%"></i></div></button>`; };
  return `<header><div class="kt"><h1>Montage</h1><p>${Z.ich ? esc(Z.ich.name || '') : S.verbunden() ? 'Nicht angemeldet' : 'Ohne Server'}${Z.einst.monteurNr ? ' · Monteur ' + esc(Z.einst.monteurNr) : ''}</p></div><button class="rund" data-t="holen" ${Z.laedt ? 'disabled' : ''}>${Z.laedt ? 'Lädt …' : 'Aktualisieren'}</button><button class="rund" data-t="einst">Einstellungen</button></header>
  <main>${!Z.stamm || Z.stamm.beispiel ? `<div class="tipp warn"><b>Gerätekatalog fehlt.</b> Ohne Stammdaten gibt es keine Räume, Codes und Gerätetypen. <button class="link" data-t="einst">Jetzt laden</button></div>` : ''}${!Z.einst.monteurNr ? `<div class="tipp warn"><b>Monteur-Nummer fehlt.</b> Sie wird für den Rücklauf an AbSys gebraucht. <button class="link" data-t="einst">Eintragen</button></div>` : ''}
  ${Z.auftraege.length > 3 ? `<input class="suche" data-suche placeholder="Adresse, Auftrag, Name oder Gerätenummer" value="${esc(Z.suche)}">` : ''}
  <div id="treffer">${aktiv.map(karte).join('') || (q ? '<p class="leer">Nichts gefunden.</p>' : `<div class="leer"><p>Keine offenen Aufträge auf diesem Gerät.</p><button class="b" data-t="demo">Beispielauftrag ausprobieren</button></div>`)}${weg.length ? `<h2>Abgeschlossen</h2>${weg.map(karte).join('')}` : ''}</div>
  <label class="b zweit datei">Auftrag aus XML-Datei laden<input type="file" accept=".xml,text/xml,application/xml" multiple data-xml></label></main>`;
}

// ───────────────────────── Seite: Auftrag ─────────────────────────
const tel = t => { const n = String(t || '').replace(/[^\d+]/g, ''); return n.length > 4 ? `<a href="tel:${n}">${esc(t)}</a>` : esc(t); };
function seiteAuftrag() {
  const a = auftrag(), d = lese(a), l = d.anlage, adr = [l.AL_STREET, [l.AL_PLZ, l.AL_ORT].filter(Boolean).join(' ')].filter(Boolean).join(', '), q = (hier().q || '').toLowerCase();
  const zeile = (n, v) => v ? `<dt>${esc(n)}</dt><dd>${v}</dd>` : '';
  const ne = neListe(a).filter(n => !q || (n.id + ' ' + neWert(a, n).name + ' ' + neWert(a, n).lage + ' ' + n.geraete.map(g => K.kurzNr(g.NR)).join(' ')).toLowerCase().includes(q));
  return kopf(l.AL_STREET || d.kopf.NR, d.typ.name + ' · ' + d.kopf.NR) + `<main>${a.rueck ? rueckInfo(a) : ''}
  <details class="block" ${angefangen(a) ? '' : 'open'}><summary>Auftragsdaten</summary><dl>${zeile('Adresse', adr && `<a href="https://maps.google.com/?q=${encodeURIComponent(adr)}" target="_blank" rel="noopener">${esc(adr)}</a>`)}${zeile('Termin', esc(terminText(d)))}${zeile('Auftrag', esc(d.kopf.DESC))}${zeile('Arbeiten', esc(d.kopf.ARBEIT))}${zeile('Hinweis', esc(l.AL_REMARK_AUFTR))}${zeile('Hausmeister', [esc(l.AL_HM_NAME), tel(l.AL_HM_TELE)].filter(Boolean).join(', '))}${zeile('Verwaltung', [esc(d.hv.HV_NAME), tel(d.hv.HV_TELEFON)].filter(Boolean).join(', '))}${zeile('Bearbeiter', [esc(d.kopf.SB_NAME), tel(d.kopf.SB_TELE)].filter(Boolean).join(', '))}</dl>
  ${d.material.length ? `<h3>Material</h3><ul class="mat">${d.material.map(m => `<li><b>${esc(m.ZA_ANZ)} ×</b> ${esc(m.ZE_HERSTZ || m.ZA_DESC)}</li>`).join('')}</ul>` : ''}</details>
  ${lese(a).ne.length > 6 ? `<input class="suche" data-nesuche placeholder="Nutzeinheit, Name oder Gerätenummer" value="${esc(hier().q || '')}">` : ''}
  <div id="treffer">${ne.map(n => { const w = neWert(a, n), f = neFortschritt(a, n); return `<button class="karte ne" data-t="ne" data-ne="${esc(n.id)}"><div class="z1"><b>${esc(n.id)}${w.lage ? ' · ' + esc(w.lage) : ''}</b>${neMarke(w.stat)}</div><p>${esc(w.name || 'Ohne Namen')}</p><p class="mut">${f.soll ? f.ist + ' von ' + f.soll + ' Geräten erledigt' : n.geraete.length ? n.geraete.length + ' Geräte, bereits erledigt' : 'Keine Geräte im Auftrag'}${f.extra ? ' · ' + f.extra + ' zusätzlich' : ''}</p></button>`; }).join('') || '<p class="leer">Nichts gefunden.</p>'}</div>
  ${a.rueck ? '' : `<button class="b zweit" data-t="neNeu">Nutzeinheit hinzufügen</button>${feld('memo', 'Bemerkung zum Auftrag', a.erf.memo, { mehr: 1 })}`}</main>${a.rueck ? '' : `<footer><button class="b" data-t="abschluss">Auftrag abschließen</button></footer>`}`;
}
const rueckInfo = a => `<div class="tipp ${a.rueck.status === 'wartet' ? 'warn' : 'gut'}"><b>${a.rueck.status === 'gesendet' ? 'An das Büro gesendet.' : a.rueck.status === 'datei' ? 'Als Datei gespeichert.' : 'Fertig, aber noch nicht gesendet.'}</b> ${esc(new Date(a.rueck.zeit).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }))}${a.rueck.fehler ? `<br>${esc(a.rueck.fehler)}` : ''}<div class="reihe">${a.rueck.status !== 'gesendet' && Z.ich ? `<button class="b sm" data-t="nochmal">Jetzt senden</button>` : ''}<button class="b zweit sm" data-t="zipTeilen">Als ZIP speichern</button>${a.rueck.teil ? '' : `<button class="b zweit sm" data-t="wiederAuf">Wieder öffnen</button>`}<button class="b zweit sm" data-t="weg">Vom Gerät löschen</button></div></div>`;

// ───────────────────────── Seite: Nutzeinheit ─────────────────────────
function seiteNe() {
  const a = auftrag(), nr = hier().ne, n = neListe(a).find(x => x.id === nr), w = neWert(a, n), e = a.erf.ne[nr] || { geraete: [] }, rwm = lese(a).typ.rwm, zu = !!a.rueck;
  const alt = n.geraete.map(g => { const x = eintrag(a, nr, g); return `<button class="karte ger" data-t="geraet" data-id="${esc(g.id)}"><div class="z1"><b>${esc(K.stypVon(g.TYP) || g.STYP)} ${esc(nrText(g.NR))}</b>${vorErledigt(g) && !x ? marke('Bereits erledigt', 'gut') : geraetMarke(x)}</div><p>${esc([raumName(x?.raum ?? g.RAUM), g.ZI].filter(Boolean).join(' '))}${g.DESCM || g.DESC ? ' · ' + esc(g.DESCM || g.DESC) : ''}</p>${x?.zt?.nr ? `<p class="neu">Neu: ${esc(nrText(x.zt.nr))}</p>` : ''}${g.AUFGABEM ? `<p class="auf">${esc(g.AUFGABEM)}</p>` : ''}</button>`; }).join('');
  const neu = e.geraete.filter(g => g.art !== 'bestand').map(g => `<button class="karte ger" data-t="geraetNeu" data-uid="${g.uid}"><div class="z1"><b>${esc(K.stypVon(g.typ))} ${esc(nrText(g.nr))}</b>${geraetMarke(g)}</div><p>${esc(g.art === 'alt' ? 'Vor Ort aufgenommen' : 'Neu eingebaut')} · ${esc(raumName(g.raum))}</p>${g.zt?.nr ? `<p class="neu">Neu: ${esc(nrText(g.zt.nr))}</p>` : ''}</button>`).join('');
  const besuche = [0, 1, 2, 3, 4].map(i => e.tm?.[i]?.date ? e.tm[i] : n.tm[i]?.date ? n.tm[i] : null).filter(Boolean);
  return kopf('NE ' + nr + (w.lage ? ' · ' + w.lage : ''), w.name, neMarke(w.stat)) + `<main>
  ${besuche.length ? `<div class="tipp warn"><b>Nicht angetroffen:</b> ${besuche.map(t => esc(t.date)).join('; ')}</div>` : ''}
  <details class="block"><summary>Nutzer und Lage</summary><p class="anruf">${w.tele ? tel(w.tele) : 'Keine Telefonnummer'}</p>${zu ? '' : feld('name', 'Name', w.name, { gross: 'words' }) + feld('tele', 'Telefon', w.tele, { typ: 'tel' }) + `<label class="f"><span>Lage</span><input data-f="lage" list="lagen" value="${esc(w.lage)}" autocomplete="off"></label><datalist id="lagen">${(Z.stamm?.lage || []).map(([c, t]) => `<option value="${esc(c)}">${esc(t)}</option>`).join('')}</datalist>`}</details>
  ${alt || neu ? alt + neu : '<p class="leer">Noch keine Geräte erfasst.</p>'}
  ${zu ? '' : `<div class="reihe drei">${rwm ? '' : `<button class="b zweit" data-t="dazu" data-art="alt">Altes Gerät aufnehmen</button><button class="b zweit" data-t="dazu" data-art="neu">Neues Gerät ohne Vorgänger</button>`}<button class="b zweit" data-t="dazu" data-art="rwm">Rauchmelder einbauen</button></div>
  <section class="block"><h2>Abschluss der Nutzeinheit</h2>${auswahl('code', 'Code', e.code ?? '', codes('codeNe'), { leer: 'Kein Code' })}${feld('memo', 'Bemerkung', e.memo ?? '', { mehr: 1 })}</section>`}</main>
  ${zu ? '' : `<footer class="zwei">${w.stat > 0 && e.datum ? '<button class="b zweit" data-t="neAuf">Wieder öffnen</button>' : '<button class="b zweit" data-t="nichtDa">Nicht angetroffen</button>'}<button class="b" data-t="neFertig">${w.stat > 0 ? 'Weiter' : 'NE abschließen'}</button></footer>`}`;
}

// ───────────────────────── Seite: Gerät ─────────────────────────
const ger = () => { const h = hier(), a = auftrag(), l = a.erf.ne[h.ne]?.geraete || []; return h.uid ? l.find(x => x.uid === h.uid) : l.find(x => x.art === 'bestand' && x.id === h.id); };
const origin = () => { const h = hier(); return h.id ? neListe(auftrag()).find(n => n.id === h.ne)?.geraete.find(g => g.id === h.id) : null; };
const istRwm = (g, o) => g.art === 'rwm' || (o?.TYP || g.typ) === '1500';
function neuTeil(z, typ, pfad, rwm) {
  const p = pfad ? pfad + '.' : '';
  return `<div class="nummer">${feld(p + 'nr', 'Gerätenummer', K.kurzNr(z.nr), { modus: 'numeric', max: rwm ? 12 : 9 })}<button class="b" data-t="scan" data-p="${pfad}">Scannen</button></div>
  ${rwm ? feld(p + 'name', 'Gerät', z.name) : `<div class="f"><span>Gerätetyp</span><button class="waehle" data-t="katalog" data-p="${pfad}" data-typ="${typ}">${z.name ? `<b>${esc(z.name)}</b><small>${esc(z.herst)}</small>` : 'Gerätetyp wählen'}</button></div>`}
  <div class="paar">${feld(p + 'einbau', 'Einbaudatum', K.datumIso(z.einbau), { typ: 'date' })}${rwm ? feld(p + 'bis', 'Austausch bis', z.bis, { modus: 'numeric', max: 4 }) : feld(p + 'stand', 'Einbaustand', z.stand, { modus: 'decimal' })}</div>
  <div class="paar">${auswahl(p + 'raum', 'Raum', z.raum, raeume())}${rwm ? feld(p + 'zi', 'Zimmer-Nr.', z.zi, { max: 10 }) : feld(p + 'ejahr', 'Eichjahr', z.ejahr, { modus: 'numeric', max: 4 })}</div>
  ${typ === '200' ? wahl(p + 'hzww', 'Misst', z.hzww, [[1, 'Heizung'], [2, 'Warmwasser'], [3, 'Beides']]) : ''}${typ === '200' || typ === '210' ? wahl(p + 'bauart', 'Bauart', z.bauart, [[1, 'Kompakt'], [2, 'Split']]) : ''}
  ${rwm ? '' : `<details class="mini"><summary>Funkmodul und Hinweis</summary>${feld(p + 'modul', 'Funkmodul-Nummer', z.modul, { modus: 'numeric' })}${feld(p + 'hinw', 'Hinweis', z.hinw)}</details>`}
  ${fotoFeld(z.fotos, p + 'fotos', 'Foto neues Gerät', 2, rwm ? 'RWM' : '')}`;
}
function hkTeil(g) {
  const h = g.hk || {}, F = Object.fromEntries((h.fm || '').split(';').filter(Boolean).map(x => x.split('=')));
  return `<details class="block" ${g.hk ? 'open' : ''}><summary>Heizkörper-Aufmaß</summary><button class="b zweit sm" data-t="hkVorher">Vom letzten Heizkörper übernehmen</button>
  ${auswahl('hk.grp', 'Heizkörpergruppe', h.grp, Object.entries(K.HK_GRUPPEN))}<label class="f"><span>Heizkörperart</span><input data-f="hk.art" list="hkart" value="${esc(h.art)}" autocomplete="off"></label><datalist id="hkart">${(K.HK_ARTEN[h.grp] || []).map(x => `<option value="${x}">`).join('')}</datalist>
  <div class="paar drei">${feld('hk.lang', 'Baulänge', h.lang, { modus: 'decimal' })}${feld('hk.hoch', 'Bauhöhe', h.hoch, { modus: 'decimal' })}${feld('hk.tief', 'Bautiefe', h.tief, { modus: 'decimal' })}</div>
  <div class="paar drei">${feld('hk.g', 'Sickenteilung', h.g)}${feld('hk.h', 'Nabenabstand', h.h)}${feld('hk.i', 'Zusatzmaß', h.i)}</div>
  <div class="paar">${feld('hk.j', 'Hersteller', h.j)}${feld('hk.modell', 'Modell', h.modell)}</div>
  <div class="paar">${auswahl('hk.l', 'Montagepunkt', h.l, K.HK_MONTAGE)}${auswahl('hk.ahkv', 'HKV am Heizkörper', h.ahkv, ['1', '2', '3', '4'], { leer: false })}</div>
  ${fotoFeld(h.fotos, 'hk.fotos', 'Fotos Heizkörper', 4, 'HK')}
  <details class="mini"><summary>Formmerkmale F01 bis F10</summary><div class="fm">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(i => feld('fm.F' + i, 'F' + String(i).padStart(2, '0'), F['F' + i], { modus: 'numeric', max: 2 })).join('')}</div><label class="haken"><input type="checkbox" data-f="fm.X1" ${F.X1 === '1' ? 'checked' : ''}> Fernfühler</label>${feld('hk.cmid', 'CMID, falls bekannt', h.cmid)}</details>${feld('hk.bem', 'Bemerkung zum Aufmaß', h.bem)}</details>`;
}
function seiteGeraet() {
  const g = ger(), o = origin(), rwm = istRwm(g, o), s = +g.status, typ = o?.TYP || g.typ, a = auftrag();
  const aus = s === 1 || s === 2, ein = s === 1 || s === 3, neuNur = g.art === 'neu' || g.art === 'rwm';
  const titel = o ? (K.stypVon(typ) || o.STYP) + ' ' + nrText(o.NR) : { alt: 'Altes Gerät', neu: 'Neues Gerät', rwm: 'Rauchmelder' }[g.art];
  const p = K.pruefeGeraet(lese(a), a.erf, hier().ne, g), zeige = hier().geprueft || g.ok;
  const bits = o ? +(o.AUFGABEB || 0) : 0, zko = lese(a).kopf.TYP === '12';
  const statusWahl = (o || g.art === 'alt') ? wahl('status', 'Was wurde gemacht?', g.status, [1, 2, 3, 4, 5].filter(x => g.art !== 'alt' || x !== 3).map(x => [x, rwm && x === 4 ? 'Nicht nötig, alles in Ordnung' : K.STATUS[x]])) : '';
  return kopf(titel, 'NE ' + hier().ne) + `<main>
  ${o ? `<section class="block kompakt"><p>${esc(o.DESCM || o.DESC || '')}</p><p class="mut">${esc(raumName(o.RAUM))}${o.ZI ? ' ' + esc(o.ZI) : ''}${o.EINBAU ? ' · eingebaut ' + esc(o.EINBAU) : ''}${o.EJAHR ? ' · Eichjahr ' + esc(o.EJAHR) : ''}</p>${o.ABL_STD ? `<p>Letzte Ablesung: <b>${esc(o.ABL_STD.replace('.', ','))}</b> ${esc(o.UNIT)} am ${esc(o.ABL_DATE)}</p>` : ''}${o.MODUL_NR ? `<p class="mut">Funkmodul ${esc(o.MODUL_NR)}</p>` : ''}${o.HINW ? `<p class="mut">Hinweis: ${esc(o.HINW)}</p>` : ''}</section>` : ''}
  ${o?.AUFGABEM || bits ? `<div class="tipp warn"><b>Aufgabe:</b> ${esc([o.AUFGABEM, ...Object.entries(rwm ? K.ZKO_AUFGABEN_RWM : K.ZKO_AUFGABEN).filter(([i]) => bits >> i & 1).map(x => x[1])].filter(Boolean).join(', '))}</div>` : ''}
  ${g.art === 'alt' ? `<section class="block"><h2>Altes Gerät</h2>${auswahl('typ', 'Art', g.typ, Object.values(K.GERAETE).filter(x => x.typ !== '1500').map(x => [x.typ, x.name]), { leer: false })}${feld('nr', 'Gerätenummer', K.kurzNr(g.nr), { max: 9 })}<div class="f"><span>Gerätetyp</span><button class="waehle" data-t="katalog" data-p="" data-typ="${g.typ}">${g.name ? `<b>${esc(g.name)}</b><small>${esc(g.herst)}</small>` : 'Gerätetyp wählen'}</button></div><div class="paar">${auswahl('raum', 'Raum', g.raum, raeume())}${feld('ejahr', 'Eichjahr', g.ejahr, { modus: 'numeric', max: 4 })}</div></section>` : ''}
  ${neuNur ? `<section class="block"><h2>Einbau</h2>${g.art === 'neu' ? auswahl('typ', 'Art', g.typ, Object.values(K.GERAETE).filter(x => x.typ !== '1500').map(x => [x.typ, x.name]), { leer: false }) : ''}${neuTeil(g, g.typ, '', rwm)}</section>` : statusWahl}
  ${aus ? `<section class="block"><h2>Ausbau</h2><div class="paar">${rwm ? '' : feld('stand', 'Ausbaustand', g.stand, { modus: 'decimal', k: 'gross' })}${feld('ausbau', 'Ausbaudatum', K.datumIso(g.ausbau), { typ: 'date' })}</div>${auswahl('grund', 'Ausbaugrund', g.grund, rwm ? K.AUSBAU_GRD_RWM : K.AUSBAU_GRD)}${fotoFeld(g.fotos, 'fotos', 'Foto altes Gerät', 2, rwm ? 'RWM' : '')}</section>` : ''}
  ${!neuNur && s >= 4 ? `<section class="block"><h2>Dokumentation</h2>${g.art === 'bestand' && !rwm ? auswahl('raum', 'Raum', g.raum ?? o.RAUM, raeume()) : ''}${g.art === 'alt' ? feld('hinw', 'Aktueller Stand oder Hinweis', g.hinw) : ''}${fotoFeld(g.fotos, 'fotos', 'Foto', 2, rwm ? 'RWM' : '')}</section>` : ''}
  ${!neuNur && ein && g.zt ? `<section class="block"><h2>Einbau neues Gerät</h2>${neuTeil(g.zt, typ, 'zt', rwm)}</section>` : ''}
  ${!neuNur && !rwm && s && s !== 3 ? `<details class="block" ${g.stichWert ? 'open' : ''}><summary>Stichtagswert</summary><div class="paar">${feld('stichWert', 'Wert am Stichtag', g.stichWert, { modus: 'decimal' })}${feld('stichDatum', 'Stichtag', K.datumIso(g.stichDatum), { typ: 'date' })}</div></details>` : ''}
  ${typ === '100' && (s || neuNur) ? hkTeil(g) : ''}
  ${s || neuNur ? `<section class="block"><h2>Bemerkung</h2>${auswahl('code', 'Code', g.code, codes(rwm ? 'codeRm' : 'codeMe'), { leer: 'Kein Code' })}${feld('memo', 'Bemerkung', g.memo, { mehr: 1 })}${zko && o ? feld('antwort', 'Antwort an das Büro', g.antwort, { mehr: 1 }) + `<fieldset class="haken"><legend>Durchgeführt</legend>${Object.entries(rwm ? K.ZKO_ANTWORTEN_RWM : K.ZKO_AUFGABEN).map(([i, t]) => `<label><input type="checkbox" data-bit="${i}" ${(+g.antwortBits || 0) >> i & 1 ? 'checked' : ''}> ${esc(t)}</label>`).join('')}</fieldset>` : ''}</section>` : ''}
  <div id="pruef">${zeige ? pruefHtml(p) : ''}</div><button class="link rot" data-t="verwerfen">${g.art === 'bestand' ? 'Eingaben zu diesem Gerät verwerfen' : 'Gerät löschen'}</button></main>
  <footer><button class="b" data-t="geraetFertig" ${s || neuNur ? '' : 'disabled'}>Gerät fertig</button></footer>`;
}
const pruefHtml = p => (p.fehler.length ? `<div class="tipp schlecht"><b>Noch zu ergänzen</b><ul>${p.fehler.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '') + (p.hinweise.length ? `<div class="tipp warn"><b>Bitte prüfen</b><ul>${p.hinweise.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '');

// ───────────────────────── Seite: Abschluss ─────────────────────────
function abschlussLage(a) {
  const d = lese(a), f = [], h = [], ne = neListe(a);
  for (const n of ne) {
    const e = a.erf.ne[n.id], w = neWert(a, n);
    for (const g of e?.geraete || []) { const name = 'NE ' + n.id + ', Gerät ' + nrText(g.nr || n.geraete.find(x => x.id === g.id)?.NR), p = K.pruefeGeraet(d, a.erf, n.id, g); if (!g.ok) f.push(name + ': ' + (p.fehler[0] || 'noch nicht als fertig bestätigt.')); else if (p.fehler.length) f.push(name + ': ' + p.fehler[0]); p.hinweise.forEach(x => h.push(name + ': ' + x)); }
    if (n.neu && !w.name) h.push('NE ' + n.id + ': Name fehlt.');
  }
  return { ne, fertig: ne.filter(n => neWert(a, n).stat > 0), offen: ne.filter(n => !neWert(a, n).stat), f, h };
}
function seiteAbschluss() {
  const a = auftrag(), l = abschlussLage(a), teil = hier().teil, d = lese(a), zahl = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, neu: 0 };
  Object.values(a.erf.ne).forEach(n => n.geraete.forEach(g => { if (g.art === 'neu' || g.art === 'rwm') zahl.neu++; else if (zahl[g.status] != null) zahl[g.status]++; }));
  const fehltNr = !Z.einst.monteurNr && !a.demo;
  return kopf('Auftrag abschließen', d.kopf.NR) + `<main><section class="block"><h2>Zusammenfassung</h2><dl class="zahlen"><dt>Nutzeinheiten fertig</dt><dd>${l.fertig.length} von ${l.ne.length}</dd>${Object.entries({ 1: 'Geräte getauscht', 2: 'Nur ausgebaut', 3: 'Nur eingebaut', 4: 'Nur erfasst', 5: 'Nicht möglich', neu: 'Zusätzlich eingebaut' }).filter(([k]) => zahl[k]).map(([k, t]) => `<dt>${t}</dt><dd>${zahl[k]}</dd>`).join('')}</dl></section>
  ${l.f.length ? `<div class="tipp schlecht"><b>Vor dem Abschluss ergänzen</b><ul>${l.f.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}${l.h.length ? `<details class="tipp warn"><summary><b>${l.h.length === 1 ? '1 Hinweis' : l.h.length + ' Hinweise'}</b></summary><ul>${l.h.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}
  ${l.offen.length ? `<div class="tipp warn"><b>${l.offen.length} Nutzeinheit${l.offen.length > 1 ? 'en' : ''} noch offen:</b> ${l.offen.slice(0, 12).map(n => esc(n.id)).join(', ')}${l.offen.length > 12 ? ' …' : ''}</div>` : ''}
  ${l.offen.length && l.fertig.length ? wahl('teil', 'Was soll gesendet werden?', teil ? 1 : 0, [[1, 'Nur bearbeitete Nutzeinheiten (auch Nachtermine), offene bleiben auf dem Gerät'], [0, 'Den ganzen Auftrag, auch mit offenen Nutzeinheiten']]) : ''}
  ${fehltNr ? `<div class="tipp schlecht"><b>Monteur-Nummer fehlt.</b> <button class="link" data-t="einst">Eintragen</button></div>` : ''}
  ${a.demo ? '<div class="tipp">Das ist ein Beispielauftrag. Er wird nicht gesendet, die Rücklauf-Datei können Sie ansehen und speichern.</div>' : !Z.ich ? '<div class="tipp">Ohne Anmeldung wird der Rücklauf als ZIP-Datei mit XML und Fotos gespeichert.</div>' : ''}</main>
  <footer><button class="b" data-t="senden" ${l.f.length || fehltNr ? 'disabled' : ''}>${Z.ich && !a.demo ? 'Abschließen und senden' : 'Abschließen'}</button></footer>`;
}

// ───────────────────────── Seite: Einstellungen ─────────────────────────
function seiteEinst() {
  const buero = ['verwalter', 'buero'].includes(Z.ich?.rolle);
  return kopf('Einstellungen') + `<main><section class="block"><h2>Anmeldung</h2>${Z.ich ? `<p><b>${esc(Z.ich.name)}</b></p><button class="b zweit sm" data-t="abmelden">Abmelden</button>` : S.verbunden() ? `${feld('email', 'E-Mail', '', { typ: 'email' })}${feld('pass', 'Passwort', '', { typ: 'password' })}<button class="b" data-t="anmelden">Anmelden</button><p class="mut">Dieselben Zugangsdaten wie in der Tourenplanung.</p>` : '<p>Keine Verbindung zur Tourenplanung eingerichtet. Aufträge können als XML-Datei geladen und als ZIP-Datei gespeichert werden.</p>'}</section>
  <section class="block"><h2>Monteur-Nummer in AbSys</h2>${buero && Z.ich.monteure?.length ? auswahl('monteurNr', 'Aufträge laden und melden für', Z.einst.monteurNr, Z.ich.monteure.map(m => [m.nr, m.name + ' (' + m.nr + ')'])) : Z.ich?.absys_nr ? `<p>${esc(Z.ich.absys_nr)} <span class="mut">(aus der Tourenplanung)</span></p>` : feld('monteurNr', 'Nummer', Z.einst.monteurNr, { modus: 'numeric', max: 6 })}</section>
  <section class="block"><h2>Stammdaten</h2>${Z.stamm ? `<p>Stand ${esc(Z.stamm.stand || 'unbekannt')}: ${Z.stamm.geraete.length} Gerätetypen, ${Z.stamm.raum.length} Räume.</p>` : '<p>Noch keine Stammdaten geladen.</p>'}<label class="b zweit datei">AbSys.XML laden<input type="file" accept=".xml,text/xml,application/xml" data-stamm></label><p class="mut">Übernommen werden nur Räume, Lagen, Codes und Gerätetypen. Passwörter und Lizenzdaten aus der Datei werden nicht gespeichert.${buero ? ' Als Büro geben Sie die Stammdaten damit für alle Monteure frei.' : ''}</p></section></main>`;
}

// ───────────────────────── Zeichnen ─────────────────────────
const SEITEN = { liste: seiteListe, auftrag: seiteAuftrag, ne: seiteNe, geraet: seiteGeraet, abschluss: seiteAbschluss, einst: seiteEinst };
const bildUrl = new Map();
function male() {
  const h = hier();
  if (h.a && !auftrag()) { Z.weg = [{ s: 'liste' }]; }
  if (hier().s === 'geraet' && !ger()) { Z.weg.pop(); }
  $('#app').innerHTML = SEITEN[hier().s](); $('#app').dataset.seite = hier().s; bilder();
}
function neuMalen() { const y = scrollY; male(); scrollTo(0, y); }
async function bilder(w = document) { for (const i of w.querySelectorAll('img[data-foto]')) { const f = i.dataset.foto; if (!bildUrl.has(f)) { const x = await DB.foto(f); if (x) bildUrl.set(f, URL.createObjectURL(x.blob)); } if (bildUrl.has(f)) i.src = bildUrl.get(f); else i.alt = 'Foto fehlt'; } }

const hol = (o, p) => p ? p.split('.').reduce((x, k) => x?.[k], o) : o;
function setz(o, p, v) { const t = p.split('.'), l = t.pop(); let x = o; for (const k of t) x = (x[k] ||= {}); x[l] = v; }

function neuesZt(o, rwm) { const b = { nr: '', einbau: jetztDatum(), raum: o.RAUM || '', zi: o.ZI || '', fotos: [], barcode: '' }; return rwm ? { ...b, name: o.DESC || '', artNr: o.ART_NR || '', lz: '10', bis: String(new Date().getFullYear() + 10), key: '' } : { ...b, stand: '0.000', ejahr: String(new Date().getFullYear()), ...geraetAls(o) }; }
// Ist für diese Geräteart genau ein Typ geplant, wird er vorgeschlagen
function geraetAls(o) { const p = geplant(auftrag(), o.TYP); return p.length === 1 ? { key: p[0].key, name: p[0].n, herst: p[0].h } : { key: '', name: '', herst: '' }; }
const geplant = (a, typ) => lese(a).material.filter(m => m.ZE_KEY).map(m => Z.stamm?.geraete.find(g => g.key === m.ZE_KEY && g.typ === typ)).filter(Boolean);

function geaendert(g) { g.ok = false; const a = auftrag(), e = a.erf.ne[hier().ne]; if (e && +e.stat === 1) e.stat = 0; merke(a); }

document.addEventListener('input', ev => {
  const t = ev.target;
  if (t.dataset.suche != null) { Z.suche = t.value; const d = document.createElement('div'); d.innerHTML = seiteListe(); $('#treffer').innerHTML = $('#treffer', d).innerHTML; return; }
  if (t.dataset.nesuche != null) { hier().q = t.value; const d = document.createElement('div'); d.innerHTML = seiteAuftrag(); $('#treffer').innerHTML = $('#treffer', d).innerHTML; return; }
  if (t.dataset.katsuche != null) { katalogListe(t.value); return; }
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
  if (s === 'abschluss') { hier().teil = v === '1'; return neuMalen(); }
  const a = auftrag();
  if (s === 'auftrag') { a.erf.memo = v; return merke(a); }
  if (s === 'ne') { const e = erfNe(a, hier().ne); e[f] = v; e.datum = K.datumZeit(new Date()); e.stat ??= 0; e.code ??= ''; e.memo ??= ''; return merke(a); }
  if (s !== 'geraet') return;
  const g = ger(), o = origin(), rwm = istRwm(g, o);
  if (/(^|\.)nr$/.test(f)) { v = v.trim() ? K.geraeteNr(v, rwm) : ''; const p = f.slice(0, -2) + 'barcode', alt = hol(g, p); if (alt && K.geraeteNr(K.barcode(alt)?.nr || '', rwm) !== v) setz(g, p, ''); }
  if (/(^|\.)(stand|stichWert)$/.test(f)) { const n = K.stand(v); if (n !== null) v = n; if (fertig) t.value = v; }
  if (f.startsWith('fm.')) { const F = Object.fromEntries((g.hk?.fm || '').split(';').filter(Boolean).map(x => x.split('='))); F[f.slice(3)] = v; setz(g, 'hk.fm', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(i => 'F' + i).concat('X1').filter(k => F[k]).map(k => k + '=' + F[k] + ';').join('')); }
  else setz(g, f, v);
  if (/^(hk|fm)\./.test(f)) { g.hk.ahkv ||= '1'; g.hk.zeit = Date.now(); }
  if (f === 'status') {
    if (+v === 1 || +v === 2) { g.ausbau ||= jetztDatum(); if (+v === 1 && !rwm) g.grund ||= ''; }
    if ((+v === 1 || +v === 3) && !g.zt) g.zt = neuesZt(o || { TYP: g.typ, RAUM: g.raum }, rwm);
  }
  if (f === 'typ') { g.styp = K.stypVon(v); Object.assign(g, { key: '', name: '', herst: '' }); if (g.zt) Object.assign(g.zt, { key: '', name: '', herst: '' }); }
  if (f === 'zt.einbau' && +g.status === 1) g.ausbau = v;
  geaendert(g);
  if (fertig && ['status', 'typ', 'hk.grp', 'zt.einbau'].includes(f)) neuMalen();
  else if (fertig && hier().geprueft) $('#pruef').innerHTML = pruefHtml(K.pruefeGeraet(lese(a), a.erf, hier().ne, g));
}

// ───────────────────────── Fotos ─────────────────────────
let letzteZeit = 0;
async function nimmFoto(pfad, art, datei) {
  if (!datei) return;
  const a = auftrag(), g = ger();
  try {
    const bild = await createImageBitmap(datei, { imageOrientation: 'from-image' }), k = Math.min(1, 1600 / Math.max(bild.width, bild.height)), c = document.createElement('canvas');
    c.width = Math.round(bild.width * k); c.height = Math.round(bild.height * k); c.getContext('2d').drawImage(bild, 0, 0, c.width, c.height); bild.close?.();
    const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.82));
    if (!blob) throw new Error('Bild konnte nicht umgewandelt werden');
    letzteZeit = Math.max(Date.now(), letzteZeit + 1);
    const f = K.fotoName(lese(a).datei, art, letzteZeit);
    await DB.speichereFoto({ f, auftrag: a.id, blob });
    const l = hol(g, pfad) || []; setz(g, pfad, [...l.filter(x => x?.f), { f, d: K.datumZeit(new Date()) }]);
    if (pfad === 'hk.fotos' && !g.hk.ahkv) g.hk.ahkv = '1';
    geaendert(g); await merke(a, true); neuMalen();
  } catch (e) { melde('Foto nicht gespeichert: ' + (e?.name === 'QuotaExceededError' ? 'Speicher voll.' : e?.message || e), 'schlecht'); }
}

// ───────────────────────── Gerätekatalog ─────────────────────────
let kat = null;
function katalogListe(q = '') {
  const w = q.toLowerCase().split(/\s+/).filter(Boolean), alle = (Z.stamm?.geraete || []).filter(g => g.typ === kat.typ), passt = g => w.every(x => (g.n + ' ' + g.h + ' ' + g.art).toLowerCase().includes(x));
  const zeile = g => `<button class="kz" data-t="katWahl" data-key="${esc(g.key)}"><b>${esc(g.n)}</b><small>${esc(g.h)}${g.funk ? ' · Funk' : ''}</small></button>`, gr = (t, l) => l.length ? `<h3>${t}</h3>${l.map(zeile).join('')}` : '';
  const plan = geplant(auftrag(), kat.typ).filter(passt), zul = Z.zuletzt.map(k => alle.find(g => g.key === k)).filter(g => g && !plan.includes(g) && passt(g)).slice(0, 5), rest = alle.filter(g => passt(g) && !plan.includes(g) && !zul.includes(g));
  $('#katl').innerHTML = gr('Im Auftrag geplant', plan) + gr('Zuletzt verwendet', zul) + gr('Alle', rest) || '<p class="leer">Kein Gerätetyp gefunden.</p>';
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
  if (!S.verbunden() || !(await S.sitzung().catch(() => null))) { if (!leise) { melde('Bitte zuerst anmelden.', 'schlecht'); gehe({ s: 'einst' }); } return; }
  Z.laedt = true; if (hier().s === 'liste') male();
  try {
    Z.ich = await S.ich(); await DB.setzeWert('ich', Z.ich);
    if (Z.ich.rolle === 'monteur' && Z.ich.absys_nr) { Z.einst.monteurNr = String(Z.ich.absys_nr); await DB.setzeWert('einst', Z.einst); }
    else if (!Z.einst.monteurNr && Z.ich.absys_nr) { Z.einst.monteurNr = String(Z.ich.absys_nr); await DB.setzeWert('einst', Z.einst); }
    const st = await S.stammdaten(); if (st?.geraete?.length) { Z.stamm = st; await DB.setzeWert('stamm', st); }
    await sendeWartende();
    let neu = 0; const probleme = [];
    if (Z.einst.monteurNr) {
      const l = await S.auftraege(Z.einst.monteurNr) || [];
      for (const x of l) try { if (nimmAuftrag(x.inhalt, x.datei, { serverId: x.id, rest: x.rest }) === 'neu') neu++; } catch (e) { probleme.push(x.datei + ': ' + e.message); }
      // Im Büro zurückgezogene, noch unberührte Aufträge verschwinden vom Gerät
      const da = new Set(l.map(x => x.id));
      for (const a of [...Z.auftraege]) if (a.serverId && !a.rueck && !Z.auftraege.some(x => x.datei === a.datei && x.rueck?.status === 'wartet') && !angefangen(a) && !da.has(a.serverId)) { Z.auftraege = Z.auftraege.filter(x => x !== a); await DB.loescheAuftrag(a.id); }
    }
    if (probleme.length) melde(probleme.join(' '), 'schlecht'); else if (!leise) melde(neu ? neu + (neu === 1 ? ' neuer Auftrag.' : ' neue Aufträge.') : 'Alles aktuell.', 'gut');
  } catch (e) { if (!leise) melde(e.message, 'schlecht'); }
  Z.laedt = false; if (['liste', 'einst'].includes(hier().s)) neuMalen();
}
async function schliesseAb() {
  const a = auftrag(), l = abschlussLage(a); if (l.f.length) return neuMalen();
  const teil = !!hier().teil && l.offen.length > 0 && l.fertig.length > 0, jetzt = new Date();
  const r = K.erzeugeRuecklauf(a.xml, a.erf, { mitaNr: Z.einst.monteurNr || (a.demo ? '99' : ''), jetzt, datei: a.datei, teil });
  const rueck = { ...r, fotos: K.fotosImXml(r.xml).filter(f => f.startsWith(K.basisName(a.datei) + '-')), teil, zeit: +jetzt, status: 'wartet', mitaNr: Z.einst.monteurNr, serverId: a.serverId };
  // Fotos aus einem früheren Durchgang liegen nicht auf diesem Gerät und müssen auch nicht erneut übertragen werden
  const da = []; for (const f of rueck.fotos) if (await DB.foto(f)) da.push(f); rueck.fotos = da;
  if (teil) {
    const rest = K.restAuftrag(a.xml, a.erf); rueck.rest = rest.xml;
    const erf = K.leer(); for (const n of l.offen) if (a.erf.ne[n.id]) erf.ne[n.id] = a.erf.ne[n.id];
    const fertig = { ...a, id: r.datei, rueck }; await DB.speichereAuftrag(fertig);
    for (const f of rueck.fotos) { const x = await DB.foto(f); await DB.speichereFoto({ ...x, auftrag: fertig.id }); }
    Z.auftraege.push(fertig); Object.assign(a, { xml: rest.xml, erf, rest: true });
    await merke(a, true); Z.weg = [{ s: 'liste' }, { s: 'auftrag', a: fertig.id }];
  } else { a.rueck = rueck; await merke(a, true); Z.weg = [{ s: 'liste' }, { s: 'auftrag', a: a.id }]; }
  male(); scrollTo(0, 0);
  if (Z.ich && !a.demo) await versende(auftrag());
}
async function versende(a) {
  const r = a.rueck; if (!r || r.laeuft) return; r.laeuft = true;
  try { await S.sende(r, DB.foto); r.status = 'gesendet'; r.fehler = ''; melde('Gesendet.', 'gut'); } catch (e) { r.fehler = e.message + ' Wird automatisch erneut versucht.'; }
  delete r.laeuft; await merke(a, true); if (['auftrag', 'liste'].includes(hier().s)) neuMalen();
}
async function sendeWartende() { for (const a of Z.auftraege) if (a.rueck?.status === 'wartet' && !a.demo) await versende(a); }
addEventListener('online', () => { if (Z.ich) sendeWartende(); });
async function alsZip(a) {
  const enc = new TextEncoder(), l = [{ name: a.rueck.datei, daten: enc.encode(a.rueck.xml) }];
  for (const f of a.rueck.fotos) { const x = await DB.foto(f); if (x) l.push({ name: f, daten: new Uint8Array(await x.blob.arrayBuffer()) }); }
  const name = a.rueck.datei.replace(/\.XML$/i, '.zip'), b = zip(l), datei = new File([b], name, { type: 'application/zip' });
  if (/Android|iPhone|iPad/i.test(navigator.userAgent) && navigator.canShare?.({ files: [datei] })) { try { await navigator.share({ files: [datei], title: name }); } catch (e) { if (e.name === 'AbortError') return; throw e; } }
  else { const x = document.createElement('a'); x.href = URL.createObjectURL(b); x.download = name; x.click(); setTimeout(() => URL.revokeObjectURL(x.href), 60000); }
  if (a.rueck.status === 'wartet' && !Z.ich) { a.rueck.status = 'datei'; await merke(a, true); neuMalen(); }
}
const frage = (t, ja, f) => { blatt(`<h2>${esc(t)}</h2><div class="reihe zwei"><button class="b zweit" data-t="blattZu">Abbrechen</button><button class="b" data-t="ja">${esc(ja)}</button></div>`); frage.f = f; };

// ───────────────────────── Tasten ─────────────────────────
const TUN = {
  zurueck, blattZu, ja: () => { blattZu(); frage.f?.(); },
  einst: () => gehe({ s: 'einst' }), holen: () => holen(),
  demo: async () => { if (!Z.stamm) Z.stamm = DEMO_STAMM; nimmAuftrag(DEMO_AUFTRAG, 'ZTA-A-2026-9001.XML', { demo: true, ersetzen: true }); male(); },
  auftrag: t => { hier().y = scrollY; gehe({ s: 'auftrag', a: t.dataset.id }); },
  ne: t => { hier().y = scrollY; gehe({ s: 'ne', a: hier().a, ne: t.dataset.ne }); },
  geraet: t => {
    const a = auftrag(); if (a.rueck) return melde('Der Auftrag ist abgeschlossen.');
    const nr = hier().ne, o = neListe(a).find(n => n.id === nr).geraete.find(g => g.id === t.dataset.id);
    if (!eintrag(a, nr, o)) { if (vorErledigt(o)) return melde('Dieses Gerät ist in AbSys schon erledigt.'); erfNe(a, nr).geraete.push({ art: 'bestand', id: o.id, typ: o.TYP, uid: uid(), status: '', code: '', memo: '', fotos: [] }); }
    hier().y = scrollY; gehe({ s: 'geraet', a: a.id, ne: nr, id: o.id });
  },
  geraetNeu: t => { if (auftrag().rueck) return melde('Der Auftrag ist abgeschlossen.'); hier().y = scrollY; gehe({ s: 'geraet', a: hier().a, ne: hier().ne, uid: t.dataset.uid }); },
  dazu: t => {
    const a = auftrag(), e = erfNe(a, hier().ne), art = t.dataset.art, l = [...e.geraete].reverse().find(g => g.art === art), typ = art === 'rwm' ? '1500' : l?.typ || '400', id = uid();
    const nr = String(neListe(a).find(n => n.id === hier().ne).geraete.length + e.geraete.filter(g => g.art !== 'bestand').length + 1);
    const g = { art, uid: id, typ, styp: K.stypVon(typ), nr: '', sortnr: nr, raum: '', code: '', memo: '', fotos: [], barcode: '' };
    if (art === 'alt') Object.assign(g, { status: '1', ausbau: jetztDatum(), grund: l?.grund || '', key: l?.key || '', name: l?.name || '', herst: l?.herst || '' }), g.zt = neuesZt({ TYP: typ }, false);
    if (art === 'neu') Object.assign(g, { status: '1', einbau: jetztDatum(), stand: '0.000', ejahr: String(new Date().getFullYear()), ...geraetAls({ TYP: typ }) });
    if (art === 'rwm') { const k = Z.stamm?.geraete.find(x => x.key === Z.zuletzt.find(z => Z.stamm.geraete.some(y => y.key === z && y.typ === '1500'))) || Z.stamm?.geraete.find(x => x.art === '05-01-0003') || Z.stamm?.geraete.find(x => x.typ === '1500'); Object.assign(g, { einbau: jetztDatum(), name: l?.name || k?.n || '', artNr: l?.artNr || k?.art || '', lz: '10', bis: String(new Date().getFullYear() + 10), key: '' }); }
    e.geraete.push(g); if (+e.stat === 1) e.stat = 0; merke(a); hier().y = scrollY; gehe({ s: 'geraet', a: a.id, ne: hier().ne, uid: id });
  },
  geraetFertig: () => {
    const a = auftrag(), g = ger(), p = K.pruefeGeraet(lese(a), a.erf, hier().ne, g); hier().geprueft = true;
    if (p.fehler.length) { $('#pruef').innerHTML = pruefHtml(p); $('#pruef').scrollIntoView({ block: 'center' }); return; }
    const fertig = () => { g.ok = true; g.datum = K.datumZeit(new Date()); if (g.zt && g.art === 'alt') g.zt.datum = g.datum; const k = g.zt?.key || (g.art === 'neu' && g.key); if (k) { Z.zuletzt = [k, ...Z.zuletzt.filter(x => x !== k)].slice(0, 20); DB.setzeWert('zuletzt', Z.zuletzt); } neNachfuehren(a, hier().ne); merke(a, true); zurueck(); };
    if (p.hinweise.length) { blatt(`<h2>Bitte prüfen</h2><ul>${p.hinweise.map(x => `<li>${esc(x)}</li>`).join('')}</ul><div class="reihe zwei"><button class="b zweit" data-t="blattZu">Korrigieren</button><button class="b" data-t="ja">So übernehmen</button></div>`); frage.f = fertig; } else fertig();
  },
  verwerfen: () => frage(ger().art === 'bestand' ? 'Eingaben zu diesem Gerät verwerfen?' : 'Dieses Gerät löschen?', 'Verwerfen', async () => {
    const a = auftrag(), g = ger(), e = a.erf.ne[hier().ne];
    for (const x of [...(g.fotos || []), ...(g.zt?.fotos || []), ...(g.hk?.fotos || [])]) if (x?.f) await DB.loescheFoto(x.f);
    e.geraete = e.geraete.filter(x => x !== g); neNachfuehren(a, hier().ne); await merke(a, true); zurueck();
  }),
  neNeu: () => { blatt(`<h2>Nutzeinheit hinzufügen</h2><label class="f"><span>Nummer (4 Stellen)</span><input id="nneu" inputmode="numeric" maxlength="4"></label><p class="mut">3000 steht für Fremd- oder Reserveeinheiten, 2000 für Allgemein.</p><div class="reihe zwei"><button class="b zweit" data-t="blattZu">Abbrechen</button><button class="b" data-t="neAnlegen">Hinzufügen</button></div>`); $('#nneu').focus(); },
  neAnlegen: () => { const a = auftrag(), v = $('#nneu').value.trim(); if (!/^\d{1,4}$/.test(v)) return melde('Bitte eine Nummer eingeben.', 'schlecht'); const nr = v.padStart(4, '0'); if (neListe(a).some(n => n.id === nr)) return melde('Die Nutzeinheit ' + nr + ' gibt es schon.', 'schlecht'); a.erf.ne[nr] = { neu: true, geraete: [], name: '', tele: '', lage: '', strasse: lese(a).ne[0]?.STREET || '' }; merke(a); blattZu(); gehe({ s: 'ne', a: a.id, ne: nr }); },
  nichtDa: () => frage('Nutzer jetzt als nicht angetroffen eintragen?', 'Eintragen', () => {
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
    if (+e.stat > 0) return zurueck();
    const ab = s => { Object.assign(e, { stat: s, datum: K.datumZeit(new Date()), code: e.code ?? '', memo: e.memo ?? '' }); merke(a, true); zurueck(); };
    if (f.ist >= f.soll) return ab(1);
    if (!e.code && !(e.memo || '').trim()) return melde('Es sind noch ' + (f.soll - f.ist) + ' Geräte offen. Bitte Code oder Bemerkung angeben.', 'schlecht');
    blatt(`<h2>Noch ${f.soll - f.ist} Geräte offen</h2><p>Wie soll die Nutzeinheit gemeldet werden?</p><button class="b" data-t="neStat" data-s="2">Nachtermin nötig</button><button class="b zweit" data-t="neStat" data-s="3">Trotzdem abschließen</button><button class="b zweit" data-t="blattZu">Abbrechen</button>`); TUN.neStat.f = ab;
  },
  neStat: t => { blattZu(); TUN.neStat.f(+t.dataset.s); },
  katalog: t => { if (!Z.stamm) return melde('Bitte zuerst die Stammdaten in den Einstellungen laden.', 'schlecht'); kat = { typ: t.dataset.typ, p: t.dataset.p }; blatt(`<div class="bk"><h2>Gerätetyp</h2><button class="link" data-t="blattZu">Schließen</button></div><input class="suche" data-katsuche placeholder="z. B. Qundis 80 warm"><div id="katl"></div>`); katalogListe(); },
  katWahl: t => { const g = ger(), k = Z.stamm.geraete.find(x => x.key === t.dataset.key), z = kat.p ? hol(g, kat.p) : g; Object.assign(z, { key: k.key, name: k.n, herst: k.h }); const pr = z.barcode && K.barcode(z.barcode)?.a.PRODUCT; if (pr) { Z.produkt[pr + '|' + k.typ] = k.key; DB.setzeWert('produkt', Z.produkt); } geaendert(g); blattZu(); neuMalen(); },
  scan: async t => {
    const pfad = t.dataset.p, g = ger(), z = pfad ? hol(g, pfad) : g, o = origin(), rwm = istRwm(g, o);
    blatt('<div class="scan"><video playsinline muted></video><i></i></div><p id="scant">Barcode in den Rahmen halten.</p><div class="reihe zwei"><button class="b zweit" data-t="licht">Licht</button><button class="b zweit" data-t="blattZu">Abbrechen</button></div>');
    try {
      const s = await scanne($('#blatt video')); TUN.licht.s = s; $('#blatt').addEventListener('close', s.stopp, { once: true }); if (!$('#blatt').open) return s.stopp();
      const roh = await s.ergebnis; if (!roh) return;
      navigator.vibrate?.(60); blattZu(); scanErgebnis(g, z, roh, rwm);
    } catch (e) { blattZu(); melde(e.name === 'NotAllowedError' ? 'Kein Zugriff auf die Kamera. Bitte im Browser erlauben oder die Nummer eintippen.' : e.message, 'schlecht'); }
  },
  licht: async () => { TUN.licht.an = !TUN.licht.an; if (TUN.licht.s && !(await TUN.licht.s.licht(TUN.licht.an))) melde('Dieses Gerät hat kein schaltbares Licht.'); },
  hkVorher: () => { const a = auftrag(), g = ger(), l = Object.values(a.erf.ne).flatMap(n => n.geraete).filter(x => x !== g && x.hk?.grp).sort((x, y) => (x.hk.zeit || 0) - (y.hk.zeit || 0)).pop(); if (!l) return melde('In diesem Auftrag gibt es noch kein Aufmaß.'); g.hk = { ...structuredClone(l.hk), fotos: g.hk?.fotos || [], bem: '', cmid: '' }; geaendert(g); neuMalen(); },
  fotoAuf: t => { const g = ger(), x = hol(g, t.dataset.p).filter(y => y?.f)[+t.dataset.i]; blatt(`<img class="gross" data-foto="${esc(x.f)}" alt="Foto"><p class="mut">${esc(x.d)}</p><div class="reihe zwei"><button class="b zweit" data-t="fotoWeg" data-p="${t.dataset.p}" data-f="${esc(x.f)}">Löschen</button><button class="b" data-t="blattZu">Schließen</button></div>`); bilder($('#blatt')); },
  fotoWeg: async t => { const g = ger(), f = t.dataset.name || t.getAttribute('data-f'); setz(g, t.dataset.p, hol(g, t.dataset.p).filter(x => x?.f !== f)); await DB.loescheFoto(f); geaendert(g); blattZu(); neuMalen(); },
  abschluss: () => { const l = abschlussLage(auftrag()); gehe({ s: 'abschluss', a: hier().a, teil: l.offen.length > 0 && l.fertig.length > 0 }); },
  senden: async t => { const a = auftrag(), l = abschlussLage(a); t.disabled = true; const los = () => schliesseAb().catch(e => { melde('Abschluss nicht möglich: ' + e.message, 'schlecht'); neuMalen(); }); if (l.offen.length && !hier().teil) { t.disabled = false; return frage(l.offen.length + ' Nutzeinheiten sind noch offen. Den ganzen Auftrag trotzdem abschließen?', 'Abschließen', los); } await los(); },
  nochmal: () => versende(auftrag()), zipTeilen: () => alsZip(auftrag()).catch(e => melde('ZIP nicht gespeichert: ' + e.message, 'schlecht')),
  wiederAuf: () => frage('Auftrag wieder öffnen? Beim nächsten Abschluss entsteht ein neuer, vollständiger Rücklauf.', 'Öffnen', async () => { const a = auftrag(); delete a.rueck; await merke(a, true); male(); }),
  weg: () => { const a = auftrag(); frage(a.rueck?.status === 'wartet' ? 'Dieser Rücklauf wurde noch NICHT gesendet. Trotzdem samt Fotos löschen?' : 'Auftrag und Fotos von diesem Gerät löschen?', 'Löschen', async () => { Z.auftraege = Z.auftraege.filter(x => x !== a); await DB.loescheAuftrag(a.id); Z.weg = [{ s: 'liste' }]; male(); }); },
  anmelden: async t => { t.disabled = true; try { await S.anmelden($('[data-f=email]').value.trim(), $('[data-f=pass]').value); await holen(); } catch (e) { melde(e.message, 'schlecht'); t.disabled = false; } },
  abmelden: async () => { await S.abmelden(); Z.ich = null; await DB.setzeWert('ich', null); male(); },
};
export function scanErgebnis(g, z, roh, rwm) {
  const b = K.barcode(roh); if (!b) return melde('Barcode gelesen, aber keine Gerätenummer erkannt. Bitte eintippen.', 'schlecht');
  z.nr = K.geraeteNr(b.nr, rwm); z.barcode = roh; if (b.jahr) z.ejahr = b.jahr; if (b.bis && rwm) z.bis = b.bis;
  const typ = origin()?.TYP || g.typ, k = b.a.PRODUCT && Z.stamm?.geraete.find(x => x.key === Z.produkt[b.a.PRODUCT + '|' + typ]); if (k) Object.assign(z, { key: k.key, name: k.n, herst: k.h });
  geaendert(g); neuMalen(); melde('Gerät ' + K.kurzNr(z.nr) + ' erkannt.', 'gut');
}
document.addEventListener('click', ev => { const t = ev.target.closest('[data-t]'); if (!t || t.disabled) return; ev.preventDefault(); if (document.activeElement?.matches?.('input,textarea') && document.activeElement !== t) document.activeElement.blur(); Promise.resolve(TUN[t.dataset.t]?.(t)).catch(e => melde('Fehler: ' + (e?.message || e), 'schlecht')); });

// ───────────────────────── Start ─────────────────────────
(async () => {
  try { [Z.auftraege, Z.stamm, Z.ich, Z.zuletzt, Z.produkt] = await Promise.all([DB.alleAuftraege(), DB.wert('stamm'), DB.wert('ich'), DB.wert('zuletzt').then(x => x || []), DB.wert('produkt').then(x => x || {})]); Z.einst = await DB.wert('einst') || Z.einst; }
  catch { $('#app').innerHTML = '<main><div class="tipp schlecht"><b>Dieser Browser kann keine Daten auf dem Gerät speichern.</b> Bitte kein privates Fenster verwenden.</div></main>'; return; }
  for (const a of [...Z.auftraege]) { if (a.rueck) delete a.rueck.laeuft; try { lese(a); } catch { Z.auftraege = Z.auftraege.filter(x => x !== a); } }
  if (!Z.stamm && Z.auftraege.some(a => a.demo)) Z.stamm = DEMO_STAMM;
  navigator.storage?.persist?.().catch(() => {});
  male();
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (await S.start()) { const s = await S.sitzung().catch(() => null); if (!s && navigator.onLine) Z.ich = null; if (['liste', 'einst'].includes(hier().s)) male(); if (s) holen(true); }
})();
globalThis.MPS_TEST = { scan: roh => { const g = ger(), o = origin(); scanErgebnis(g, g.zt && +g.status !== 2 && g.art !== 'neu' ? g.zt : g, roh, istRwm(g, o)); }, zustand: () => Z };
