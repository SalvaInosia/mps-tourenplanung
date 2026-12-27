// Bereitet die CSV der Engelmann-Software für AbSys vor. Arbeitet byteweise: Was nicht korrigiert wird, bleibt genau wie in der Datei.
const FELD = { nr: 'Number Meter', gruppe: 'Description Building Unit', einheit: 'Unit Number', wer: 'Unit Description', medium: 'Medium Code', art: 'Telegram Type', datum: 'Billing Date', wert: 'Billing Value', gDatum: 'Billing Date Device', gWert: 'Billing Value Device', gEinheit: 'Billing Unit Device' };
const WASSER = { '0x06': 'Warmwasser', '0x07': 'Kaltwasser', '0x15': 'Heißwasser', '0x16': 'Kaltwasser' }, NAME = { ...WASSER, '0x08': 'Heizkostenverteiler', '0x04': 'Wärmezähler', '0x0c': 'Wärmezähler', '0x1a': 'Rauchmelder' };
export const mediumName = c => NAME[c] || 'Medium ' + c;
const klasse = c => WASSER[c] ? 'wasser' : c;
const lesbar = s => new TextDecoder('windows-1252').decode(Uint8Array.from(s, c => c.charCodeAt(0)));
// Trennt an Semikolons außerhalb von Anführungszeichen, ohne etwas umzuwandeln
const teile = z => z.includes('"') ? z.match(/(?:"(?:[^"]|"")*"|[^;])*(?:;|$)/g).slice(0, z.endsWith(';') ? undefined : -1).map(x => x.replace(/;$/, '')) : z.split(';');
const ohne = n => n.replace(/^0+/, '');
// Ähnlich: eine Ziffer fehlt oder ist zu viel (0), zwei vertauscht (1), eine falsch (2). Sonst null.
export function aehnlich(a, b) {
  const x = ohne(a), y = ohne(b); if (x === y) return x ? 0 : null; if (Math.min(x.length, y.length) < 6) return null;
  const [k, l] = x.length < y.length ? [x, y] : [y, x];
  if (l.length - k.length === 1) { for (let i = 0; i < l.length; i++) if (l.slice(0, i) + l.slice(i + 1) === k) return 0; return null; }
  if (l.length !== k.length) return null; const d = [...x].flatMap((c, i) => c === y[i] ? [] : [i]);
  return d.length === 1 ? 2 : d.length === 2 && d[1] === d[0] + 1 && x[d[0]] === y[d[1]] && x[d[1]] === y[d[0]] ? 1 : null;
}
export function bereite(bytes) {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) throw new Error('Das ist eine Excel-Datei. Bitte die CSV direkt aus der Engelmann-Software nehmen.');
  if (bytes[0] === 0xff && bytes[1] === 0xfe || bytes[0] === 0xfe && bytes[1] === 0xff) throw new Error('Die Datei ist anders gespeichert als erwartet (Unicode). Bitte die unveränderte CSV aus der Engelmann-Software nehmen.');
  let t = ''; for (let i = 0; i < bytes.length; i += 32768) t += String.fromCharCode(...bytes.subarray(i, i + 32768));
  const stueck = t.split('\n'), H = teile(stueck[0].replace(/^\u00ef\u00bb\u00bf/, '').replace(/\r$/, '')), S = {};
  for (const [k, n] of Object.entries(FELD)) { S[k] = H.indexOf(n); if (S[k] < 0) throw new Error('Das ist keine Ablesedatei der Engelmann-Software, die Spalte „' + n + '“ fehlt.'); }
  const zeilen = stueck.map((roh, i) => { if (!i || !roh.trim()) return null; const f = teile(roh.replace(/\r$/, '')); if (f.length < H.length) throw new Error('Zeile ' + (i + 1) + ' ist unvollständig. Die Datei wurde vermutlich verändert, bitte neu exportieren.'); const w = k => f[S[k]].trim(); return { i, f, cr: roh.endsWith('\r'), nr: w('nr'), medium: w('medium').toLowerCase(), art: w('art'), wert: w('gWert') || w('wert'), datum: w('gDatum') || w('datum'), fremd: /^Unbekannte/i.test(w('gruppe')) || !w('einheit') && !w('wer') }; }).filter(Boolean);
  const O = Object.fromEntries([['volumen', 'Actual Volume'], ['mass', 'Actual Unit Volume'], ['energie', 'Actual Energy / HCA'], ['einheit', 'Actual Unit'], ['roh', 'Raw Data']].map(([k, n]) => [k, H.indexOf(n)])), wahl = (z, k) => O[k] < 0 ? '' : z.f[O[k]].trim();
  // Alles, was empfangen wurde, für den Abgleich mit einem Auftrag
  const geraete = zeilen.filter(z => z.art).map(z => { const v = wahl(z, 'volumen'), en = wahl(z, 'einheit'), m = lesbar(v ? wahl(z, 'mass') : en); return { nr: z.nr, medium: z.medium, fremd: z.fremd, stand: v || (en ? wahl(z, 'energie') : ''), einheit: /^Einheiten des Heiz/.test(m) ? 'Einh.' : m, wert: z.wert, datum: z.wert && z.datum, roh: /^[0-9A-F]{22,}$/i.test(wahl(z, 'roh')) ? wahl(z, 'roh') : '' }; });
  const eigen = zeilen.filter(z => !z.fremd), fremd = zeilen.filter(z => z.fremd), anzahl = new Map(), nach = new Map(); for (const z of eigen) anzahl.set(z.nr, (anzahl.get(z.nr) || 0) + 1); for (const z of fremd) if (z.art) nach.set(z.nr, [...(nach.get(z.nr) || []), z]);
  const zeig = z => ({ nr: z.nr, einheit: z.f[S.einheit].trim(), wer: lesbar(z.f[S.wer].trim()), medium: z.medium }), mass = z => lesbar(z.f[S.gEinheit]).startsWith('m³') ? 'm³' : '';
  const r = { eigen: eigen.length, fremd: fremd.length, gelesen: 0, korrigiert: [], pruefen: [], fehlt: [], verschluesselt: [], datum: [], leer: [], geraete }, weg = new Set();
  for (const z of eigen) {
    const k = nach.get(z.nr) || [];
    if (!z.art && k.length) {
      const q = k[0], sag = text => r.pruefen.push({ ...zeig(z), text });
      if (anzahl.get(z.nr) > 1) sag('Die Nummer steht mehrfach in der eigenen Liste'); else if (k.length > 1) sag('Mehrere empfangene Geräte haben diese Nummer (' + k.map(x => x.art).join(', ') + ')');
      else if (klasse(z.medium) !== klasse(q.medium)) sag('Geführt als ' + mediumName(z.medium) + ', empfangen als ' + mediumName(q.medium)); else if (!q.wert) r.verschluesselt.push(zeig(z));
      else { // Eigene Angaben behalten, Messwerte aus der empfangenen Zeile, Medium wie in der Liegenschaft geführt
        const f = [...z.f.slice(0, S.medium), z.f[S.medium], ...q.f.slice(S.medium + 1)]; r.korrigiert.push({ ...zeig(z), von: q.medium, wert: q.wert, mass: mass(q), datum: q.datum }); stueck[z.i] = f.join(';') + (z.cr ? '\r' : ''); weg.add(q.i); z.f = f; z.wert = q.wert; z.datum = q.datum; z.art = q.art;
      }
    } else if (!z.art) r.fehlt.push({ ...zeig(z), vorschlag: fremd.filter(x => x.art && !anzahl.has(x.nr) && klasse(x.medium) === klasse(z.medium)).map(x => ({ nr: x.nr, g: aehnlich(z.nr, x.nr) })).filter(x => x.g !== null).sort((a, b) => a.g - b.g).filter((x, i, l) => x.g === l[0].g && i < 3).map(x => x.nr) });
    if (z.art && !z.wert) r.verschluesselt.push(zeig(z));
    if (z.wert) { r.gelesen++; if (!z.f[S.wert].trim()) r.leer.push({ ...zeig(z), wert: z.wert, mass: mass(z), datum: z.datum }); const soll = z.f[S.datum].trim(), ist = z.f[S.gDatum].trim(); if (soll && ist && soll !== ist) r.datum.push({ ...zeig(z), soll, ist }); }
  }
  const aus = stueck.filter((_, i) => !weg.has(i)).join('\n'); r.bytes = Uint8Array.from(aus, c => c.charCodeAt(0)); return r;
}

