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
  const eigen = zeilen.filter(z => !z.fremd), fremd = zeilen.filter(z => z.fremd), anzahl = new Map(), nach = new Map(); for (const z of eigen) anzahl.set(z.nr, (anzahl.get(z.nr) || 0) + 1); for (const z of fremd) if (z.art) nach.set(z.nr, [...(nach.get(z.nr) || []), z]);
  const zeig = z => ({ nr: z.nr, einheit: z.f[S.einheit].trim(), wer: lesbar(z.f[S.wer].trim()), medium: z.medium }), mass = z => lesbar(z.f[S.gEinheit]).startsWith('m³') ? 'm³' : '';
  const r = { eigen: eigen.length, fremd: fremd.length, gelesen: 0, korrigiert: [], pruefen: [], fehlt: [], verschluesselt: [], datum: [], leer: [] }, weg = new Set();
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
