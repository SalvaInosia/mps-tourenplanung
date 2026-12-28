// Symbole der Gerätearten und die Reihenfolge der Gruppen. Farbe ist nie die einzige Auskunft, der Name steht immer dabei.
const TROPFEN = 'M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z', LINIE = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
const BILD = {
  400: ['kw', `<path d="${TROPFEN}" ${LINIE}/>`], 300: ['ww', `<path d="${TROPFEN}" fill="currentColor"/>`],
  100: ['hk', `<path d="M5 5v14M9.7 5v14M14.3 5v14M19 5v14M5 8h14M5 16h14" ${LINIE}/>`], 200: ['wz', `<path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-2 1-4 2-5 .5 1.5 1.2 2 2 2 0-3 .5-6 2-8z" ${LINIE}/>`],
  500: ['kz', `<path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5" ${LINIE}/>`],
  1500: ['rm', `<circle cx="12" cy="12" r="8.5" ${LINIE}/><circle cx="12" cy="12" r="2.5" fill="currentColor"/>`], '': ['so', `<rect x="4" y="5" width="16" height="14" rx="2" ${LINIE}/><path d="M8 12h8" ${LINIE}/>`],
};
export const zeichen = typ => { const [k, d] = BILD[typ] || BILD['']; return `<span class="zei ${k}"><svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg></span>`; };

// Darstellung hell, dunkel oder wie das Gerät. Gilt nur auf diesem Gerät. Der Schnipsel im Kopf der Seite setzt sie schon vor dem ersten Bild.
const ART = [['hell', 'Hell'], ['dunkel', 'Dunkel'], ['auto', 'Automatisch']], system = () => matchMedia('(prefers-color-scheme: dark)');
const lies = () => { try { const f = localStorage.getItem('farbe'); return ART.some(x => x[0] === f) ? f : 'hell'; } catch { return 'hell'; } };
let farbe;
const setze = () => { const d = farbe === 'dunkel' || farbe === 'auto' && system().matches; document.documentElement.classList.toggle('dunkel', d); document.querySelector('meta[name=theme-color]')?.setAttribute('content', d ? '#0b0f13' : '#26323d'); };
export const farbKnopf = '<button class="rund halb" data-farbe="auf" aria-label="Darstellung hell oder dunkel"><svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/></svg></button>';
export function starteFarbe() {
  farbe = lies(); setze(); system().addEventListener?.('change', setze);
  const d = document.createElement('dialog'); d.id = 'farbwahl'; document.body.append(d);
  const male = () => { d.innerHTML = `<h2>Darstellung</h2><div class="farbseg">${ART.map(([k, t]) => `<button data-farbe="${k}" class="${k === farbe ? 'an' : ''}" aria-pressed="${k === farbe}">${t}</button>`).join('')}</div><p class="mut">Automatisch richtet sich nach der Einstellung deines Geräts.</p><button class="b zweit" data-farbe="zu">Schließen</button>`; };
  document.addEventListener('click', e => {
    const k = e.target.closest?.('[data-farbe]')?.dataset.farbe; if (!k) return;
    if (k === 'auf') { male(); return d.showModal(); } if (k === 'zu') return d.close();
    farbe = k; try { localStorage.setItem('farbe', k); } catch {} setze(); male(); d.querySelector('.an').focus();
  });
}
