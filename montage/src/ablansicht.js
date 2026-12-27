// Anzeige einer geprüften Ablesedatei, gemeinsam für Büroseite und Monteur-App
import { mediumName } from './ablesung.js';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const wo = x => `<b>${esc(x.nr)}</b> <span class="mut">${esc([x.einheit && 'NE ' + x.einheit, x.wer].filter(Boolean).join(', '))}</span>`;
const teil = (t, l, f, hinweis = '') => l.length ? `<section class="block"><h2>${t} (${l.length})</h2>${hinweis && `<p class="mut">${hinweis}</p>`}<ul class="abl">${l.map(x => `<li>${wo(x)}<br>${f(x)}</li>`).join('')}</ul></section>` : '';
export const vorschlagText = l => l.length ? `Ähnlich, aber unbekannt: <b>${l.map(esc).join(', ')}</b>. Bitte die Nummer am Gerät prüfen.` : 'Keine ähnliche Nummer empfangen.';
export const speicherKnopf = r => r.korrigiert.length ? '<button class="b" data-t="ablSpeichern">Korrigierte CSV speichern</button>' : '<div class="tipp">An der Datei selbst ist nichts zu korrigieren.</div>';
export const ergebnis = ({ name, r }) => `<section class="block"><h2>${esc(name)}</h2><dl class="zahlen"><dt>Geräte in der eigenen Liste</dt><dd>${r.eigen}</dd><dt>Davon mit Wert</dt><dd>${r.gelesen}</dd><dt>Durch die Korrektur dazugekommen</dt><dd>${r.korrigiert.length}</dd><dt>Nicht empfangen</dt><dd>${r.fehlt.length}</dd><dt>Unbekannte Geräte, unverändert</dt><dd>${r.fremd - r.korrigiert.length}</dd></dl>${speicherKnopf(r)}</section>
  ${teil('Nicht empfangen', r.fehlt, x => vorschlagText(x.vorschlag))}
  ${teil('Bitte prüfen', r.pruefen, x => esc(x.text) + '. Nicht übernommen.')}
  ${teil('Empfangen, aber ohne Wert', r.verschluesselt, x => { const g = r.geraete.find(y => y.nr === x.nr && y.selbst); return g ? `Mit dem Schlüssel aus der App gelesen: <b>${esc([g.stand, g.einheit].filter(Boolean).join(' '))}</b>${g.wert ? `, Stichtag ${esc(g.datum)}: <b>${esc(g.wert)}</b>` : ''}. Steht nicht in der Datei.` : 'Vermutlich fehlt der Schlüssel in der Engelmann-Software.'; })}
  ${teil('Spalte „Billing Value“ ist leer', r.leer, x => `Im Gerät steht zum ${esc(x.datum)}: <b>${esc(x.wert)} ${esc(x.mass)}</b>`, 'Nicht geändert. Bitte nach dem Einlesen nachsehen, ob der Wert in AbSys steht.')}
  ${teil('Anderer Stichtag im Gerät', r.datum, x => `Datei ${esc(x.soll)}, Gerät ${esc(x.ist)}`)}
  ${teil('Korrigiert', r.korrigiert, x => `${esc(mediumName(x.von))} (${esc(x.von)}) → <b>${esc(mediumName(x.medium))} (${esc(x.medium)})</b>, ${esc(x.datum)}: <b>${esc(x.wert)} ${esc(x.mass)}</b>`)}`;
export function sichere(bytes, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: 'text/csv' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
export const korrName = n => n.replace(/(?:\.(?:csv|txt))+$/i, '') + '_korrigiert.csv';
