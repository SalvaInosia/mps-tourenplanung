// Freie Zeiten für einen Nachtermin. Daten kommen aus der Tourenplanung (montage_termin_lage), gerechnet wird hier ohne Anzeige.
export const min = t => { const [h, m] = String(t || '0').split(':').map(Number); return h * 60 + (m || 0); };
export const uhr = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const teile = d => d.split('-').map(Number), plus = (d, n) => { const [j, m, t] = teile(d); return new Date(Date.UTC(j, m - 1, t + n)).toISOString().slice(0, 10); };
export const wochentag = d => { const [j, m, t] = teile(d), w = new Date(Date.UTC(j, m - 1, t)).getUTCDay(); return w || 7; };
export const tagText = d => ['', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'][wochentag(d)] + ' ' + d.slice(8) + '.' + d.slice(5, 7) + '.';
function ostern(j) { const a = j % 19, b = Math.floor(j / 100), c = j % 100, d = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30, e = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - d - c % 4) % 7, f = d + e - 7 * Math.floor((a + 11 * d + 22 * e) / 451) + 114; return `${j}-${String(Math.floor(f / 31)).padStart(2, '0')}-${String(f % 31 + 1).padStart(2, '0')}`; }
// Baden-Württemberg und Rheinland-Pfalz zusammen, wie in der Tourenplanung
export const feiertag = d => { const j = d.slice(0, 4), o = ostern(+j); return ['01-01', '01-06', '05-01', '10-03', '11-01', '12-25', '12-26'].includes(d.slice(5)) || [-2, 1, 39, 50, 60].some(n => plus(o, n) === d); };

const ART = { 100: 'hkv', 200: 'waermezaehler', 300: 'wasserzaehler', 400: 'wasserzaehler', 500: 'waermezaehler', 1500: 'rauchmelder', 3000: 'gateway' };
// Dauer aus den Richtzeiten der Tourenplanung, auf 15 Minuten aufgerundet, mindestens 30
export const dauer = (lage, typen) => Math.max(30, Math.ceil((+lage.grundzeit + typen.reduce((s, t) => s + +(lage.richtzeit[ART[t]] || 5), 0)) / 15) * 15);

// Arbeitszeit einer Person an einem Tag, sonst der Grund, warum nicht
function arbeit(lage, p, d) {
  if (p.austritt && d > p.austritt) return { nein: 'Nicht da' };
  const s = lage.sperr.find(x => x.d === d && (!x.r || x.r === p.id)); if (s) return { nein: s.grund || 'Gesperrt' };
  const a = lage.ausnahmen.find(x => x.d === d && x.r === p.id); if (a) return a.frei ? { nein: 'Frei' } : { von: min(a.von), bis: min(a.bis), pause: a.pause || 0 };
  if (feiertag(d)) return { nein: 'Feiertag' };
  const w = wochentag(d); if (p.woche) { const e = p.woche[w]; return e ? { von: min(e.von), bis: min(e.bis), pause: e.pause || 0 } : { nein: 'Frei' }; }
  return w > 5 ? { nein: 'Wochenende' } : { von: min(p.von), bis: min(p.bis), pause: p.pause || 0 };
}
// Lücken eines Tages: Anfahrt, Arbeit und Weiterfahrt müssen hineinpassen. Interne: die ersten Minuten der Hin- und Rückfahrt sind privat.
export function freieZeiten(lage, wer, d, D, zeit = 'egal') {
  const p = lage.leute.find(x => x.id === wer), t = p && arbeit(lage, p, d), tour = lage.touren.find(x => x.r === wer && x.d === d), out = [];
  if (!t || t.nein || tour?.vorschlag) return out;
  const st = (tour?.stopps || []).map(s => ({ ...s, a: s.von ? min(s.von) : null, e: s.von ? s.bis ? min(s.bis) : min(s.von) + s.dauer : null }));
  if (st.some(s => s.a == null)) return out;
  const heim = Math.max(0, p.heim - (p.intern ? +lage.freifahrt : 0)), belegt = st.reduce((s, x) => s + x.e - x.a, 0); if (t.bis - t.von - t.pause - belegt < D) return out;
  let ab = t.von + heim, ort = null, weg = p.heim, ende = t.von;
  for (const x of [...st, null]) {
    const von = Math.ceil(ab / 15) * 15, bis = x ? x.a - x.weg : t.bis - heim, letzte = Math.floor((bis - D) / 15) * 15;
    if (letzte >= von) {
      const nach = x ? x.weg + ' Min. weiter nach ' + x.ort : 'Letzter Termin des Tages';
      out.push({ wer, d, von, bis: von + D, weg, text: ort ? weg + ' Min. Fahrt ab ' + ort : 'Erster Termin des Tages' });
      if (letzte - von >= 90) out.push({ wer, d, von: letzte, bis: letzte + D, weg: x ? x.weg : weg, text: nach });
    }
    if (x) { ende = Math.max(ende, x.e); ab = ende + x.weg; ort = x.ort; weg = x.weg; }
  }
  return out.filter(o => zeit === 'egal' || (zeit === 'vm' ? o.von < 720 : o.von >= 720));
}
// Auswahl der Tage für den eigenen Kalender: Wochenenden ohne Arbeitszeit entfallen
export function tage(lage, D, zeit) {
  const l = [], p = lage.leute.find(x => x.id === lage.ich); for (let d = plus(lage.heute, 1); d <= lage.bis; d = plus(d, 1)) { const t = arbeit(lage, p, d); if (t.nein && wochentag(d) > 5) continue; const v = lage.touren.find(x => x.r === lage.ich && x.d === d)?.vorschlag; l.push({ d, nein: t.nein || (v ? 'Planung' : ''), frei: freieZeiten(lage, lage.ich, d, D, zeit).length > 0 }); }
  return l;
}
export function suche(lage, d, D, zeit) {
  const eigen = freieZeiten(lage, lage.ich, d, D, zeit); if (eigen.length) { const k = Math.min(...eigen.map(o => o.weg)); if (eigen.length > 1) eigen.find(o => o.weg === k).best = true; return { eigen, naechste: [], andere: [] }; }
  const ab = Date.parse(d), naechste = tage(lage, D, zeit).filter(t => t.frei).sort((a, b) => Math.abs(Date.parse(a.d) - ab) - Math.abs(Date.parse(b.d) - ab)).slice(0, 3).map(t => freieZeiten(lage, lage.ich, t.d, D, zeit)[0]);
  return { eigen, naechste, andere: lage.leute.filter(p => p.id !== lage.ich).flatMap(p => freieZeiten(lage, p.id, d, D, zeit)) };
}