// ───────── Geräteliste für die Engelmann-Software, im Aufbau wie AbSys sie erzeugt ─────────
const LISTENKOPF = 'Number Route:;Description Route:;Comment Route BO:;Comment Route E:;Number Estate:;Description Estate:;Timeout Estate Minutes:;Mode Estate:;Comment Estate BO:;Comment Estate E:;Number Meter:;Number Customer:;Unitnumber:;Unitdescription:;Comment Meter BO:;Comment Meter E:;Mediumcode:;AESKey:;StatusByte:;RSSI Value:;' + [0, 1, 2, 3].map(i => `Current Value/Billing Date Value(${i}):;;`).join('');
const LISTENENDE = ';'.repeat(10) + [0, 1, 2, 3].map(i => `RAW${i};;`).join('') + [0, 1, 2, 3].map(i => `RAW${i}DATE;01-01-0001;`).join('');
export const MEDIUM = { 100: '0x08', 200: '0x04', 210: '0x0A', 300: '0x06', 400: '0x07', 1500: '0x1A' };
const rein = t => String(t ?? '').replace(/[;"\s]+/g, ' ').trim();
const CP = new Map([...new TextDecoder('windows-1252').decode(Uint8Array.from({ length: 256 }, (_, i) => i))].map((c, i) => [c, i]));
const alsBytes = t => Uint8Array.from([...t.normalize('NFC')], c => CP.get(c) ?? 0x3f);
// l: [{ nr, medium, einheit, wer, notiz }]. Schlüssel kommen nie in die Datei, sie stünden dort lesbar.
export const geraeteliste = (l, haus) => alsBytes([LISTENKOPF, ...l.map(g => ['1', 'AbSys', '', '', rein(haus.nr), rein(haus.strasse), '100', 'T1', '', '', g.nr, '', rein(g.einheit), rein(haus.strasse + ' ' + (g.wer || '')), rein(g.notiz), '', g.medium, '', '0x00'].join(';') + ';' + LISTENENDE)].join('\r\n') + '\r\n');

// ───────── Abgleich mit dem Auftrag ─────────
const zahl = s => s === '' || s == null ? null : Number.isFinite(+String(s).replace(',', '.')) ? +String(s).replace(',', '.') : null, zeigZahl = n => n === null || n === undefined ? '' : n.toLocaleString('de-DE', { maximumFractionDigits: 3 });
// Verschlüsselte Geräte, die die Software nicht lesen konnte, mit den Schlüsseln der App nachlesen
export async function liesNach(geraete, lesen) {
  for (const g of geraete) if (!g.wert && !g.stand && g.roh) { const r = await lesen(g.roh).catch(() => null); if (!r) continue; g.status = r.status; const t = r.stichtag && !r.stichtag.startsWith('--') ? r.stichtag.split('-').reverse().join('.') : ''; if (r.stand != null) { g.stand = zeigZahl(r.stand).replace(/\./g, ''); g.einheit = r.einheit; g.selbst = true; } if (r.stichwert != null && t) { g.wert = zeigZahl(r.stichwert).replace(/\./g, ''); g.datum = t; g.selbst = true; } }
}
// ziele: [{ nr, nrn, typ, medium, neu, letzter, anfang, … }] → je Ziel { farbe, text, g, vorschlag }
export function gleicheAb(ziele, geraete) {
  const nach = new Map(), bekannt = new Set(ziele.flatMap(z => z.nrn)); for (const g of geraete) nach.set(g.nr, [...(nach.get(g.nr) || []), g]);
  return ziele.map(z => {
    const l = z.nrn.flatMap(n => nach.get(n) || []), passend = l.filter(g => klasse(g.medium) === klasse(z.medium.toLowerCase())), g = passend[0] || l[0], e = { ...z, g, vorschlag: [], text: [] }, wasser = klasse(z.medium.toLowerCase()) === 'wasser';
    if (!g) { const s = geraete.filter(x => !bekannt.has(x.nr) && klasse(x.medium) === klasse(z.medium.toLowerCase())).map(x => ({ nr: x.nr, g: Math.min(...z.nrn.map(n => aehnlich(n, x.nr) ?? 9)) })).filter(x => x.g < 9).sort((a, b) => a.g - b.g); return { ...e, farbe: 'rot', text: ['Taucht im Funk nicht auf'], vorschlag: [...new Set(s.filter(x => x.g === s[0].g).map(x => x.nr))].slice(0, 3) }; }
    if (!passend.length) e.text.push('Meldet sich als ' + mediumName(g.medium)); else if (passend.length > 1) e.text.push('Mehrere Geräte mit dieser Nummer empfangen');
    if (z.typ !== '1500' && !g.stand && !g.wert) e.text.push(g.status === 'falsch' ? 'Empfangen, der gespeicherte Schlüssel passt nicht' : 'Empfangen, aber ohne Wert. Vermutlich fehlt der Schlüssel');
    // Heizkostenverteiler beginnen nach dem Stichtag wieder bei null, deshalb nur Zähler vergleichen
    const st = zahl(g.stand); if (st !== null && z.typ !== '100') { if (!z.neu && zahl(z.letzter) !== null && st < zahl(z.letzter) - 0.001) e.text.push('Funkstand liegt unter der letzten Ablesung (' + z.letzter + ')'); if (z.neu && wasser && zahl(z.anfang) !== null && Math.abs(st - zahl(z.anfang)) > 1) e.text.push('Funkstand passt nicht zum Anfangsstand (' + z.anfang + '). Initialwert prüfen'); }
    const hinweis = wasser && passend.length && WASSER[g.medium] !== WASSER[z.medium.toLowerCase()] ? 'Funkt als ' + mediumName(g.medium) + ', geführt als ' + mediumName(z.medium.toLowerCase()) : ''; return { ...e, hinweis, farbe: e.text.length ? 'gelb' : 'gruen' };
  });
}
