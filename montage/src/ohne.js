// Messstelle ohne Zähler: Hier müsste erfasst werden, es lässt sich aber kein Gerät einbauen. Das Büro legt dafür in AbSys einen Schätzzähler an.
// Gibt es im Katalog den passenden Artikel „Schätzzähler …“, geht die Stelle als neues Gerät in die Datei (Testimport 28.12.2026). Sonst legt das Büro sie von Hand an. Daten: erf.ne[NE].ohne = [{ uid, nr, typ, raum, grund, text, zug, b, h, t, nach, fotos, ok, absys }]
import { zeichen } from './zeichen.js';
export const ART = { 300: ['Warmwasserzähler', 'Warmwasser'], 400: ['Kaltwasserzähler', 'Kaltwasser'], 100: ['Heizkostenverteiler', 'Heizkörper'], 200: ['Wärmezähler', 'Wärmezähler'], 500: ['Kältezähler', 'Kältezähler'] };
const WASSER = ['Keine Einbauvorrichtung', 'Kein Platz', 'Leitung unter Putz'], LEITUNG = ['Keine Einbauvorrichtung', 'Kein Platz', 'Leitung nicht zugänglich'], ANDERER = 'Anderer Grund';
export const GRUND = { 300: WASSER, 400: WASSER, 100: ['Darf nicht ausgestattet werden', 'Heizkörper nicht geeignet', 'Verkleidet oder verbaut'], 200: LEITUNG, 500: LEITUNG };
export const NACH = { ja: 'Ja', nein: 'Nein', unklar: 'Nicht klar' };
export const grundText = o => o.grund === ANDERER ? (o.text || '').trim() : o.grund || '';
export const masse = o => o.typ !== '100' ? '' : o.zug === 'nein' ? 'Heizkörper nicht zugänglich' : [o.b, o.h, o.t].every(x => +x > 0) ? [o.b, o.h, o.t].join(' × ') + ' cm' : 'nicht vollständig aufgenommen';
// S0003Z01: Nutzeinheit vierstellig, dann laufende Stelle. Nummern, die AbSys schon kennt, werden nicht noch einmal vergeben.
export function nummer(ne, geraete, ohne) {
  const kopf = 'S' + String(ne).padStart(4, '0') + 'Z', da = [...(geraete || []).map(g => String(g.NR || '').trim().replace(/^0+(?=S)/i, '').toUpperCase()), ...(ohne || []).map(o => o.nr)];
  return kopf + String(Math.max(0, ...da.filter(n => n.startsWith(kopf)).map(n => +n.slice(kopf.length) || 0)) + 1).padStart(2, '0');
}
// Kältezähler fehlt hier bewusst: AbSys führt ihn unter KTZ, im Haus stehen Kältezähler unter WMZ. Noch nicht getestet.
export const TYP_ABSYS = { 100: 'HKVS', 200: 'WMZS', 300: 'WWZS', 400: 'KWZS' };
export const schaetzArtikel = (katalog, typ) => TYP_ABSYS[typ] && (katalog || []).find(g => g.typ === String(typ) && /^Schätzzähler\s/i.test(g.n)) || null;
export const alleOhne = erf => Object.values(erf.ne || {}).flatMap(n => n.ohne || []);
export function trageEin(erf, katalog) { for (const o of alleOhne(erf)) { const g = schaetzArtikel(katalog, o.typ); if (g) o.absys = { key: g.key, name: g.n.trim(), herst: g.h }; else delete o.absys; } }
export const inDatei = n => (n.ohne || []).filter(o => o.ok && o.absys).map((o, i) => ({ art: 'neu', typ: o.typ, nr: o.nr, sortnr: String((n.geraete || []).length + i + 1), raum: o.raum, zi: '', ...o.absys, stand: '0.000', einbau: (n.datum || '').slice(0, 10), datum: n.datum, code: '', fotos: o.fotos, ...(o.typ === '200' ? { hzww: '1', bauart: '0' } : {}),
  memo: ['Ständige Schätzung: ' + grundText(o), 'Nachrüsten möglich: ' + (NACH[o.nach] || ''), o.typ === '100' ? 'Heizkörper: ' + masse(o) : ''].filter(Boolean).join('\n') }));
