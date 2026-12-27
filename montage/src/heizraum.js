// Monteur-App: Heizraum aufnehmen und Wärmezähler den Nutzergruppen zuordnen. Regeln stehen in gruppen.js.
import * as G from './gruppen.js';
export function baueHeizraum({ Z, esc, melde, gehe, kopf, hier, lese, auftrag, merke, neuMalen, frage, feld, auswahl, wahl, fotoFeld, marke, raumName, neWert, neListe, anlageNr, nachtermin }) {
  const vor = a => Z.gruppen[anlageNr(a)], lage = a => G.heizraum(lese(a), a.erf, vor(a)), daten = a => (a.erf.hzr ||= {});
  const MARKE = { rot: ['Offen', 'schlecht'], gelb: ['Büro klärt', 'warn'], gruen: ['Vollständig', 'gut'] }, ampel = r => marke(...MARKE[r.farbe]);
  const kurzText = r => r.rot.length ? r.rot.slice(0, 2).join(', ') + (r.rot.length > 2 ? ' …' : '') : r.gelb.length ? r.gelb[0].text : r.liste.filter(z => z.zu).map(z => G.gruppenName(z.zu)).join(', ') || 'Alles erfasst';
  // Karte ganz oben im Auftrag, solange der Heizraum dazugehört; sonst nur ein Knopf weiter unten
  function karte(a) { const r = lage(a); return r.noetig ? `<button class="karte ampel ${r.farbe}" data-t="hzr"><div class="z1"><b>Heizraum und Nutzergruppen</b>${ampel(r)}</div><p>${esc(kurzText(r))}</p></button>` : ''; }
  const knopf = a => a.rueck || lese(a).typ.rwm || lage(a).noetig ? '' : `<button class="b zweit" data-t="hzr">Heizraum aufnehmen (freiwillig)</button>`;
  // Allgemeineinheit in der Liste: rot, bis sie bearbeitet ist
  function neFarbe(a, n) { if (lese(a).typ.rwm || !G.istAllgemein(n)) return null; const r = lage(a); return { klasse: 'ampel ' + r.farbe, marke: ampel(r) }; }
  const neTipp = (a, n) => { if (a.rueck || !G.istAllgemein(n) || lese(a).typ.rwm) return ''; const r = lage(a); return r.liste.length || r.noetig ? `<button class="karte ampel ${r.farbe}" data-t="hzr"><div class="z1"><b>Heizraum und Nutzergruppen</b>${ampel(r)}</div><p>${esc(kurzText(r))}</p></button>` : ''; };
  function zaehlerHtml(a, z, r) {
    const gr = (vor(a)?.gruppen || []).filter(g => z.typ === '400' ? ['boi', 'son'].includes(g.art) : g.art !== 'boi'), w = z.zu || z.vor, an = x => w && (x.g ? w.g === x.g : !w.g && w.art === x.art);
    const arten = Object.entries(G.artenFuer(z.typ)).map(([art, t]) => ({ art, t })), knoepfe = [...gr.map(g => ({ g: g.id, art: g.art, bez: g.bez, t: G.gruppenName(g) })), ...(gr.length ? w && !w.g && w.art !== '?' || hier().mehr === z.key ? arten : [] : arten), { art: '?', t: 'Nicht klar' }];
    const mehrfach = z.zu && !z.zu.g && r.liste.some(x => x !== z && x.typ === z.typ && x.zu && !x.zu.g && x.zu.art === z.zu.art);
    return `<section class="block" data-zaehler="${esc(z.nr)}"><div class="bk"><h2>${z.typ === '400' ? 'Kaltwasserzähler' : 'Wärmezähler'} ${esc(z.nr || 'ohne Nummer')}</h2>${z.zu ? marke(z.zu.art === '?' ? 'Büro klärt' : 'Zugeordnet', z.zu.art === '?' ? 'warn' : 'gut') : z.typ === '400' ? marke('Freiwillig', '') : marke('Offen', 'schlecht')}</div>
    <p class="mut">${esc([z.name, raumName(z.raum), z.alt && 'ersetzt ' + z.alt].filter(Boolean).join(' · '))}</p>
    ${z.offen ? `<button class="b zweit sm" data-t="hzrGeraet" data-ne="${esc(z.ne)}" data-id="${esc(z.id || '')}" data-uid="${esc(z.uid || '')}">Zähler zuerst bearbeiten</button>` : ''}
    <p><b>Was misst dieser Zähler?</b></p><div class="gruppen">${knoepfe.map(x => `<button data-t="hzrZu" data-key="${esc(z.key)}" data-art="${x.art}" data-g="${x.g || ''}" class="${an(x) ? z.zu ? 'an' : 'vorschlag' : ''}" aria-pressed="${!!z.zu && !!an(x)}">${esc(x.t)}</button>`).join('')}</div>
    ${gr.length && !(w && !w.g && w.art !== '?') && hier().mehr !== z.key ? `<button class="link" data-t="hzrMehr" data-key="${esc(z.key)}">Keine der vorgegebenen Gruppen</button>` : ''}
    ${!z.zu && z.vor && !z.offen ? `<p class="mut">${z.vor.erbe ? 'Gestrichelt: Zuordnung vom letzten Mal.' : 'Gestrichelt: Vorschlag, zum Bestätigen antippen.'}</p>` : ''}
    ${z.zu && !z.zu.g && z.zu.art !== '?' ? feld('zu.' + z.key + '.bez', mehrfach || z.zu.art === 'son' ? 'Bezeichnung zur Unterscheidung' : 'Bezeichnung (freiwillig)', z.zu.bez, { ph: 'z. B. Vorderhaus', max: 60 }) : ''}
    ${z.zu && z.zu.art !== '?' && z.typ === '200' ? feld('zu.' + z.key + '.wohn', 'Versorgte Nutzeinheiten (freiwillig)', z.zu.wohn, { ph: 'z. B. 1-6', max: 60 }) : ''}</section>`;
  }
  const chips = (was, l, an) => `<div class="gruppen">${l.map(([k, t]) => `<button data-t="hzrChip" data-was="${was}" data-k="${k}" class="${an(k) ? 'an' : ''}" aria-pressed="${!!an(k)}">${esc(t)}</button>`).join('')}</div>`;
  function energieHtml(x, mehrere) {
    const e = G.ENERGIE[x.art], p = 'en.' + x.art + '.', stand = !e.strom || x.eigen === 'ja';
    return `<div class="energie"><h3>${esc(e.t)}</h3>${x.art === 'son' ? feld(p + 'text', 'Welche Energie?', x.text, { max: 60 }) : ''}${e.strom ? wahl(p + 'eigen', 'Eigener Stromzähler für die Heizung?', x.eigen, [['ja', 'Ja'], ['nein', 'Nein']]) : ''}
    ${stand ? `<div class="paar">${feld(p + 'stand', (e.lager ? 'Füllmenge' : 'Zählerstand') + (e.e.length > 1 ? '' : ' in ' + e.e[0]), x.stand, { modus: 'decimal' })}${e.e.length > 1 ? auswahl(p + 'einheit', 'Einheit', x.einheit, e.e, { leer: false }) : e.lager ? '' : feld(p + 'nr', 'Zählernummer (freiwillig)', x.nr, { max: 30 })}</div>${e.e.length > 1 && !e.lager ? feld(p + 'nr', 'Zählernummer (freiwillig)', x.nr, { max: 30 }) : ''}` : ''}
    ${mehrere ? auswahl(p + 'fuer', 'Versorgt (freiwillig)', x.fuer, Object.entries(G.VERSORGT)) : ''}</div>`;
  }
  const hinweise = r => (r.rot.length ? `<div class="tipp schlecht"><b>Noch zu tun</b><ul>${r.rot.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '') + (r.gelb.length ? `<div class="tipp warn"><b>Geht als Hinweis ins Büro</b><ul>${r.gelb.map(x => `<li>${esc(x.text)}</li>`).join('')}</ul></div>` : '');
  function seite() {
    const a = auftrag(), h = a.erf.hzr || {}, r = lage(a), zu = !!a.rueck, stern = r.neuauf ? '' : ' (freiwillig)', t = G.trennung(lese(a), r.liste, {}), kopfz = kopf('Heizraum', lese(a).anlage.AL_STREET || lese(a).kopf.NR, ampel(r));
    const stand = `<div id="hzrstand" class="stapel">${hinweise(r)}</div>`, buero = zu ? hinweise(r) : '';
    if (zu) return kopfz + `<main>${buero}${r.liste.filter(z => z.zu).map(z => `<section class="block"><b>${esc(z.nr)}</b><p>${esc(z.zu.art === '?' ? 'Zuordnung nicht klar' : G.gruppenName(z.zu))}</p></section>`).join('') || (r.gelb.length ? '' : '<p class="leer">Keine Angaben zum Heizraum.</p>')}</main>`;
    const fuss = `<footer><button class="b" data-t="zurueck">${r.rot.length ? 'Zum Auftrag' : 'Fertig'}</button></footer>`;
    if (h.kein) return kopfz + `<main><section class="block"><h2>Kein Zugang zum Heizraum</h2><p>Der Auftrag kann trotzdem abgeschlossen werden. Das Büro bekommt eine Warnung.</p>${fotoFeld(h.tuer, 'tuer', 'Foto der verschlossenen Tür', 2, 'HT')}${feld('memo', 'Bemerkung', h.memo, { mehr: 1 })}<button class="b zweit" data-t="hzrOffen">Heizraum ist doch zugänglich</button></section>${stand}</main>` + fuss;
    if (h.ohne) return kopfz + `<main><section class="block"><h2>Kein Heizraum im Haus</h2>${feld('memo', 'Bemerkung', h.memo, { mehr: 1 })}<button class="b zweit" data-t="hzrOffen">Doch einen Heizraum aufnehmen</button></section>${stand}</main>` + fuss;
    return kopfz + `<main><div class="reihe zwei"><button class="b zweit" data-t="hzrKein">Kein Zugang</button>${r.neuauf ? '<button class="b zweit" data-t="hzrOhne">Kein Heizraum im Haus</button>' : ''}</div>
    ${r.erbe.length ? `<div class="tipp"><b>Zuordnung vom letzten Mal:</b><ul>${r.erbe.map(z => `<li>${esc(z.nr)}${z.alt ? ' (vorher ' + esc(z.alt) + ')' : ''}: ${esc(G.gruppenName(z.vor))}</li>`).join('')}</ul><button class="b sm" data-t="hzrPasst">Passt noch</button></div>` : ''}
    ${r.liste.map(z => zaehlerHtml(a, z, r)).join('')}
    ${!r.liste.some(z => z.typ === '200') ? `<section class="block"><h2>Wärmezähler</h2><p class="mut">Noch kein Wärmezähler in der Allgemeineinheit.</p>${r.neuauf ? `<label class="haken"><input type="checkbox" data-f="leer" ${h.leer ? 'checked' : ''}> Im Heizraum sind keine Wärmezähler</label>` : ''}</section>` : ''}
    <button class="b zweit" data-t="hzrNeu">Zähler im Heizraum erfassen</button>
    <section class="block"><h2>Heizung${stern}</h2><p><b>Womit wird geheizt?</b> Mehrere möglich.</p>${chips('en', Object.entries(G.ENERGIE).map(([k, x]) => [k, x.t]), k => h.en?.some(x => x.art === k))}
    ${(h.en || []).map(x => energieHtml(x, h.en.length > 1)).join('')}
    <p><b>Zusätzlich vorhanden</b></p>${chips('zusatz', Object.entries(G.ZUSATZ), k => h.zusatz?.[k])}
    ${h.zusatz?.pv ? `<div class="energie"><h3>Photovoltaik</h3>${wahl('pvHeizt', 'Wird der Strom zum Heizen genutzt?', h.pvHeizt, Object.entries(G.PV_HEIZT))}${h.pvHeizt === 'ja' ? wahl('pvEigen', 'Eigener Zähler für diesen Anteil?', h.pvEigen, [['ja', 'Ja'], ['nein', 'Nein']]) + (h.pvEigen === 'ja' ? feld('pvStand', 'Zählerstand in kWh', h.pvStand, { modus: 'decimal' }) : '') : ''}</div>` : ''}
    ${feld('tempWW', 'Warmwassertemperatur in °C', h.tempWW, { modus: 'decimal', max: 5 })}
    ${t.klar ? `<p class="mut">Trennung Heizung und Warmwasser: ${esc(t.text)}.</p>` : r.neuauf && G.wwFrage(lese(a), r.liste) ? wahl('trenn', 'Gibt es einen Wärmezähler für Warmwasser?', h.trenn, [['ja', 'Ja, erfassen'], ['fehlt', 'Nein'], ['heiz', 'Kein zentrales Warmwasser']]) + (h.trenn === 'fehlt' ? wahl('wwNach', 'Lässt er sich nachrüsten?', h.wwNach, [['ja', 'Ja'], ['nein', 'Nein'], ['unklar', 'Nicht klar']]) : h.trenn === 'heiz' ? '<p class="mut">Zum Beispiel Durchlauferhitzer in den Wohnungen.</p>' : '') : ''}
    ${fotoFeld(h.fotos, 'fotos', 'Fotos Heizraum (bis zu 4)', 4, 'HT')}${feld('memo', 'Bemerkung', h.memo, { mehr: 1 })}</section>${stand}</main>` + fuss;
  }
  const setzeZu = (a, z, x) => { const alt = z.zu; (daten(a).zu ||= {})[z.key] = { ...(x.g ? { g: +x.g } : {}), art: x.art, bez: x.bez ?? (alt?.art === x.art && !alt.g && !x.g ? alt.bez : '') ?? '', wohn: alt?.wohn || '' }; };
  const zeige = a => { merke(a); const y = scrollY; neuMalen(); scrollTo(0, y); };
  // Kein Zugang: offene Allgemeineinheiten bekommen den Nachtermin, sonst bliebe der Auftrag an ihnen hängen
  const KEIN = 'Kein Zugang zum Heizraum';
  const tun = {
    hzr: () => { hier().y = scrollY; gehe({ s: 'hzr', a: hier().a }); },
    hzrMehr: t => { hier().mehr = t.dataset.key; zeige(auftrag()); },
    hzrZu: t => { const a = auftrag(), z = lage(a).liste.find(x => x.key === t.dataset.key), g = t.dataset.g && vor(a).gruppen.find(x => x.id === +t.dataset.g); setzeZu(a, z, g ? { g: g.id, art: g.art, bez: g.bez || '' } : { art: t.dataset.art }); zeige(a); },
    hzrChip: t => {
      const a = auftrag(), h = daten(a), { was, k } = t.dataset; if (was === 'zusatz') { const z = h.zusatz ||= {}; if (z[k]) delete z[k]; else z[k] = true; return zeige(a); }
      const x = (h.en ||= []).find(y => y.art === k); if (!x) h.en.push({ art: k, einheit: G.ENERGIE[k].e[0] });
      else if (x.stand || x.nr || x.text) return frage('„' + G.ENERGIE[k].t + '“ mit den Eingaben entfernen?', 'Entfernen', () => { h.en = h.en.filter(y => y !== x); zeige(a); }); else h.en = h.en.filter(y => y !== x);
      zeige(a);
    },
    hzrPasst: () => { const a = auftrag(), r = lage(a); for (const z of r.erbe) setzeZu(a, z, z.vor); zeige(a); melde('Zuordnung übernommen.', 'gut'); },
    hzrGeraet: t => { const a = auftrag(); hier().y = scrollY; gehe({ s: 'ne', a: a.id, ne: t.dataset.ne }); },
    hzrNeu: () => { const a = auftrag(), n = lage(a).ne[0]; let nr = n?.id; if (!n) { nr = '2000'; a.erf.ne[nr] = { neu: true, geraete: [], name: 'Allgemein', tele: '', lage: 'Heizraum', strasse: lese(a).ne[0]?.STREET || '', nutzerOk: true }; } if (a.erf.hzr) delete a.erf.hzr.leer; merke(a); hier().y = scrollY; gehe({ s: 'ne', a: a.id, ne: nr }); },
    hzrKein: () => { const a = auftrag(), h = daten(a); h.kein = true; delete h.ohne; for (const n of lage(a).ne) if (!neWert(a, neListe(a).find(x => x.id === n.id)).stat) nachtermin(a, n.id, KEIN); merke(a, true); neuMalen(); scrollTo(0, 0); },
    hzrOhne: () => { const a = auftrag(), h = daten(a); h.ohne = true; delete h.kein; merke(a, true); neuMalen(); scrollTo(0, 0); },
    hzrOffen: () => { const a = auftrag(), h = daten(a); delete h.kein; delete h.ohne; for (const n of lage(a).ne) { const e = a.erf.ne[n.id]; if (e && +e.stat === 2 && e.code !== 'N001') { e.stat = 0; if (e.memo === KEIN) e.memo = ''; } } merke(a, true); neuMalen(); },
  };
  function eingabe(f, v, fertig, text) {
    const a = auftrag(), h = daten(a), m = /^zu\.(.+)\.(bez|wohn)$/.exec(f), en = /^en\.(\w+)\.(\w+)$/.exec(f), ziffern = () => (v.includes(',') ? v.replace(/\./g, '').replace(',', '.') : v).replace(/[^\d.]/g, '');
    if (f === 'trenn') { if (v === 'ja') { delete h.trenn; return tun.hzrNeu(); } delete h.wwNach; }
    if (en) { const x = h.en?.find(y => y.art === en[1]); if (x) x[en[2]] = en[2] === 'stand' ? ziffern() : v; } else if (m) { if (h.zu?.[m[1]]) h.zu[m[1]][m[2]] = v; } else if (f === 'leer') h.leer = v === '1'; else h[f] = v;
    if (['pvStand', 'tempWW'].includes(f)) h[f] = ziffern();
    merke(a); if (!fertig) return; if (!text) return zeige(a);
    // Textfeld verlassen: nur die Hinweise erneuern. Ein Neuzeichnen würde den Tipp auf die nächste Taste verschlucken.
    const r = lage(a), k = document.querySelector('#hzrstand'), m2 = document.querySelector('header .marke'); if (k) k.innerHTML = hinweise(r); if (m2) m2.outerHTML = ampel(r);
  }
  return { seiten: { hzr: seite }, tun, karte, knopf, neFarbe, neTipp, eingabe, lage, vor };
}
