// Monteur-App: Nachtermin suchen und melden. Freie Zeiten berechnet termin.js, die Aufteilung der Eingaben steht in kern.js.
import * as K from './kern.js';
import * as T from './termin.js';
import * as S from './server.js';
import * as DB from './speicher.js';
const ART = { 100: 'Heizkostenverteiler', 200: 'Wärmezähler', 300: 'Warmwasserzähler', 400: 'Kaltwasserzähler', 500: 'Kältezähler', 1500: 'Rauchmelder' };
const EINR = /nicht eingerichtet/;
export function baueNachtermin({ Z, esc, melde, gehe, zurueck, kopf, hier, lese, auftrag, merke, neuMalen, feld, marke, raumName, neWert, neListe, pruefe, abschliessen }) {
  const nrVon = a => lese(a).kopf.NR, stellen = a => K.offeneStellen({ ...lese(a), ne: neListe(a) }, a.erf), moeglich = a => !!a.serverId && !a.demo && !a.rueck && !a.teilFix && stellen(a).length > 0;
  const was = g => [ART[g.typ] || 'Gerät', raumName(g.raum)].filter(Boolean).join(', '), zahl = l => l.reduce((s, x) => s + x.geraete.length, 0), geraete = n => n + (n === 1 ? ' Gerät' : ' Geräte');
  const neName = (a, id) => { const n = neListe(a).find(x => x.id === id), w = n && neWert(a, n); return ['NE ' + id, w?.lage, w?.name].filter(Boolean).join(' · '); };
  const zeitText = t => `${T.tagText(t.tag)}, ${t.von} – ${t.bis}`;
  const zustand = a => { if (Z.nt?.a !== a.id) Z.nt = { a: a.id, ne: stellen(a).map(x => x.ne), zeit: 'egal', ok: [], mit: '', key: crypto.randomUUID() }; Z.nt.ne = Z.nt.ne.filter(x => stellen(a).some(y => y.ne === x)); return Z.nt; };
  const gewaehlt = a => stellen(a).filter(x => zustand(a).ne.includes(x.ne));

  // Übersicht im Abschluss: was ist offen und warum
  const uebersicht = a => stellen(a).map(x => `<section class="block kompakt"><div class="bk"><h2>${esc(neName(a, x.ne))}</h2>${marke(x.geraete.length + ' offen', x.art === 'teil' ? 'warn' : 'schlecht')}</div>${x.geraete.slice(0, 8).map(g => `<p>${esc(was(g))}<br><span class="mut">${esc(g.grund)}</span></p>`).join('')}${x.geraete.length > 8 ? `<p class="mut">und ${x.geraete.length - 8} weitere</p>` : ''}</section>`).join('');

  async function lade(a) {
    const n = zustand(a); if (n.laedt) return; n.laedt = true; n.fehler = ''; n.lage = null;
    try { const x = await S.terminLage(Z.einst.monteurNr, a.serverId); if (x?.ok) { n.lage = x; const t = tage(a, n); n.tag = (t.find(d => d.d === n.tag && !d.nein) || t.find(d => d.frei) || t.find(d => !d.nein))?.d; } else n.fehler = x?.grund || 'Die Terminsuche antwortet nicht.'; }
    catch (e) { n.fehler = EINR.test(e.message) ? 'Die Terminsuche ist auf dem Server noch nicht eingerichtet.' : e.message; }
    n.laedt = false; if (hier().s === 'ntsuche') neuMalen();
  }
  const D = (a, n) => T.dauer(n.lage, gewaehlt(a).flatMap(x => x.geraete.map(g => g.typ))), tage = (a, n) => T.tage(n.lage, D(a, n), n.zeit);
  const slot = (n, o, i, mitTag) => `<button class="karte slot" data-t="ntSlot" data-i="${i}"><div><b>${mitTag ? esc(T.tagText(o.d)) + ' ' : ''}${T.uhr(o.von)} – ${T.uhr(o.bis)}</b><p class="mut">${o.wer === n.lage.ich ? '' : esc(n.lage.leute.find(p => p.id === o.wer)?.name || '') + ' · '}${esc(o.text)}</p></div>${o.wer !== n.lage.ich ? marke('Büro bestätigt', 'warn') : o.best ? marke('Kürzeste Fahrt', 'gut') : ''}</button>`;
  function seiteSuche() {
    const a = auftrag(), n = zustand(a), st = stellen(a), w = gewaehlt(a), k = kopf('Nachtermin suchen', geraete(zahl(w)) + (n.lage && w.length ? ' · etwa ' + D(a, n) + ' Min.' : '')); n.slots = [];
    let h = `<section class="block"><h2>Welche Nutzeinheiten?</h2>${st.map(x => `<label class="haken"><input type="checkbox" data-f="ne.${esc(x.ne)}" ${n.ne.includes(x.ne) ? 'checked' : ''}><span>${esc(neName(a, x.ne))}, ${geraete(x.geraete.length)}</span></label>`).join('')}</section>`;
    if (!w.length) h += '<div class="tipp warn">Bitte mindestens eine Nutzeinheit auswählen.</div>';
    else if (n.fehler) h += `<div class="tipp warn"><b>Keine Terminsuche möglich.</b> ${esc(n.fehler)}<div class="reihe"><button class="b zweit sm" data-t="ntLaden">Noch einmal versuchen</button></div></div>`;
    else if (!n.lage) h += '<p class="leer">Freie Zeiten werden geladen …</p>';
    else {
      const nimm = (l, t) => l.map(o => slot(n, o, n.slots.push(o) - 1, t)).join(''), r = n.tag ? T.suche(n.lage, n.tag, D(a, n), n.zeit) : { eigen: [], naechste: [], andere: [] };
      h += `<h2>Wunschtag</h2><div class="tage">${tage(a, n).map(t => `<button data-t="ntTag" data-d="${t.d}" ${t.nein ? 'disabled' : ''} class="${t.frei ? '' : 'voll'}" aria-pressed="${t.d === n.tag}">${esc(T.tagText(t.d).slice(0, 2))}<b>${esc(T.tagText(t.d).slice(3))}</b><i>${esc(t.nein || (t.frei ? 'frei' : 'voll'))}</i></button>`).join('')}</div>
      <div class="gruppen drei">${[['egal', 'Egal'], ['vm', 'Vormittag'], ['nm', 'Nachmittag']].map(([z, t]) => `<button data-t="ntZeit" data-z="${z}" class="${n.zeit === z ? 'an' : ''}" aria-pressed="${n.zeit === z}">${t}</button>`).join('')}</div>`;
      if (n.tag) h += `<h2>${esc(T.tagText(n.tag))} in deiner Tour</h2>${nimm(r.eigen) || '<p class="mut">An diesem Tag passt der Termin nicht mehr in deine Tour.</p>'}`;
      if (r.naechste.length) h += `<h2>Deine nächsten freien Zeiten</h2>${nimm(r.naechste, true)}`; if (r.andere.length) h += `<h2>Am Wunschtag bei anderen</h2>${nimm(r.andere)}`;
    }
    return k + `<main>${h}</main><footer><button class="b zweit" data-t="ntOhne" ${w.length ? '' : 'disabled'}>Ohne Termin senden, Büro plant</button></footer>`;
  }
  function seitePruefe() {
    const a = auftrag(), n = zustand(a), o = n.slot, ich = o?.wer === n.lage?.ich, w = gewaehlt(a);
    return kopf(o ? 'Termin prüfen' : 'Ohne Termin senden', nrVon(a)) + `<main><section class="block"><h2>${o ? 'Nachtermin' : 'Das Büro plant den Termin'}</h2><dl>${o ? `<dt>Termin</dt><dd><b>${esc(T.tagText(o.d))}, ${T.uhr(o.von)} – ${T.uhr(o.bis)}</b></dd><dt>Monteur</dt><dd>${ich ? 'Du' : esc(n.lage.leute.find(p => p.id === o.wer)?.name || '')}</dd>` : ''}<dt>Offen</dt><dd>${geraete(zahl(w))} in ${w.length === 1 ? '1 Nutzeinheit' : w.length + ' Nutzeinheiten'}</dd></dl></section>
    ${o ? `<section class="block"><h2>Wer weiß vom Termin?</h2>${w.map(x => `<label class="haken"><input type="checkbox" data-f="ok.${esc(x.ne)}" ${n.ok.includes(x.ne) ? 'checked' : ''}><span>${esc(neName(a, x.ne))} weiß Bescheid</span></label>`).join('')}<p class="mut">Ohne Haken bekommt das Büro die Aufgabe, die Nutzeinheit zu informieren.</p></section>` : ''}
    <section class="block"><h2>Beim nächsten Mal mitbringen</h2>${feld('mit', 'Werkzeug oder Material (freiwillig)', n.mit, { mehr: 1 })}</section>
    ${o && !ich ? '<div class="tipp warn">Der Termin liegt in einer fremden Tour. Er gilt erst, wenn das Büro ihn bestätigt.</div>' : ''}</main>
    <footer><button class="b" data-t="ntSenden">${o ? ich ? 'Fest eintragen und senden' : 'Beim Büro anfragen und senden' : 'Senden'}</button></footer>`;
  }
  async function senden(t) {
    const a = auftrag(), n = zustand(a), o = n.slot, alle = stellen(a), f = await pruefe(a, n.ne); if (f.length) return melde('Vorher ergänzen: ' + f[0], 'schlecht');
    t.disabled = true; const auf = m => { melde(m, 'schlecht'); t.disabled = false; };
    const soll = neListe(a).reduce((s, x) => s + x.geraete.filter(g => !(+g.STATUS > 0)).length, 0), offen = alle.flatMap(x => x.geraete.map(g => ({ ne: x.ne, was: was(g), grund: g.grund.slice(0, 200), nt: n.ne.includes(x.ne) })));
    const p = { nr: Z.einst.monteurNr, auftragId: a.serverId, key: n.key, wer: o?.wer || null, tag: o?.d || null, von: o ? T.uhr(o.von) : null, bis: o ? T.uhr(o.bis) : null, offen, mit: n.mit.trim(), informieren: o ? n.ne.filter(x => !n.ok.includes(x)) : [],
      ergebnis: `Messpilot: ${soll - offen.length} von ${soll} Geräten erledigt. ${o ? 'Nachtermin: ' + T.tagText(o.d) + ' ' + T.uhr(o.von) + (o.wer === n.lage.ich ? '' : ' (angefragt)') : 'Nachtermin: plant das Büro'}. Offen: ${offen.map(x => `NE ${x.ne} ${x.was} (${x.grund})`).join('; ')}` };
    let r = null;
    try { if (!Z.ich) throw new Error('Bitte zuerst anmelden.'); r = await S.nachterminBuchen(p); }
    catch (e) {
      // Ein fester Termin braucht die Antwort des Servers. Die Meldung ohne Termin darf warten.
      if (o) { if (/belegt|gesperrt|Tour\./.test(e.message)) { n.key = crypto.randomUUID(); n.slot = null; lade(a); zurueck(); } return auf(e.message); }
      if (!/Verbindung|angemeldet|anmelden|eingerichtet/.test(e.message)) return auf(e.message); a.ntWartet = p;
    }
    const nr = nrVon(a); (Z.nachtermine ||= {})[nr] = { nr, status: r?.status || 'wartet', tag: r?.tag || null, von: r?.von, bis: r?.bis, wer: o && o.wer !== n.lage.ich ? n.lage.leute.find(x => x.id === o.wer)?.name : '', offen, mit: p.mit }; await DB.setzeWert('nachtermine', Z.nachtermine);
    const wahl = [...n.ne]; Z.nt = null; await merke(a, true); await abschliessen(wahl);
    melde(r?.status === 'fest' ? 'Nachtermin steht: ' + T.tagText(r.tag) + ', ' + r.von + ' Uhr.' : r ? r.tag ? 'Nachtermin beim Büro angefragt.' : 'Gemeldet. Das Büro plant den Termin.' : 'Gespeichert. Die Meldung ans Büro geht raus, sobald es wieder klappt.', r ? 'gut' : '');
  }
  // Wartende Meldungen nachholen und den aktuellen Stand holen, das Büro kann Termine verschieben
  async function abgleich() {
    for (const a of Z.auftraege) if (a.ntWartet) { await S.nachterminBuchen(a.ntWartet); delete a.ntWartet; await merke(a, true); }
    const l = await S.nachtermine(Z.einst.monteurNr); if (!Array.isArray(l)) return; Z.nachtermine = Object.fromEntries(l.map(x => [x.nr, x])); await DB.setzeWert('nachtermine', Z.nachtermine);
  }
  const vom = a => a.rueck || a.demo ? null : Z.nachtermine?.[nrVon(a)] || null;
  const kurz = a => { const t = vom(a); return t ? marke(t.tag && ['fest', 'angefragt'].includes(t.status) ? (t.status === 'fest' ? 'Nachtermin ' : 'Angefragt ') + T.tagText(t.tag) : 'Nachtermin offen', t.status === 'fest' ? 'blau' : 'warn') : ''; };
  function kasten(a) {
    const t = vom(a); if (!t) return ''; const fest = t.status === 'fest', l = (t.offen || []).filter(x => x.nt !== false && x.grund && x.grund !== 'Noch nicht bearbeitet');
    return `<div class="tipp ${fest ? '' : 'warn'}"><b>${fest ? 'Nachtermin: ' + esc(zeitText(t)) : t.status === 'angefragt' && t.tag ? 'Nachtermin angefragt: ' + esc(zeitText(t)) : t.status === 'abgelehnt' ? 'Das Büro hat den Terminvorschlag abgelehnt.' : t.status === 'weg' ? 'Der Nachtermin wurde in der Tourenplanung entfernt.' : 'Nachtermin plant das Büro.'}</b>${t.wer && !fest ? '<br>' + esc(t.wer) : ''}${t.mit ? `<br><b>Mitbringen:</b> ${esc(t.mit)}` : ''}${l.length ? `<br>${l.slice(0, 6).map(x => esc(`NE ${x.ne}, ${x.was}: ${x.grund}`)).join('<br>')}` : ''}${t.status === 'wartet' ? '<br>Die Meldung wartet noch auf Verbindung.' : ''}</div>`;
  }
  const eingabe = (f, v) => { const n = zustand(auftrag()), m = /^(ne|ok)\.(.+)$/.exec(f); if (m) { n[m[1]] = v ? [...new Set([...n[m[1]], m[2]])].sort() : n[m[1]].filter(x => x !== m[2]); if (m[1] === 'ne') neuMalen(); } else n[f] = v; };
  const tun = {
    ntSuche: () => { const a = auftrag(); zustand(a); gehe({ s: 'ntsuche', a: a.id }); lade(a); }, ntLaden: () => { lade(auftrag()); neuMalen(); },
    ntTag: t => { zustand(auftrag()).tag = t.dataset.d; neuMalen(); }, ntZeit: t => { zustand(auftrag()).zeit = t.dataset.z; neuMalen(); },
    ntSlot: t => { const n = zustand(auftrag()); n.slot = n.slots[+t.dataset.i]; gehe({ s: 'ntpruefe', a: hier().a }); }, ntOhne: () => { zustand(auftrag()).slot = null; gehe({ s: 'ntpruefe', a: hier().a }); },
    ntSenden: t => senden(t).catch(e => { melde('Nicht möglich: ' + e.message, 'schlecht'); t.disabled = false; }),
  };
  return { seiten: { ntsuche: seiteSuche, ntpruefe: seitePruefe }, tun, eingabe, moeglich, stellen, uebersicht, kasten, kurz, vom, abgleich };
}
