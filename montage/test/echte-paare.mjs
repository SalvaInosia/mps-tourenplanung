// Vergleich mit echten Rückläufern (enthalten Kundendaten, liegen deshalb NICHT im Repo):
//   node test/echte-paare.mjs <paare.json>   Aufbau: [{ edatei, idatei, exp, imp }]
import { readFileSync } from 'node:fs';
import { erzeugeRuecklauf, barcode, xmlLesen } from '../src/kern.js';
import { eingabenAus, zeitAus } from './umkehr.js';
const P = JSON.parse(readFileSync(process.argv[2], 'utf8')), zeig = +(process.argv[3] || 8);
// Inhaltsvergleich: ohne Leerraum, leere Felder und Reihenfolge der Felder
const norm = k => { const c = k.c.filter(x => typeof x === 'object').map(norm).filter(Boolean).sort(), t = k.c.filter(x => typeof x === 'string').join('').trim(); return c.length || t ? `<${k.t} ${JSON.stringify(k.a)}>${c.join('')}${c.length ? '' : t}` : ''; };
let gleich = 0, inhalt = 0, heizung = 0, diff = [], bc = [0, []];
for (const p of P) {
  let r;
  try { const { erf, opt } = eingabenAus(p.exp, p.imp); r = erzeugeRuecklauf(p.exp, erf, { ...opt, jetzt: zeitAus(p.idatei), datei: p.edatei, hinweisJeGeraet: false }); } catch (e) { diff.push([p.idatei, 'FEHLER ' + e.stack.split('\n').slice(0, 2).join(' ')]); continue; }
  const soll = p.imp;
  if (r.xml === soll && r.datei.toLowerCase() === p.idatei.toLowerCase()) gleich++;
  else if (norm(xmlLesen(r.xml)) === norm(xmlLesen(soll))) inhalt++;
  // Die alte App leert HZT_TYPE, sobald die Heizungsseite geöffnet wurde
  else if (norm(xmlLesen(r.xml.replace(/<HZT_TYPE>0<\/HZT_TYPE>/, ''))) === norm(xmlLesen(soll.replace(/<HZT_TYPE>0<\/HZT_TYPE>/, '')))) heizung++;
  else { let i = 0; while (i < soll.length && r.xml[i] === soll[i]) i++; diff.push([p.idatei, i, JSON.stringify(soll.slice(i - 90, i + 130)), JSON.stringify(r.xml.slice(i - 20, i + 130))]); }
  for (const m of soll.matchAll(/<BARCODE([^>]*)>([^<]+)</g)) { const b = barcode(m[2]); const a = b ? Object.entries(b.a).map(([k, v]) => ` ${k}="${v}"`).join('') : ''; if (a === m[1]) bc[0]++; else bc[1].push([m[1], a, m[2]]); }
}
console.log(`${gleich} von ${P.length} Rückläufern Zeichen für Zeichen gleich, ${inhalt} weitere inhaltsgleich (nur Feldreihenfolge/Leerfelder), ${heizung} gleich bis auf HZT_TYPE (leer statt 0); Barcodes gleich: ${bc[0]}, abweichend: ${bc[1].length}`);
bc[1].slice(0, 3).forEach(x => console.log(x));
diff.slice(0, zeig).forEach(x => console.log(x.join('\n   ')));
process.exitCode = diff.length ? 1 : 0;
