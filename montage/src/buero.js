// Büro-Freigabe: auffällige Rückläufer prüfen, bevor sie an AbSys gehen
import * as K from './kern.js';
import * as S from './server.js';
const $ = s => document.querySelector(s), esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const Z = { ich: null, liste: [], auf: null, tab: 'pruefung', notiz: '', stand: null }, FRIST = 24 * 3600e3;
let uhr; const melde = (t, art = '') => { const h = $('#hinweis'); h.textContent = t; h.className = 'da ' + art; clearTimeout(uhr); uhr = setTimeout(() => { h.className = ''; }, art === 'schlecht' ? 8000 : 3500); };
const zeit = t => t ? new Date(t).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '';
const zuSpaet = r => r.status === 'geschrieben' && !r.ohne_xml && !r.eingelesen_am && Date.now() - new Date(r.geschrieben_am) > FRIST || r.status === 'offen' && Date.now() - new Date(r.entschieden_am || r.erstellt_am) > FRIST;
const TABS = [['pruefung', 'Zur Freigabe', r => r.status === 'pruefung'], ['problem', 'Nicht eingelesen', r => zuSpaet(r) || (r.status === 'offen' && r.fehler)], ['unterwegs', 'An AbSys übergeben', r => r.status === 'offen' || (r.status === 'geschrieben' && !r.ohne_xml && !r.eingelesen_am)], ['zurueck', 'Beim Monteur', r => r.status === 'zurueck'], ['fertig', 'Erledigt', r => r.status === 'geschrieben' && (r.eingelesen_am || r.ohne_xml)]];
const name = nr => Z.ich?.monteure?.find(m => m.nr === nr)?.name || 'Monteur ' + nr;
const standText = r => r.status === 'pruefung' ? 'Eingegangen ' + zeit(r.erstellt_am) : r.status === 'zurueck' ? 'Zurückgegeben ' + zeit(r.entschieden_am) + ': ' + (r.notiz || '') : r.status === 'offen' ? (r.fehler ? 'Fehler bei der Übergabe: ' + r.fehler : 'Wartet auf die Übergabe an den AbSys-Server') : r.ohne_xml ? 'Von Hand erledigt: ' + (r.notiz || '') : r.eingelesen_am ? 'Von AbSys eingelesen ' + zeit(r.eingelesen_am) : 'Vom Monteur abgeschlossen, seit ' + zeit(r.geschrieben_am) + ' im AbSys-Importordner. Das Einlesen ist noch nicht bestätigt';

