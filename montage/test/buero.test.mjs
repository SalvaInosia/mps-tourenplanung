// Bedient die gebaute Büroseite. Vorher: npm run build
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync, existsSync } from 'node:fs'; import { createRequire } from 'node:module';
import * as K from '../src/kern.js'; import { DEMO_AUFTRAG, DEMO_STAMM } from '../src/demo.js';
const { chromium } = createRequire(import.meta.url)('playwright'), D = new URL('../dist/', import.meta.url).pathname, bild = process.env.BILDER, d = '15.01.2027 09:12', F = i => ({ f: `ZTA-A-2026-9001-${i}.jpg`, d });
const erf = { memo: 'Schlüssel beim <b>Hausmeister</b>', ne: { '0001': { datum: d, stat: 1, code: '', memo: '', geraete: [
  { art: 'bestand', id: '0001-400-000004711', typ: '400', status: '1', ausbau: '15.01.2027', stand: '120', grund: 'Eichtausch', datum: d, fotos: [F(1)], zt: { nr: '078094517', einbau: '15.01.2027', stand: '0', name: 'Wohnungszähler kalt 80 mm', key: 'DEMO-KWZ-80', barcode: 'x', raum: 'BA', fotos: [F(2)] } },
  { art: 'bestand', id: '0001-100-000008801', typ: '100', status: '5', code: 'M001', memo: '', datum: d, fotos: [F(3)] },
  { art: 'neu', id: 'n1', typ: '100', nr: '055555555', name: 'Heizkostenverteiler Funk', key: 'DEMO-HKV', raum: 'WO', einbau: '15.01.2027', stand: '0', barcode: 'x', datum: d, fotos: [F(4)], hk: { grp: '5', art: 'GR', lang: '20', hoch: '600', tief: '110', g: '50', ahkv: '1', fotos: [F(5)] } }] } } };
