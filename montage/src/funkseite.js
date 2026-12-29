// Testseite „Funk mithören“: verbindet sich mit einem Empfänger (Bluetooth oder USB über Web Serial) und zeigt, was ankommt.
// Sie ändert nichts an Aufträgen. Gehörtes bleibt nur im Arbeitsspeicher, bis die Seite neu geladen wird.
import * as F from './funk.js';
import * as M from './mbw.js';
import * as FK from './schluessel.js';
import * as DB from './speicher.js';
import * as S from './server.js';
export function baueFunk({ Z, esc, melde, gehe, kopf, male, hier, eigene }) {
  const X = { port: null, leser: null, stand: '', bytes: 0, seit: 0, tel: 0, roh: [], rohN: 0, geraete: new Map(), bund: { master: [], geraet: [] }, gefragt: new Set(), fehlt: new Set(), filter: 'alle', liste: null, baud: 115200 };
  const $ = q => document.querySelector(q), da = () => hier().s === 'funk', zahl = (v, e) => v === null || v === undefined ? '' : v.toLocaleString('de-DE', { maximumFractionDigits: 3 }) + (e ? ' ' + e : '');
  const tag = t => t ? t.startsWith('--') ? t.slice(5) + '.' + t.slice(2, 4) + '. jedes Jahres' : t.slice(8, 10) + '.' + t.slice(5, 7) + '.' + t.slice(0, 4) : '', zeit = t => new Date(t).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }), uhr = t => new Date(t).toLocaleTimeString('de-DE');

  // ───────── Schlüssel auf dem Handy: nur als nicht auslesbare CryptoKeys ─────────
  const baue = async l => (await Promise.all((l || []).map(async x => ({ h: x.h, nr: x.nr || '', ende: x.k.slice(-4), key: await F.baueKey(x.k) }))));
  const wirf = async () => { X.bund = { master: [], geraet: [] }; X.gefragt.clear(); await DB.setzeWert('funkBund', null); };
  async function ladeBund(nrn) {
    if (!Z.ich || !S.verbunden() || !navigator.onLine) return false; const alle = [...new Set([...(nrn || []), ...eigene().keys()])]; alle.forEach(n => X.gefragt.add(n));
    try { const b = await S.funkBund(alle), neu = { am: Date.now(), master: await baue(b.master), geraet: await baue(b.geraet) }; const rest = nrn ? X.bund.geraet.filter(x => !alle.includes(x.nr)) : []; neu.geraet.push(...rest); X.bund = neu; await DB.setzeWert('funkBund', { ...neu, geraet: neu.geraet.filter(x => eigene().has(x.nr)) }); return true; }
    catch (e) { alle.forEach(n => X.gefragt.delete(n)); if (/freigegeben/.test(e.message)) await wirf(); throw e; }
  }
  const nochmal = async () => { for (const g of X.geraete.values()) if (g.t && ['fehlt', 'falsch'].includes(g.status)) await werte(g.t, true); zeige(); };

  // ───────── Auswerten ─────────
  let kette = Promise.resolve();
  const nimm = l => { for (const t of l) kette = kette.then(() => werte(t)).catch(e => console.warn('Funk', e)); };
  async function werte(t, wieder) {
    const r = await F.lies(t, o => F.waehle(X.bund, o)), id = r.h + r.nr, a = X.geraete.get(id) || { n: 0, erst: Date.now() }; if (!wieder) { X.tel++; a.n++; a.zuletzt = Date.now(); }
    // Geräte senden abwechselnd verschiedene Telegramme. Was schon gelesen wurde, darf ein leereres nicht überschreiben.
    const gut = a.status === 'ok' || a.status === 'offen' && a.stand !== null && a.stand !== undefined; for (const [k, v] of Object.entries(r)) if (!(gut && ['status', 'mit'].includes(k) && !['ok'].includes(r.status)) && v !== null && v !== undefined && v !== '') a[k] = v;
    if (r.stand !== null && r.stand !== undefined || a.stand !== null && a.stand !== undefined) delete a.offen; if (['fehlt', 'falsch'].includes(r.status) || !a.t) a.t = t; X.geraete.set(id, a);
    if (r.status === 'fehlt' || r.status === 'falsch') for (const n of [r.nr, r.modul]) if (n && !X.gefragt.has(n)) X.fehlt.add(n);
    zeige();
  }
  // Schlüssel für gehörte Geräte nachladen, gebündelt
  setInterval(async () => { if (!da() || !X.fehlt.size || !navigator.onLine || !Z.ich) return; const l = [...X.fehlt]; X.fehlt.clear(); if (await ladeBund(l).catch(() => false)) nochmal(); }, 3000);

  // ───────── Empfänger ─────────
  const sammler = new F.Sammler(); let pause;
  const merkRoh = b => { if (X.rohN < 4e6) { X.roh.push([Date.now() - X.seit, F.zuHex(b)]); X.rohN += b.length; } };
  // Meldungen der Abfrage: Kennung des Empfängers, ein Telegramm oder „antwortet nicht“
  function vomMbw(m) {
    if (m.version) { X.geraet = m.version; X.stumm = false; } else if (m.stumm) X.stumm = true; else if (m.fehler) console.warn('Empfänger', m.fehler); else { X.akkuLeer = m.akkuLeer; merkRoh(m.roh); if (m.t) nimm([m.t]); else X.fremd++; }
    zeige();
  }
  function kommt(b) { X.bytes += b.length; if (X.mbw?.(b)) return; merkRoh(b); nimm(sammler.gib(b)); clearTimeout(pause); pause = setTimeout(() => nimm(sammler.pause()), 700); zeige(); }
  let wach; const haltWach = async an => { try { if (an) wach = await navigator.wakeLock?.request('screen'); else { await wach?.release(); wach = null; } } catch { /* nicht nötig */ } };
  document.addEventListener('visibilitychange', () => { if (!document.hidden && X.port) haltWach(true); });
  async function verbinde() {
    let p; try { p = await navigator.serial.requestPort(); } catch (e) { if (e.name !== 'NotFoundError') melde('Auswahl nicht möglich: ' + e.message, 'schlecht'); return; }
    X.stand = 'Verbinde …'; male();
    try { await p.open({ baudRate: X.baud, bufferSize: 8192 }); } catch (e) { X.stand = ''; male(); return melde('Verbindung nicht möglich. Ist der Empfänger eingeschaltet und keine andere App mit ihm verbunden? (' + e.message + ')', 'schlecht'); }
    Object.assign(X, { port: p, stand: 'Verbunden', bytes: 0, tel: 0, seit: Date.now(), roh: [], rohN: 0, geraet: null, stumm: false, akkuLeer: false, fremd: 0, mbw: null }); haltWach(true); male(); let grund = '';
    if (p.writable) X.mbw = M.abfrage({ laeuft: () => X.port === p, melde: vomMbw, sende: async b => { const w = p.writable.getWriter(); try { await w.write(b); } finally { w.releaseLock(); } } });
    while (X.port === p && p.readable && !grund) { X.leser = p.readable.getReader(); try { for (;;) { const { value, done } = await X.leser.read(); if (done) { grund = 'getrennt'; break; } if (value) kommt(value); } } catch (e) { if (!['BufferOverrunError', 'FramingError', 'ParityError', 'BreakError'].includes(e.name)) grund = 'Verbindung verloren'; } finally { X.leser.releaseLock(); } }
    if (X.port === p) { await p.close().catch(() => {}); X.port = null; X.stand = 'Verbindung verloren'; haltWach(false); if (da()) male(); melde('Die Verbindung zum Empfänger ist abgebrochen.', 'schlecht'); }
  }
  async function trenne() { const p = X.port; X.port = null; X.stand = ''; await X.leser?.cancel().catch(() => {}); await new Promise(ok => setTimeout(ok, 50)); await p?.close().catch(() => {}); haltWach(false); male(); }

  // ───────── Anzeige ─────────
  const STAND = { ok: ['gut', 'Entschlüsselt'], fehlt: ['warn', 'Schlüssel fehlt'], falsch: ['warn', 'Schlüssel passt nicht'], unbekannt: ['warn', 'Nicht lesbar'], offen: ['blau', 'Unverschlüsselt'] };
  const problem = g => ['fehlt', 'falsch', 'unbekannt'].includes(g.status) || !!g.offen;
  function karte(g, mein) {
    const wo = mein.get(g.nr) || mein.get(g.modul), [f, t] = STAND[g.status];
    return `<section class="block kompakt"><div class="z1"><b>${esc(g.nr)}</b><span class="marke ${f}">${t}</span></div><p>${esc(F.herstName(g.h))} · ${esc(F.artName(g.art))}${g.modul ? ' · Funkmodul ' + esc(g.modul) : ''}</p>${wo ? `<p class="neu">Im Auftrag: ${esc(wo)}</p>` : ''}
    <dl class="zahlen">${g.stand !== null && g.stand !== undefined ? `<dt>Stand</dt><dd>${esc(zahl(g.stand, g.einheit))}</dd>` : ''}${g.stichwert !== null && g.stichwert !== undefined ? `<dt>Stichtag ${esc(tag(g.stichtag))}</dt><dd>${esc(zahl(g.stichwert, g.einheit))}</dd>` : ''}${g.monatswert !== null && g.monatswert !== undefined ? `<dt>Monatsende ${esc(tag(g.monat))}</dt><dd>${esc(zahl(g.monatswert, g.einheit))}</dd>` : ''}</dl>${g.offen ? `<p class="auf">${esc(g.offen)}</p>` : ''}${g.zeit ? `<p class="mut">Uhr im Gerät: ${esc(tag(g.zeit.slice(0, 10)) + ' ' + g.zeit.slice(11))}</p>` : ''}
    <p class="mut">${g.mit ? (g.mit.art === 'geraet' ? 'Einzelschlüssel' : 'Masterkey ' + esc(F.herstName(g.mit.h))) + ' •••• ' + esc(g.mit.ende) + ' · ' : ''}${g.n}× empfangen, zuletzt ${esc(uhr(g.zuletzt))}</p></section>`;
  }
  const status = () => !X.port ? esc(X.stand || 'Kein Empfänger verbunden') : `<b>Verbunden</b> seit ${esc(uhr(X.seit))}. ${X.geraet ? 'Empfänger erkannt, Version ' + esc(X.geraet.v) + '. ' : ''}${X.geraete.size} Geräte, ${X.tel} Telegramme.${X.akkuLeer ? ' <b>Akku des Empfängers fast leer.</b>' : ''}${!X.tel ? X.fremd ? ' Es kommt Funk an, die App kann ihn aber nicht lesen. Bitte den Mitschnitt speichern.' : X.stumm ? ' Der Empfänger antwortet nicht. Bitte trennen, den Empfänger aus- und einschalten, 5 Sekunden warten und neu verbinden.' : !X.geraet && X.bytes > 60 ? ' Es kommen Daten an, die App erkennt darin aber noch keine Telegramme. Bitte ein paar Minuten warten und dann den Mitschnitt speichern.' : Date.now() - X.seit > 45000 ? ' Bisher kommt nichts an. Manche Geräte senden nur alle paar Minuten und nur tagsüber.' : ' Warte auf das erste Gerät …' : ''}`;
  function listeHtml() {
    const mein = eigene(), alle = [...X.geraete.values()], l = alle.filter(g => X.filter === 'alle' || (X.filter === 'mein' ? mein.has(g.nr) || mein.has(g.modul) : problem(g))).sort((a, b) => (mein.has(b.nr) || mein.has(b.modul)) - (mein.has(a.nr) || mein.has(a.modul)) || b.zuletzt - a.zuletzt), fehlt = X.filter === 'mein' ? [...mein].filter(([n]) => !alle.some(g => g.nr === n || g.modul === n)) : [];
    return l.map(g => karte(g, mein)).join('') + (fehlt.length ? `<section class="block kompakt"><h2>Noch nicht empfangen</h2>${fehlt.map(([n, w]) => `<p>${esc(n)} <span class="mut">${esc(w)}</span></p>`).join('')}</section>` : '') || (X.geraete.size ? '<p class="leer">Hier ist nichts dabei.</p>' : '');
  }
  let geplant; function zeige() { if (geplant) return; geplant = setTimeout(() => { geplant = 0; if (!da()) return; $('#funkstand').innerHTML = status(); $('#funkliste').innerHTML = listeHtml(); $('#funksp').disabled = !X.roh.length; }, 350); }
  setInterval(() => { if (da() && X.port) zeige(); }, 15000);
  const bundText = () => X.bund.master.length + X.bund.geraet.length ? `${X.bund.master.length} ${X.bund.master.length === 1 ? 'Masterkey' : 'Masterkeys'} und ${X.bund.geraet.length} Einzelschlüssel auf diesem Handy, Stand ${esc(zeit(X.bund.am))}.` : 'Noch keine Schlüssel auf diesem Handy.';
  function seiteFunk() {
    const kann = 'serial' in navigator;
    return kopf('Funk mithören') + `<main><section class="block"><p id="funkstand">${status()}</p>${!kann ? '<div class="tipp warn">Dieser Browser kann keinen Empfänger ansprechen. Nötig ist Chrome auf Android (ab Version 138) oder Chrome beziehungsweise Edge am Windows-PC. Auf dem iPhone geht es nicht.</div>' : X.port ? '<button class="b zweit" data-t="funkTrennen">Trennen</button>' : `<button class="b" data-t="funkVerbinden" ${X.stand === 'Verbinde …' ? 'disabled' : ''}>Empfänger verbinden</button><p class="mut">Den Empfänger einschalten, 5 Sekunden warten und in den Bluetooth-Einstellungen des Handys koppeln (PIN 0000). Andere Ablese-Apps vorher schließen.</p>`}</section>
    <section class="block kompakt"><p id="funkbund">${bundText()}</p><button class="link" data-t="fkey">Funkschlüssel verwalten</button></section>
    <div class="arten">${[['alle', 'Alle'], ['mein', 'Aus Aufträgen'], ['problem', 'Nicht lesbar']].map(([k, t]) => `<button data-t="funkFilter" data-k="${k}" class="${X.filter === k ? 'an' : ''}" aria-pressed="${X.filter === k}">${t}</button>`).join('')}</div>
    <div id="funkliste" class="stapel">${listeHtml()}</div>
    <details class="block"><summary>Mitschnitt und Technik</summary><p class="mut">Der Mitschnitt enthält alles, was der Empfänger geliefert hat. Darin stehen Gerätenummern und unverschlüsselte Stände, auch von Nachbarn, aber keine Schlüssel.</p><button class="b zweit" id="funksp" data-t="funkSpeichern" ${X.roh.length ? '' : 'disabled'}>Mitschnitt speichern</button><label class="b zweit datei">Mitschnitt öffnen<input type="file" accept=".txt,text/plain" data-funkdatei></label>
    <label class="f"><span>Telegramm von Hand (Hex)</span><textarea id="funkhex" rows="3" spellcheck="false" autocapitalize="off"></textarea></label><button class="b zweit" data-t="funkHex">Auswerten</button>
    <label class="f"><span>Geschwindigkeit, nur bei USB wichtig</span><select id="funkbaud">${[2400, 9600, 19200, 38400, 57600, 115200, 921600].map(x => `<option ${x === X.baud ? 'selected' : ''}>${x}</option>`).join('')}</select></label>${X.port ? '<label class="f"><span>Befehl an den Empfänger (Hex)</span><input id="funkbefehl" autocomplete="off" spellcheck="false"></label><button class="b zweit" data-t="funkSenden">Befehl senden</button>' : ''}</details></main>`;
  }
  const text = async t => { let n = X.tel; const s = new F.Sammler(); for (const z of t.split(/\r?\n/)) { const m = z.replace(/#.*/, '').trim().match(/^(?:\d+ms )?([0-9a-f\s]+)$/i); if (!m) continue; const b = F.ausHex(m[1]), a = b[0] === 1 && b[1] === 0xfe ? new M.Antworten().gib(b).map(M.telegramm).filter(x => x?.t) : []; nimm(a.length ? a.map(x => x.t) : s.gib(b)); } nimm(s.pause()); await kette; if (X.tel === n) melde('Darin ist kein Telegramm zu erkennen.', 'schlecht'); else melde(X.tel - n + (X.tel - n === 1 ? ' Telegramm' : ' Telegramme') + ' ausgewertet.', 'gut'); zeige(); };
  document.addEventListener('change', async e => { if (e.target.id === 'funkbaud') X.baud = +e.target.value; if (e.target.dataset.funkdatei != null && e.target.files[0]) { const d = e.target.files[0]; e.target.value = ''; if (d.size > 2e7) return melde('Die Datei ist zu groß.', 'schlecht'); text(await d.text()); } });

  // ───────── Seite Funkschlüssel ─────────
  function seiteFkey() {
    const l = X.liste, n = l ? Object.values(l.anzahl).reduce((a, b) => a + b, 0) : 0;
    return kopf('Funkschlüssel') + `<main>${Z.ich ? FK.formHtml() : '<div class="tipp warn">Zum Eintragen bitte zuerst in den Einstellungen anmelden.</div>'}<section class="block"><h2>Gespeichert</h2>${!l ? `<p class="mut">${Z.ich ? 'Lädt …' : 'Nur mit Anmeldung sichtbar.'}</p>` : l.master.length || n ? l.master.map(x => FK.zeile(x, zeit)).join('') + (n ? `<p>${n} Einzelschlüssel: ${Object.entries(l.anzahl).map(([h, a]) => esc(F.herstName(h) || 'ohne Hersteller') + ' ' + a).join(', ')}</p>` : '') : '<p class="mut">Noch keine Schlüssel gespeichert.</p>'}<p class="mut">Listen aus Excel lädt das Büro auf der Büroseite unter „Funkschlüssel“ hoch. Ändern und löschen kann auch nur das Büro.</p></section></main>`;
  }
  const ladeListe = async () => { X.liste = await S.funkListe(''); if (hier().s !== 'fkey' || $('#fkK')?.value) return; const h = $('#fkH')?.value; male(); if (h && $('#fkH')) $('#fkH').value = h; };
  return {
    seiten: { funk: seiteFunk, fkey: seiteFkey }, wirf,
    // Schlüssel für bestimmte Geräte, ohne Netz nur die schon auf dem Handy gespeicherten
    bund: async nrn => { X.bund = await DB.wert('funkBund').catch(() => null) || X.bund; await ladeBund(nrn).catch(() => {}); return X.bund; },
    // Beim Laden der Aufträge: Schlüssel auffrischen, aber nur auf Handys, die Funk benutzen
    auffrischen: async () => { if (await DB.wert('funkBund')) await ladeBund(); },
    tun: {
      funk: async () => { X.bund = await DB.wert('funkBund').catch(() => null) || X.bund; gehe({ s: 'funk' }); try { if (await ladeBund()) { if (da()) $('#funkbund').innerHTML = bundText(); nochmal(); } } catch (e) { melde('Schlüssel nicht geladen: ' + e.message, 'schlecht'); } },
      funkVerbinden: verbinde, funkTrennen: trenne, funkFilter: t => { X.filter = t.dataset.k; const y = scrollY; male(); scrollTo(0, y); },
      funkSpeichern: () => { const kopf = `# Mitschnitt Funk ${new Date(X.seit || Date.now()).toISOString()}\n# ${X.baud} Baud, ${X.bytes} Bytes, ${X.tel} Telegramme\n# ${navigator.userAgent}\n`, a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([kopf + X.roh.map(([t, h]) => t + 'ms ' + h).join('\n') + '\n'], { type: 'text/plain' })); a.download = 'funk-mitschnitt-' + new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-') + '.txt'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); },
      funkHex: () => text($('#funkhex').value),
      funkSenden: async () => { const b = F.ausHex($('#funkbefehl').value); if (!b.length || !X.port?.writable) return; const w = X.port.writable.getWriter(); try { await w.write(b); X.roh.push([Date.now() - X.seit, '# gesendet ' + F.zuHex(b)]); melde('Gesendet: ' + b.length + ' Bytes.', 'gut'); } finally { w.releaseLock(); } },
      fkey: () => { gehe({ s: 'fkey' }); if (Z.ich) ladeListe().catch(e => melde(e.message, 'schlecht')); },
      fkeyNeu: async t => {
        let x; try { x = FK.liesForm(); } catch (e) { return melde(e.message, 'schlecht'); } t.disabled = true;
        try { const m = FK.gespeichert(x, await S.funkSetzen([x], false)); $('#fkK').value = ''; await ladeListe(); await ladeBund().then(nochmal).catch(() => {}); melde(m, 'gut'); } catch (e) { melde(e.message, 'schlecht'); } finally { t.disabled = false; }
      },
    },
    zustand: X, nimm: b => kommt(b),
  };
}