export const fehlt = o => [!o.typ && 'was fehlt', !o.raum && 'Raum', !grundText(o) && 'Grund', o.typ === '100' && !o.zug && 'Zugang zum Heizkörper', !o.nach && 'Angabe zum Nachrüsten', !(o.fotos || []).some(x => x?.f) && 'Foto'].filter(Boolean);
// Ohne passenden Artikel muss das Büro den Schätzzähler von Hand anlegen, dann wartet der Auftrag auf die Freigabe
export const befunde = n => (n?.ohne || []).filter(o => o.typ && !o.absys).map(o => ({ nr: o.nr, art: 'ohne', text: ART[o.typ][0] + ' fehlt, Schätzzähler nötig: ' + (grundText(o) || 'Grund offen') }));

// Seite in der Monteur-App
export function baueOhne({ esc, melde, gehe, kopf, hier, lese, auftrag, erfNe, merke, neuMalen, zurueck, frage, loescheFoto, feld, wahl, fotoFeld, raumFeld, raumName, marke, neWert, neListe, uid, zeit, katalog }) {
  const direkt = o => !!schaetzArtikel(katalog(), o.typ), liste = (a, ne) => a.erf.ne[ne]?.ohne || [], jetzt = () => liste(auftrag(), hier().ne).find(o => o.uid === hier().uid), paare = l => l.map(x => [x, x]);
  const offen = l => l.length ? `<div class="tipp schlecht"><b>Fehlt noch:</b> ${esc(l.join(', '))}</div>` : '';
  const karten = (a, ne) => liste(a, ne).map(o => { const t = `${zeichen(o.typ)}<div><b>${esc(o.nr)}</b><p>${esc([raumName(o.raum), 'ohne Zähler', grundText(o)].filter(Boolean).join(' · '))}</p></div>${(o.ok && direkt(o) ? marke('Schätzzähler', 'gut') : marke(!o.ok ? 'Angefangen' : 'Büro prüft', 'warn'))}`; return { typ: o.typ, fertig: o.ok, html: a.rueck ? `<div class="karte eng ampel gelb">${t}</div>` : `<button class="karte eng ampel gelb" data-t="ohneAuf" data-uid="${o.uid}">${t}</button>` }; });
  const knopf = a => a.rueck || lese(a).typ.rwm ? '' : '<button class="b zweit" data-t="ohneNeu">Messstelle ohne Zähler</button>';
  // Farbe und Zusatz in der Liste der Nutzeinheiten
  function neFarbe(a, n) { const z = liste(a, n.id).length; return z ? { klasse: 'ampel gelb', text: ' · ' + z + (z === 1 ? ' Messstelle' : ' Messstellen') + ' ohne Zähler', marke: neWert(a, n).stat === 1 && liste(a, n.id).some(o => !direkt(o)) ? marke('Büro prüft', 'warn') : '' } : null; }
  function seite() {
    const o = jetzt(), n = neListe(auftrag()).find(x => x.id === hier().ne), w = neWert(auftrag(), n);
    return kopf('Messstelle ohne Zähler', 'NE ' + n.id + (w.lage ? ' · ' + w.lage : '')) + `<main class="gitter"><section class="block">${wahl('typ', 'Was fehlt?', o.typ, ['100', '200', '500', '300', '400'].map(k => [k, ART[k][0]]))}</section>
    ${o.typ ? `<section class="block">${raumFeld('raum', o)}${wahl('grund', 'Warum geht es nicht?', o.grund, paare([...GRUND[o.typ], ANDERER]))}${o.grund === ANDERER ? feld('text', 'Kurz beschreiben', o.text, { max: 80 }) : ''}</section>
    ${o.typ === '100' ? `<section class="block">${wahl('zug', 'Kommst du an den Heizkörper heran?', o.zug, [['ja', 'Ja'], ['nein', 'Nein']])}${o.zug === 'ja' ? `<p class="mut">Maße in cm, freiwillig. Damit hat das Büro die Heizleistung für die Schätzung.</p><div class="paar drei">${feld('b', 'Breite', o.b, { modus: 'decimal', max: 6 })}${feld('h', 'Höhe', o.h, { modus: 'decimal', max: 6 })}${feld('t', 'Tiefe', o.t, { modus: 'decimal', max: 6 })}</div>` : ''}</section>` : ''}
    <section class="block">${wahl('nach', 'Lässt sich ein Zähler nachrüsten?', o.nach, Object.entries(NACH))}</section>
    <section class="block">${fotoFeld(o.fotos, 'fotos', 'Foto der Stelle', 2, 'OZ')}</section>
    <section class="block kompakt"><h2>Nummer ${esc(o.nr)}</h2><p class="mut">Vergibt die App. ${direkt(o) ? 'Der Schätzzähler geht mit dem Auftrag nach AbSys.' : 'Das Büro legt damit den Schätzzähler in AbSys an.'}</p></section>` : ''}
    <div id="ohnestand">${o.typ ? offen(fehlt(o)) : ''}</div><button class="link rot" data-t="ohneWeg">Messstelle löschen</button></main><footer><button class="b" data-t="ohneFertig">Übernehmen</button></footer>`;
  }
  const beruehrt = a => { const e = erfNe(a, hier().ne); e.datum = zeit(); e.stat ??= 0; e.code ??= ''; e.memo ??= ''; if (+e.stat === 1) e.stat = 0; };
  function eingabe(f, v, fertig, text) {
    const a = auftrag(), o = jetzt(); if (['b', 'h', 't'].includes(f)) v = v.replace(',', '.').replace(/[^\d.]/g, '');
    if (f === 'typ' && o.typ !== v) { for (const k of ['grund', 'text', 'zug', 'b', 'h', 't', 'nach']) delete o[k]; }
    o[f] = v; o.ok = false; beruehrt(a); if (f === 'grund' && v === GRUND[100][0]) o.nach = 'nein';
    merke(a); if (!fertig) return; if (!text) { const y = scrollY; neuMalen(); return scrollTo(0, y); }
    document.querySelector('#ohnestand').innerHTML = offen(fehlt(o));
  }
  const weg = (a, ne, o) => { const e = a.erf.ne[ne]; e.ohne = e.ohne.filter(x => x !== o); if (!e.ohne.length) delete e.ohne; for (const x of o.fotos || []) if (x?.f) loescheFoto(x.f); merke(a, true); };
  const tun = {
    ohneNeu: () => { const a = auftrag(), h = hier(), e = erfNe(a, h.ne), n = neListe(a).find(x => x.id === h.ne), o = { uid: uid(), nr: nummer(h.ne, n.geraete, e.ohne), fotos: [], ok: false }; (e.ohne ||= []).push(o); merke(a); h.y = scrollY; gehe({ s: 'ohne', a: a.id, ne: h.ne, uid: o.uid }); },
    ohneAuf: t => { hier().y = scrollY; gehe({ s: 'ohne', a: hier().a, ne: hier().ne, uid: t.dataset.uid }); },
    ohneFertig: () => { const a = auftrag(), o = jetzt(), f = fehlt(o); if (f.length) return melde('Fehlt noch: ' + f.join(', ') + '.', 'schlecht'); o.ok = true; merke(a, true); zurueck(); },
    ohneWeg: () => { const a = auftrag(), h = hier(), o = jetzt(); if (!o.typ) return zurueck(); frage('Messstelle ' + o.nr + ' löschen?', 'Löschen', () => { weg(a, h.ne, o); zurueck(); }); },
  };
  // Nur geöffnet und nichts gewählt: beim Verlassen wieder entfernen
  const raeume = () => { const o = jetzt(), a = auftrag(); if (!o || o.typ) return; const h = hier(), e = a.erf.ne[h.ne]; weg(a, h.ne, o); if (!e.geraete.length && !e.neu && e.datum == null && Object.keys(e).length === 1) { delete a.erf.ne[h.ne]; merke(a); } };
  return { seiten: { ohne: seite }, tun, karten, knopf, neFarbe, eingabe, jetzt, raeume };
}