const a = K.leseAuftrag(DEMO_AUFTRAG), pruefung = K.pruefeAuftrag(a, erf), alt = '2026-01-01T08:00:00Z';
const zeile = (id, o) => ({ id, auftrag_id: 5, auftrag_nr: 'A-2026-9001', datei: `ZTA-A-2026-9001_2027-01-15-11-30-0${id}.XML`, monteur_nr: '7', teil: false, status: 'pruefung', ohne_xml: false, pruefung, erstellt_am: alt, ...o });
test('Büro prüft, gibt zurück und gibt frei', async t => {
  let alte = [{ id: 9, datei: 'ZTN-A-2026-7777_2026-12-21-15-42-18.XML', auftrag_nr: 'A-2026-7777', monteur_nr: '7', seit: '2026-12-21T14:46:00Z', bestaetigt_am: null, fehler: null }];
  const b = await chromium.launch(); t.after(() => b.close()); const k = await b.newContext({ viewport: { width: 1300, height: 900 }, locale: 'de-DE' }), p = await k.newPage(); p.setDefaultTimeout(6000);
  const fehler = [], ent = []; let rolle = 'monteur'; p.on('pageerror', e => fehler.push(e.message));
  let l = [zeile(1), zeile(2, { pruefung: [{ ne: '', nr: '', art: 'wieder', text: 'Altgerät 8801 wieder montiert' }] }), zeile(3, { status: 'geschrieben', pruefung: [], geschrieben_am: alt }), zeile(4, { status: 'geschrieben', pruefung: [], geschrieben_am: alt, eingelesen_am: alt })];
  await k.route('https://montage.test/**', r => { const f = new URL(r.request().url()).pathname.replace('/montage/', ''); if (f === '/tp-config.json') return r.fulfill({ json: { url: 'https://db.montage.test', key: 'k' } }); return existsSync(D + f) ? r.fulfill({ body: readFileSync(D + f), contentType: f.endsWith('html') ? 'text/html' : 'image/svg+xml' }) : r.fulfill({ status: 404 }); });
  await k.route('https://db.montage.test/**', r => {
    const q = r.request(), url = new URL(q.url()), u = url.pathname, h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, json = (j, s = 200) => r.fulfill({ status: s, headers: h, json: j });
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h });
    const user = { id: '00000000-0000-0000-0000-000000000002', aud: 'authenticated', role: 'authenticated', email: 'b@x', app_metadata: {}, user_metadata: {}, created_at: alt };
    if (u.endsWith('/token')) return json({ access_token: 'x.' + Buffer.from(JSON.stringify({ exp: 4e9, sub: user.id })).toString('base64url') + '.x', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: 4e9, user }); if (u.endsWith('/logout')) assert.equal(url.searchParams.get('scope'), 'local', 'Abmelden darf andere Geräte nicht abmelden'); if (u.endsWith('/logout')) return r.fulfill({ status: 204, headers: h });
    if (u.endsWith('/montage_ich')) return json({ name: 'Büro', rolle, absys_nr: null, monteure: [{ nr: '7', name: 'M Eins' }] }); if (u.endsWith('/montage_stammdaten')) return json(DEMO_STAMM);
    if (u.endsWith('/montage_entscheiden')) { const e = q.postDataJSON(); if (e.p_was === 'frei' && e.p_id === 2) return json({ message: 'Wiedermontagen sind für die automatische Übergabe noch gesperrt.' }, 400); ent.push(e); l = l.map(x => x.id === e.p_id ? e.p_was === 'eingelesen' ? { ...x, eingelesen_am: new Date().toISOString() } : { ...x, status: e.p_was === 'zurueck' ? 'zurueck' : 'offen', notiz: e.p_notiz, entschieden_am: new Date().toISOString() } : x); return r.fulfill({ status: 204, headers: h }); }
    if (u.endsWith('/montage_alt_liste')) return json(alte); if (u.endsWith('/montage_alt_eingelesen')) { assert.equal(q.postDataJSON().p_id, 9); alte = alte.map(x => ({ ...x, bestaetigt_am: alt })); return r.fulfill({ status: 204, headers: h }); }
    if (u.endsWith('/montage_rueck')) return url.searchParams.get('id') ? json({ id: 1, inhalt: DEMO_AUFTRAG, erf, fotos: [1, 2, 3, 4, 5].map(i => F(i).f), unterschriften: [], auftrag_id: 5, xml_eingang: { inhalt: DEMO_AUFTRAG } }) : json(l.filter(x => !url.searchParams.get('status') || ['pruefung', 'offen'].includes(x.status)));
    if (u.includes('/object/sign/montage-fotos')) return q.method() === 'POST' ? json(q.postDataJSON().paths.map(x => ({ path: x, signedURL: '/object/sign/montage-fotos/' + x + '?token=t', error: null }))) : r.fulfill({ headers: h, body: readFileSync(D + 'icon-192.png'), contentType: 'image/png' });
    return json({}, 404);
  });
  const tipp = s => p.locator(s).first().click(), an = async () => { await p.locator('#email').fill('b@x'); await p.locator('#pass').fill('gut'); await tipp('[data-t=anmelden]'); };
  await p.goto('https://montage.test/montage/buero.html'); await an(); await p.getByText('nur für das Büro').waitFor(); rolle = 'buero'; await an();
  await p.locator('.karte').first().waitFor(); assert.equal(await p.locator('.karte').count(), 2);
  await tipp('[data-id="1"]'); await p.locator('.gz').first().waitFor(); const txt = await p.locator('.detail').innerText();
  for (const r of [/kleiner als die letzte Ablesung/, /vorher 1, nachher 2/, /ohne Vorgänger/, /20 Glieder/, /<b>Hausmeister<\/b>/]) assert.match(txt, r);
  await p.waitForFunction(() => [...document.querySelectorAll('.foto img')].length === 5 && [...document.querySelectorAll('.foto img')].every(i => i.naturalWidth)); if (bild) await p.screenshot({ path: bild + '/buero.png' });
  await tipp('[data-w=zurueck]'); await p.getByText('Bitte eine Notiz').waitFor(); assert.equal(ent.length, 0); await p.locator('#notiz').fill('Stand prüfen'); await tipp('[data-w=zurueck]'); await p.getByText('bekommt den Auftrag zurück').waitFor(); assert.deepEqual(ent[0], { p_id: 1, p_was: 'zurueck', p_notiz: 'Stand prüfen' });
  await tipp('[data-id="2"]'); await p.getByText('Enthält eine Wiedermontage').waitFor(); await tipp('[data-w=frei]'); await p.getByText('noch gesperrt').waitFor(); await p.locator('#notiz').fill('A gesetzt'); await tipp('[data-w=manuell]'); await p.getByText('Nichts zu prüfen').waitFor();
  await tipp('[data-k=problem]'); await p.getByText('noch nicht bestätigt').waitFor(); assert.equal(await p.locator('.karte').count(), 1); if (bild) await p.screenshot({ path: bild + '/buero-problem.png' });
  await tipp('.karte'); await tipp('[data-t=eingelesen]'); await p.getByText('jetzt unter „Erledigt“').waitFor(); assert.equal(ent.at(-1).p_was, 'eingelesen'); await p.getByText('Keine Einträge').waitFor(); await tipp('[data-k=fertig]'); await p.getByText('Von AbSys eingelesen').first().waitFor();
  await tipp('[data-k=alt]'); await p.getByText('A-2026-7777').first().waitFor(); if (bild) await p.screenshot({ path: bild + '/buero-alt.png' }); await tipp('[data-t=altEingelesen]'); await p.getByText('wird beim nächsten Lauf verschoben').waitFor();
  await p.setViewportSize({ width: 390, height: 800 }); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); assert.deepEqual(fehler, []);
});
