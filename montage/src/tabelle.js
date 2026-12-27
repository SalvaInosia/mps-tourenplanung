// Liest Schlüssellisten aus Excel (.xlsx) oder CSV/Text. Zahlen bleiben so, wie sie in der Datei stehen, damit gerundete Schlüssel auffallen.
import { funkNr, pruefeKey, HERSTELLER } from './funk.js';
async function entpacke(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), aus = new Map(); let e = b.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error('Die Excel-Datei ist beschädigt.');
  let p = v.getUint32(e + 16, true); const n = v.getUint16(e + 10, true);
  for (let i = 0; i < n; i++) {
    const art = v.getUint16(p + 10, true), len = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl)), o = v.getUint32(p + 42, true); p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    if (!/^xl\/(workbook\.xml|sharedStrings\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/.test(name)) continue; if (v.getUint32(p - 4, true) === 0 && len === 0) continue;
    const q = o + 30 + v.getUint16(o + 26, true) + v.getUint16(o + 28, true), roh = b.subarray(q, q + len);
    aus.set(name, art === 0 ? new TextDecoder().decode(roh) : await new Response(new Blob([roh]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text());
  }
  return aus;
}
const spalte = r => { let n = 0; for (const c of r.replace(/\d/g, '')) n = n * 26 + c.charCodeAt(0) - 64; return n - 1; };
async function excel(b) {
  const d = await entpacke(b), xml = t => new DOMParser().parseFromString(t, 'application/xml'), alle = (w, n) => [...w.getElementsByTagNameNS('*', n)], text = w => alle(w, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');
  const st = d.has('xl/sharedStrings.xml') ? alle(xml(d.get('xl/sharedStrings.xml')), 'si').map(text) : [], rel = new Map(alle(xml(d.get('xl/_rels/workbook.xml.rels') || '<x/>'), 'Relationship').map(r => [r.getAttribute('Id'), r.getAttribute('Target').replace(/^\/?(xl\/)?/, 'xl/')]));
  return alle(xml(d.get('xl/workbook.xml') || '<x/>'), 'sheet').map(s => ({ name: s.getAttribute('name'), zeilen: alle(xml(d.get(rel.get(s.getAttribute('r:id'))) || '<x/>'), 'row').map(z => { const l = []; for (const c of alle(z, 'c')) { const w = alle(c, 'v')[0]?.textContent ?? '', t = c.getAttribute('t'); l[c.getAttribute('r') ? spalte(c.getAttribute('r')) : l.length] = (t === 's' ? st[+w] ?? '' : t === 'inlineStr' ? text(c) : w).trim(); } return Array.from(l, x => x ?? ''); }) })).filter(s => s.zeilen.some(z => z.some(Boolean)));
}
export function csv(t) {
  t = t.replace(/^\uFEFF/, ''); const kopf = t.split(/\r?\n/, 5).join('\n'), tr = [';', '\t', ',', '|'].map(c => [c, kopf.split(c).length]).sort((a, b) => b[1] - a[1])[0], T = tr[1] > 1 ? tr[0] : ';', l = [[]]; let f = '', q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"') { if (t[i + 1] === '"') { f += c; i++; } else q = false; } else f += c; } else if (c === '"' && !f.trim()) { q = true; f = ''; } else if (c === T) { l.at(-1).push(f.trim()); f = ''; } else if (c === '\n') { l.at(-1).push(f.trim()); f = ''; l.push([]); } else f += c; }
  l.at(-1).push(f.trim()); return l.map(z => z.map(x => x.replace(/^="?(.*?)"?$/, '$1'))).filter(z => z.some(Boolean));
}
export async function liesDatei(datei) {
  const b = new Uint8Array(await datei.arrayBuffer());
  if (b[0] === 0x50 && b[1] === 0x4b) { const l = await excel(b); if (!l.length) throw new Error('In der Excel-Datei steht nichts.'); return l; }
  if (b[0] === 0xd0 && b[1] === 0xcf) throw new Error('Alte oder mit Passwort geschützte Excel-Datei. Bitte ohne Passwort als .xlsx oder CSV speichern.');
  let t; if (b[0] === 0xff && b[1] === 0xfe) t = new TextDecoder('utf-16le').decode(b); else try { t = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { t = new TextDecoder('windows-1252').decode(b); }
  const z = csv(t); if (!z.length) throw new Error('Die Datei ist leer.'); return [{ name: '', zeilen: z }];
}
// Hersteller aus Kürzel oder Name, auch „Qundis GmbH“
export const herstAus = t => { const s = String(t ?? '').trim(), k = s.toUpperCase(); if (HERSTELLER.some(x => x[0] === k)) return k; const n = HERSTELLER.find(x => s.toLowerCase().startsWith(x[1].toLowerCase().split(/[ +-]/)[0])); return n ? n[0] : /^[A-Z]{3}$/.test(k) ? k : ''; };
// Schlägt vor, welche Spalte was enthält
export function rateSpalten(zeilen) {
  const n = Math.max(...zeilen.map(z => z.length)), probe = zeilen.slice(0, 60), anteil = (s, f) => probe.filter(z => f(z[s] || '')).length, kopf = (zeilen[0] || []).map(x => x.toLowerCase()), beste = (f, re, ohne = []) => { let b = -1, p = 0; for (let s = 0; s < n; s++) { if (ohne.includes(s)) continue; const w = anteil(s, f) + (re.test(kopf[s] || '') ? probe.length / 2 + 1 : 0); if (w > p) { p = w; b = s; } } return b; };
  const key = beste(x => /^[0-9a-f]{32}$/i.test(x.replace(/[\s:-]/g, '')), /schl(ü|ue)ssel|\bkey|aes/), h = beste(x => !!x && HERSTELLER.some(y => y[0] === herstAus(x)), /herst|manuf|fabrikat/, [key]), nr = beste(x => /^(\d?[A-Z]{3})?\d{7,10}$/i.test(x.replace(/\s/g, '')), /ger(ä|ae)te.?n|serie|serial|z(ä|ae)hler.?n|fab|meter.?id|^id$|^nr/, [key, h]);
  return { key, h, nr };
}
// Prüft die Zeilen. Ergebnis: { gut: [{ h, nr, k }], schlecht: [{ zeile, text }] }. Ohne Nummer ist es ein Masterkey.
export function werteAus(zeilen, sp, hFest = '') {
  const gut = new Map(), schlecht = [];
  zeilen.forEach((z, i) => {
    const kw = z[sp.key] || '', nw = sp.nr >= 0 ? z[sp.nr] || '' : '', hw = sp.h >= 0 ? z[sp.h] || '' : ''; if (!kw && !nw && !hw) return; const p = pruefeKey(kw);
    if (i === 0 && p.fehler && !/\d{5}/.test(kw + nw)) return; // Überschrift
    const f = nw ? funkNr(nw) : null, h = herstAus(hw) || f?.h || hFest, sag = text => schlecht.push({ zeile: i + 1, text: (nw ? 'Gerät ' + nw + ': ' : '') + text });
    if (p.fehler) return sag(p.fehler); if (nw && !f) return sag('Gerätenummer ist nicht lesbar'); if (hw && !herstAus(hw) && !hFest) return sag('Hersteller „' + hw + '“ ist unbekannt'); if (!f && !h) return sag('Weder Gerätenummer noch Hersteller');
    const id = f ? h + f.nr : h + p.k, da = gut.get(id); if (da && da.k !== p.k) return sag('Nummer steht doppelt mit verschiedenen Schlüsseln, der erste gilt'); gut.set(id, { h, nr: f?.nr || '', k: p.k });
  });
  return { gut: [...gut.values()], schlecht };
}