function male() {
  if (!Z.ich) { $('#app').innerHTML = `<header><div class="kt"><h1>Montage: Freigabe</h1></div></header><main><section class="block schmal"><h2>Anmeldung</h2>${S.verbunden() ? `<label class="f"><span>E-Mail</span><input id="email" type="email" autocomplete="username"></label><label class="f"><span>Passwort</span><input id="pass" type="password" autocomplete="current-password"></label><button class="b" data-t="anmelden">Anmelden</button><p class="mut">Dieselben Zugangsdaten wie in der Tourenplanung.</p>` : '<p>Keine Verbindung zur Tourenplanung eingerichtet.</p>'}</section></main>`; return; }
  const l = Z.liste.filter(TABS.find(t => t[0] === Z.tab)[2]);
  $('#app').innerHTML = `<header><div class="kt"><h1>Montage: Freigabe</h1><p>${esc(Z.ich.name)}${Z.stand ? ' · Stand ' + esc(zeit(Z.stand)) : ''}</p></div><button class="rund" data-t="laden">Aktualisieren</button><button class="rund" data-t="abmelden">Abmelden</button></header>
  <nav class="tabs">${TABS.map(([k, t, f]) => { const n = Z.liste.filter(f).length; return `<button data-t="tab" data-k="${k}" class="${k === Z.tab ? 'an' : ''}" ${k === Z.tab ? 'aria-current="page"' : ''}>${t}${k !== 'fertig' && n ? ` <b class="${k === 'problem' ? 'rot' : ''}">${n}</b>` : ''}</button>`; }).join('')}</nav>
  <div class="zweispalt ${Z.auf ? 'offen' : ''}"><div class="spalte">${l.map(r => `<button class="karte ${Z.auf?.r.id === r.id ? 'an' : ''}" data-t="auf" data-id="${r.id}"><div class="z1"><b>${esc(r.auftrag_nr)}${r.teil ? ' (Teil)' : ''}</b></div><p>${esc(name(r.monteur_nr))}</p><p class="mut">${esc(standText(r))}</p>${r.pruefung?.length ? `<ul class="bef">${[...new Set(r.pruefung.map(x => x.text))].slice(0, 3).map(x => `<li>${esc(x)}</li>`).join('')}${new Set(r.pruefung.map(x => x.text)).size > 3 ? '<li>…</li>' : ''}</ul>` : ''}</button>`).join('') || `<p class="leer">${Z.tab === 'pruefung' ? 'Nichts zu prüfen.' : 'Keine Einträge.'}</p>`}</div><div class="detail">${detail()}</div></div>`;
}
const zeile = (n, v, art = '') => v ? `<dt>${n}</dt><dd class="${art}">${v}</dd>` : '';
function detail() {
  const x = Z.auf; if (!x) return '<p class="leer">Links einen Rückläufer wählen.</p>'; if (x.laedt) return '<p class="leer">Lädt …</p>'; if (x.fehler) return `<div class="tipp schlecht">${esc(x.fehler)}</div>`;
  const { r, d, erf, auftrag: a } = x, l = a.anlage, bild = (fs, t) => (fs || []).filter(f => f?.f).map(f => x.links.has(f.f) ? `<a class="foto" href="${esc(x.links.get(f.f))}" target="_blank" rel="noopener" title="${esc(t + ' ' + (f.d || ''))}"><img src="${esc(x.links.get(f.f))}" alt="${esc(t)}" loading="lazy"></a>` : `<span class="foto fehlt">${r.status === 'geschrieben' || r.status === 'zurueck' ? 'Nicht mehr in der Cloud' : 'Foto fehlt'}</span>`).join('');
  const raum = c => esc(Z.raum?.get(c) || c || ''), bef = (ne, nr) => r.pruefung.filter(p => p.ne === ne && p.nr === nr), warn = b => b.length ? `<div class="tipp warn"><ul>${b.map(p => `<li>${esc(p.text)}</li>`).join('')}</ul></div>` : '';
  const geraet = (nr, g) => {
    const o = a.ne.find(n => n.id === nr)?.geraete.find(q => q.id === g.id), z = g.zt && +g.status !== 2 && +g.status < 4 ? g.zt : null, kn = K.kurzNr(g.nr || o?.NR), b = bef(nr, kn), hk = g.hk && !g.hkGleich ? g.hk : null, typ = g.art === 'rwm' ? '1500' : g.typ || o?.TYP;
    return `<section class="gz ${b.length ? 'auff' : ''}"><h3>${esc(K.GERAETE[K.stypVon(typ)]?.name || '')} ${esc(kn)} <small>${esc(g.art === 'neu' || g.art === 'rwm' ? 'Neu ohne Vorgänger' : g.wieder ? 'Altgerät wieder montiert' : g.fort ? 'Nicht mehr vorhanden' : g.leer ? 'Platzhalter durch neues Gerät ersetzt' : K.STATUS[g.status] || '')}</small></h3>${warn(b)}<dl>${zeile('Raum', raum(g.raum ?? o?.RAUM))}${zeile('Letzte Ablesung', o?.ABL_STD && esc(o.ABL_STD + ' am ' + o.ABL_DATE))}${zeile('Nummer vor Ort', esc(K.kurzNr(g.nrIst)))}${zeile('Nicht möglich, weil', +g.status === 5 ? esc(g.warum) : '')}${zeile('Ausbaustand', !g.fort && +g.status < 3 && g.art !== 'neu' ? esc(g.stand || (g.ohneStand ? 'fehlt: ' + g.ohneStand : '')) : '')}${zeile('Ausbaugrund', esc(g.grund))}${zeile('Stichtagswert', g.stichNein ? 'nicht ablesbar' : g.stichWert && esc(g.stichWert + ' am ' + (g.stichDatum || '')))}${zeile('Neues Gerät', z && !g.wieder && esc(K.kurzNr(z.nr) + ' · ' + z.name))}${zeile('Gerätetyp', !z && esc(g.name))}${zeile('Einbaustand', esc(z ? z.stand : g.art === 'neu' ? g.stand : ''))}${zeile('Nummer getippt', esc((z || g).tippGrund))}${zeile('Heizkörper', hk ? esc([K.HK_GRUPPEN[hk.grp], hk.art, (hk.grp === '5' ? hk.lang + ' Glieder' : hk.lang) + ' × ' + hk.hoch + ' × ' + hk.tief + ' mm', hk.g && 'Sickenteilung ' + hk.g, hk.h && 'Nabenabstand ' + hk.h].filter(Boolean).join(' · ')) : g.hkGleich ? 'unverändert' : '')}${zeile('Code', esc(g.code))}${zeile('Bemerkung', esc(g.memo))}</dl><div class="fr">${bild(g.fotos, g.art === 'neu' || g.art === 'rwm' ? 'Neues Gerät' : 'Altes Gerät')}${bild(z?.fotos, 'Neues Gerät')}${bild(hk?.fotos, 'Heizkörper')}</div></section>`;
  };
  const allg = r.pruefung.filter(p => !p.ne), wieder = r.pruefung.some(p => p.art === 'wieder');
  return `<button class="link nurklein" data-t="zu">Zurück zur Liste</button><div class="dk"><h2>${esc(l.AL_STREET)}, ${esc([l.AL_PLZ, l.AL_ORT].filter(Boolean).join(' '))}</h2><p class="mut">${esc(a.typ.name)} · ${esc(r.auftrag_nr)} · Liegenschaft ${esc(l.AL_ANLAGE_NR || a.kopf.ANLAGE_NR)} · ${esc(name(r.monteur_nr))} · ${esc(zeit(r.erstellt_am))}</p><p class="mut">${esc(standText(r))}</p></div>
  ${erf.memo ? `<div class="tipp">Bemerkung zum Auftrag: ${esc(erf.memo)}</div>` : ''}${warn(allg)}
  ${Object.keys(erf.ne).sort().map(nr => { const n = a.ne.find(q => q.id === nr), e = erf.ne[nr], best = K.pruefeNe(a, erf, nr), u = d.unterschriften.find(q => q.ne === nr), au = r.pruefung.some(p => p.ne === nr); return `<details class="block" ${au || Object.keys(erf.ne).length < 4 ? 'open' : ''}><summary>NE ${esc(nr)} · ${esc(e.name ?? n?.NU_NAME ?? '')} · ${esc(K.NE_STAT[+e.stat || 0])}${au ? ' <span class="marke warn">Auffällig</span>' : ''}</summary>${warn(bef(nr, ''))}${best.zeilen.length ? `<table class="best"><tr><th>Geräteart</th><th>Vorher</th><th>Nachher</th></tr>${best.zeilen.map(z => `<tr><td>${esc(z.name)}</td><td>${z.vor}</td><td><b>${z.nach}</b></td></tr>`).join('')}</table>` : ''}${e.memo || e.code ? `<p>${esc([e.code, e.memo].filter(Boolean).join(': '))}</p>` : ''}${e.geraete.map(g => geraet(nr, g)).join('')}${u ? `<p class="mut">Unterschrift ${esc(u.name || '')}, ${esc(u.d || '')}</p><div class="fr">${bild([{ f: u.f, d: u.d }], 'Unterschrift')}</div>` : ''}</details>`; }).join('')}
  ${r.status === 'pruefung' ? `<section class="block entsch"><label class="f"><span>Notiz (Pflicht bei Rückgabe und „von Hand erledigt“)</span><textarea id="notiz" rows="2">${esc(Z.notiz)}</textarea></label>${wieder ? '<div class="tipp warn">Enthält eine Wiedermontage. Bis der Testimport bestätigt ist, bitte in AbSys von Hand eintragen: altes Gerät mit A vor der Nummer beenden (A12345678), das wieder montierte ohne A anlegen, dann „Von Hand erledigt“.</div>' : ''}<div class="reihe"><button class="b sm" data-t="entscheide" data-w="frei">Freigeben für AbSys</button><button class="b zweit sm" data-t="entscheide" data-w="zurueck">Zurück an Monteur</button><button class="b zweit sm" data-t="entscheide" data-w="manuell">In AbSys von Hand erledigt</button></div></section>` : ''}`;
}
async function laden(leise) {
  try { Z.liste = await S.rueckListe(); Z.stand = new Date(); if (!Z.raum) Z.raum = new Map((await S.stammdaten())?.raum || []); } catch (e) { if (!leise) melde(e.message, 'schlecht'); }
  // Laufende Eingabe nicht wegzeichnen
  if (!leise || !$('#notiz')?.matches(':focus') && !$('dialog[open]')) male();
}
const TUN = {
  laden: () => laden(), zu: () => { Z.auf = null; male(); }, tab: t => { Z.tab = t.dataset.k; Z.auf = null; male(); },
  abmelden: async () => { await S.abmelden(); Z.ich = null; Z.auf = null; Z.liste = []; male(); },
  anmelden: async t => { t.disabled = true; try { await S.anmelden($('#email').value.trim(), $('#pass').value); await start(); } catch (e) { melde(e.message, 'schlecht'); t.disabled = false; } },
  auf: async t => {
    const r = Z.liste.find(x => x.id === +t.dataset.id); Z.notiz = ''; const v = Z.auf = { r, laedt: true }; male(); if (innerWidth < 900) scrollTo(0, 0);
    try {
      const d = await S.rueckDetail(r.id); d.unterschriften ||= []; const xml = d.xml_eingang?.inhalt || d.inhalt, erf = d.erf || { ne: {} };
      const links = await S.fotoLinks(r.datei, [...(['geschrieben', 'zurueck'].includes(r.status) ? [] : d.fotos), ...d.unterschriften.map(u => u.f)]).catch(() => new Map());
      Object.assign(v, { laedt: false, d, erf, links, auftrag: K.leseAuftrag(xml, r.datei) });
    } catch (e) { Object.assign(v, { laedt: false, fehler: e.message }); }
    if (Z.auf === v) male();
  },
  entscheide: async t => {
    const w = t.dataset.w, n = $('#notiz').value.trim(); if (w !== 'frei' && !n) { $('#notiz').focus(); return melde('Bitte eine Notiz eintragen.', 'schlecht'); }
    document.querySelectorAll('[data-t=entscheide]').forEach(b => { b.disabled = true; });
    try { await S.entscheide(Z.auf.r.id, w, n); melde({ frei: 'Freigegeben. Die Übergabe an AbSys folgt automatisch.', zurueck: 'Der Monteur bekommt den Auftrag zurück.', manuell: 'Erledigt. Nur die Fotos werden übergeben.' }[w], 'gut'); Z.auf = null; Z.notiz = ''; await laden(); } catch (e) { melde(e.message, 'schlecht'); document.querySelectorAll('[data-t=entscheide]').forEach(b => { b.disabled = false; }); }
  },
};
document.addEventListener('input', e => { if (e.target.id === 'notiz') Z.notiz = e.target.value; });
document.addEventListener('click', e => { const t = e.target.closest('[data-t]'); if (t && !t.disabled) { e.preventDefault(); TUN[t.dataset.t](t); } });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'pass') $('[data-t=anmelden]').click(); });
async function start() { const i = await S.ich(); if (!['verwalter', 'buero'].includes(i.rolle)) { await S.abmelden(); throw new Error('Diese Seite ist nur für das Büro.'); } Z.ich = i; await laden(); }
(async () => { await S.start(); if (await S.sitzung().catch(() => null)) await start().catch(e => melde(e.message, 'schlecht')); male(); setInterval(() => { if (Z.ich && !document.hidden) laden(true); }, 120000); })();
