// Monteur-App: Gerätelisten für die Engelmann-Software aus dem Auftrag und Prüfung des Ergebnisses vor Ort.
// Liest nur. An Aufträgen wird nichts geändert, die Ergebnisdatei bleibt im Arbeitsspeicher.
import * as A from './ablesung.js';
import * as V from './ablansicht.js';
import * as F from './funk.js';
import * as K from './kern.js';
export function baueAblesung({ Z, esc, melde, gehe, kopf, male, hier, lese, neListe, neWert, raumName, bund, oeffne }) {
  const X = { auf: new Map(), sicht: '' }, offen = () => X.auf.get(hier().a || '');
  // Alle Funkgeräte des Auftrags. Zähler ohne Funk-Kennzeichen in AbSys kommen nicht in die Liste.
  function ziele(a) {
    const alt = [], neu = [], ohne = { alt: 0, neu: 0 }, kat = new Map((Z.stamm?.geraete || []).map(g => [g.key, g]));
    const dazu = (l, wo, { nr, modul, typ, funk, ...rest }) => { typ = String(typ || ''); const n = [modul, nr].map(x => x && !K.istPlatzhalter(x) && F.funkNr(String(x).trim().replace(/^A/i, ''))?.nr).filter(Boolean); if (!A.MEDIUM[typ] || !n.length) return; if (funk === false) { ohne[wo]++; return; } if (!l.some(x => x.nr === n[0])) l.push({ nr: n[0], nrn: [...new Set(n)], typ, medium: A.MEDIUM[typ], neu: wo === 'neu', ...rest }); };
    for (const n of neListe(a)) {
      const w = neWert(a, n), e = a.erf.ne[n.id]?.geraete || [], basis = { einheit: n.id, wer: [w.lage, w.name].filter(Boolean).join(' ') };
      for (const g of n.geraete) if (!(+g.STATUS > 0)) { const x = e.find(y => y.art === 'bestand' && y.id === g.id), t = String(g.TYP); dazu(alt, 'alt', { ...basis, nr: g.NR, modul: g.MODUL_NR, typ: t, funk: t === '1500' || g.FUNK !== '0', raum: x?.raum ?? g.RAUM, letzter: g.ABL_STD, id: g.id }); }
      for (const g of e) {
        const t = String(g.typ || n.geraete.find(y => y.id === g.id)?.TYP || ''), frisch = (x, typ) => dazu(neu, 'neu', { ...basis, nr: x.nr, typ, funk: typ === '1500' || kat.get(x.key)?.funk !== 0, raum: x.raum || g.raum, anfang: x.stand, id: g.art === 'bestand' ? g.id : '', uid: g.uid });
        if (g.art === 'alt') dazu(alt, 'alt', { ...basis, nr: g.nr, typ: t, raum: g.raum, uid: g.uid }); else if (g.art === 'neu' || g.art === 'rwm') frisch(g, t || '1500'); if (g.zt?.nr && +g.status !== 2 && !g.wieder) frisch(g.zt, String(g.zt.typ || t));
      }
    }
    return { alt, neu, ohne };
  }
  const FARBE = { rot: ['schlecht', 'Nicht empfangen'], gelb: ['warn', 'Prüfen'], gruen: ['gut', 'In Ordnung'] };
  const karte = x => `<button class="karte ger" data-t="ablGeraet" data-ne="${esc(x.einheit)}" data-id="${esc(x.id || '')}" data-uid="${esc(x.uid || '')}"><div class="z1"><b>${esc(K.stypVon(x.typ))} ${esc(x.nr)}</b><span class="marke ${FARBE[x.farbe][0]}">${FARBE[x.farbe][1]}</span></div><p>NE ${esc(x.einheit)}${x.wer ? ' · ' + esc(x.wer) : ''}${x.raum ? ' · ' + esc(raumName(x.raum)) : ''}</p>
    ${x.g?.stand ? `<p>Stand: <b>${esc(x.g.stand)} ${esc(x.g.einheit)}</b></p>` : ''}${x.g?.wert ? `<p>Stichtag ${esc(x.g.datum)}: <b>${esc(x.g.wert)}</b></p>` : ''}${x.text.map(t => `<p class="auf">${esc(t)}.</p>`).join('')}${x.farbe === 'rot' ? `<p>${V.vorschlagText(x.vorschlag)}</p>` : ''}${x.hinweis ? `<p class="mut">${esc(x.hinweis)}</p>` : ''}</button>`;
  function abgleichHtml(z, o) {
    const l = A.gleicheAb(z[X.sicht], o.r.geraete), R = ['rot', 'gelb', 'gruen'], n = f => l.filter(x => x.farbe === f).length, ohne = z.ohne[X.sicht];
    return `<section class="block"><h2>${esc(o.name)}</h2><div class="arten">${[['alt', 'Alte Geräte'], ['neu', 'Neue Geräte']].map(([k, t]) => `<button data-t="ablSicht" data-k="${k}" class="${X.sicht === k ? 'an' : ''}" aria-pressed="${X.sicht === k}">${t} (${z[k].length})</button>`).join('')}</div><dl class="zahlen"><dt>Nicht empfangen</dt><dd>${n('rot')}</dd><dt>Bitte prüfen</dt><dd>${n('gelb')}</dd><dt>In Ordnung</dt><dd>${n('gruen')}</dd></dl>${n('rot') ? '<p class="mut">Manche Geräte senden nur alle paar Minuten oder nur tagsüber. Vor der Nummernprüfung am besten noch einmal empfangen.</p>' : ''}${ohne ? `<p class="mut">${ohne} Geräte ohne Funk laut AbSys sind nicht dabei.</p>` : ''}${V.speicherKnopf(o.r)}</section>
    <div class="stapel">${l.sort((x, y) => R.indexOf(x.farbe) - R.indexOf(y.farbe)).map(karte).join('') || '<p class="leer">Keine Funkgeräte in dieser Gruppe.</p>'}</div>`;
  }
  function seite() {
    const a = hier().a && Z.auftraege.find(x => x.id === hier().a), o = offen(), z = a && ziele(a), d = a && lese(a), knopf = (k, t) => `<button class="b zweit" data-t="ablListe" data-k="${k}" ${z[k].length ? '' : 'disabled'}>${t} (${z[k].length})</button>`;
    return kopf('Funkablesung', d ? [d.anlage.AL_STREET, d.kopf.NR].filter(Boolean).join(' · ') : 'Ablesung ohne Auftrag') + `<main>${a ? `<section class="block"><h2>1. Geräteliste speichern</h2><p class="mut">Für die Engelmann-Software. Alte Geräte vor dem Ausbau empfangen, neue nach dem Einbau.</p>${knopf('alt', 'Liste alte Geräte')}${knopf('neu', 'Liste neue Geräte')}<p class="mut">Funkschlüssel stehen nicht in der Liste. Geräte, die die Software deshalb nicht lesen kann, liest die App beim Prüfen selbst.</p></section>` : ''}
    <section class="block"><h2>${a ? '2. ' : ''}Ergebnis prüfen</h2><p class="mut">Die CSV aus der Engelmann-Software öffnen, am besten noch im Haus. Dann lassen sich fehlende Geräte sofort klären.</p><label class="b ${o ? 'zweit' : ''} datei">${o ? 'Andere CSV öffnen' : 'CSV öffnen'}<input type="file" accept=".csv,.txt,text/csv,text/plain,text/comma-separated-values,application/vnd.ms-excel" data-abldatei></label></section>${o ? a ? abgleichHtml(z, o) : V.ergebnis(o) : ''}</main>`;
  }
  document.addEventListener('change', async e => {
    if (e.target.dataset.abldatei == null || !e.target.files[0]) return; const d = e.target.files[0], id = hier().a || ''; e.target.value = '';
    try {
      if (d.size > 3e7) throw new Error('Die Datei ist zu groß.'); const r = A.bereite(new Uint8Array(await d.arrayBuffer())), a = Z.auftraege.find(x => x.id === id), z = a && ziele(a), lies = r.geraete.filter(g => g.roh && !g.wert && !g.stand && (a ? [...z.alt, ...z.neu].some(x => x.nrn.includes(g.nr)) : !g.fremd || r.verschluesselt.some(x => x.nr === g.nr)));
      if (lies.length) { const b = await bund(lies.map(g => g.nr)); await A.liesNach(lies, roh => F.lies(F.ausHex(roh), o => F.waehle(b, o))); }
      if (z) { const da = new Set(r.geraete.map(g => g.nr)), t = k => z[k].filter(x => x.nrn.some(n => da.has(n))).length; X.sicht = t('neu') > t('alt') || !z.alt.length ? 'neu' : 'alt'; }
      X.auf.set(id, { name: d.name, r }); if (hier().s === 'abl') male();
    } catch (x) { melde(x.message, 'schlecht'); }
  });
  return { seiten: { abl: seite }, wirf: () => X.auf.clear(), ziele, tun: {
    abl: () => gehe({ s: 'abl', a: hier().s === 'auftrag' ? hier().a : '' }), ablSicht: t => { X.sicht = t.dataset.k; male(); }, ablSpeichern: () => V.sichere(offen().r.bytes, V.korrName(offen().name)),
    ablListe: t => { const a = Z.auftraege.find(x => x.id === hier().a), d = lese(a), l = ziele(a)[t.dataset.k], teil = s => String(s || '').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, ''); V.sichere(A.geraeteliste(l.map(x => ({ ...x, notiz: raumName(x.raum) })), { nr: d.anlage.AL_ANLAGE_NR || d.kopf.ANLAGE_NR, strasse: d.anlage.AL_STREET || d.kopf.NR }), [teil(d.anlage.AL_ORT), teil(d.anlage.AL_STREET), t.dataset.k === 'alt' ? 'alte-Geraete' : 'neue-Geraete'].filter(Boolean).join('-') + '.CSV'); melde(l.length + ' Geräte gespeichert. Schlüssel sind nicht enthalten.', 'gut'); },
    ablGeraet: t => oeffne(hier().a, t.dataset.ne, t.dataset.id, t.dataset.uid),
  } };
}
