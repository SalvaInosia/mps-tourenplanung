// Bedient die gebaute App wie ein Monteur auf dem Handy. Vorher: npm run build
import test from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http'; import { readFileSync, existsSync } from 'node:fs'; import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const D = new URL('../dist/', import.meta.url).pathname, TYP = { html: 'text/html', js: 'text/javascript', json: 'application/json', svg: 'image/svg+xml', png: 'image/png' };
const bild = process.env.BILDER;
test('Vom Auftrag bis zur Rücklauf-Datei', async t => {
  const srv = http.createServer((q, a) => { const p = q.url.split('?')[0].replace(/^\/montage\//, '') || 'index.html', f = D + p; if (!q.url.startsWith('/montage/') || !existsSync(f)) { a.writeHead(404); return a.end(); } a.writeHead(200, { 'content-type': TYP[p.split('.').pop()] }); a.end(readFileSync(f)); }).listen(0);
  const b = await chromium.launch(), url = `http://127.0.0.1:${srv.address().port}/montage/`;
  t.after(async () => { await b.close(); srv.closeAllConnections(); srv.close(); });
  const k = await b.newContext({ ...devices['Pixel 7'], locale: 'de-DE', acceptDownloads: true }), p = await k.newPage(), fehler = []; p.setDefaultTimeout(6000);
  p.on('pageerror', e => fehler.push(e.message)); let nr = 0;
  const foto = async n => { if (bild) { await p.waitForTimeout(80); await p.screenshot({ path: `${bild}/${String(++nr).padStart(2, '0')}-${n}.png` }); } };
  const tipp = s => p.locator(s).first().click(), text = s => p.getByLabel(s, { exact: true }).check(), f = n => p.locator(`#app [data-f="${n}"]`);
  const breite = async () => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Seite ist breiter als das Handy');
  await p.goto(url); await tipp('[data-t=demo]'); await foto('liste'); await breite();
  await tipp('.karte'); await foto('auftrag'); await breite();
  await tipp('[data-ne="0001"]'); await foto('ne'); await breite();
  // Ansehen ohne Eingabe hinterlässt nichts
  await tipp('.ger >> nth=0'); await tipp('[data-t=zurueck]'); await p.locator('.ger').first().waitFor().catch(async e => { console.log(fehler, (await p.locator('body').innerText()).slice(0, 300)); throw e; }); assert.equal(await p.getByText('Angefangen').count(), 0);
  // Kaltwasserzähler tauschen
  await tipp('.ger >> nth=0'); await text('Ausgebaut und neues Gerät eingebaut'); await tipp('[data-t=geraetFertig]'); assert.match(await p.locator('#pruef').innerText(), /Ausbaugrund fehlt/);
  await f('stand').fill('190,5'); await f('grund').selectOption('Eichtausch');
  await p.locator('[data-foto-neu="fotos"]').setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: readFileSync(D + 'icon-512.png') }); await p.locator('.foto img[src]').waitFor();
  await p.evaluate(() => MPS_TEST.scan('0780945171')); assert.equal(await f('zt.nr').inputValue(), '78094517'); assert.match(await p.locator('.waehle').innerText(), /kalt 80/);
  await tipp('.waehle'); await p.locator('[data-katsuche]').fill('110'); await foto('katalog'); await tipp('.kz');
  await p.locator('[data-foto-neu="zt.fotos"]').setInputFiles({ name: 'y.png', mimeType: 'image/png', buffer: readFileSync(D + 'icon-512.png') }); await p.locator('.foto >> nth=1').waitFor();
  assert.equal(await f('stand').inputValue(), '190.500'); await foto('geraet'); await breite(); await tipp('[data-t=geraetFertig]');
  await p.getByText('Neu: 78094517').waitFor();
  // Warmwasserzähler nicht möglich: verlangt Begründung
  await tipp('.ger >> nth=1'); await text('Kein Tausch, nicht möglich'); await tipp('[data-t=geraetFertig]'); assert.match(await p.locator('#pruef').innerText(), /Warum/); await f('code').selectOption('M003'); await tipp('[data-t=geraetFertig]'); await p.getByText('Nicht möglich').waitFor();
  // HKV erfassen mit Aufmaß
  await tipp('.ger >> nth=2'); await text('Kein Tausch, nicht notwendig (nur erfasst)'); await p.getByText('Heizkörper-Aufmaß').click(); await f('hk.grp').selectOption('1'); await f('hk.art').fill('PKKPK'); await f('hk.lang').fill('1200'); await foto('aufmass'); await breite(); await tipp('[data-t=geraetFertig]');
  await p.locator('header .marke.gut').waitFor(); await foto('ne-fertig'); await tipp('[data-t=neFertig]');
  // Nicht angetroffen
  await tipp('[data-ne="0002"]'); await tipp('[data-t=nichtDa]'); await tipp('[data-t=ja]'); await p.getByText('Nachtermin').waitFor();
  // Neu laden: alles noch da
  await p.waitForTimeout(400); await p.reload(); await tipp('.karte'); await p.getByText('Nachtermin').waitFor();
  await tipp('[data-t=abschluss]'); await foto('abschluss'); await breite(); await tipp('[data-t=senden]'); await p.getByText('Fertig, aber noch nicht gesendet.').waitFor(); await foto('gesendet');
  const z = await p.evaluate(() => { const l = MPS_TEST.zustand().auftraege; return { fertig: l.find(a => a.rueck).rueck, rest: l.find(a => !a.rueck).xml }; });
  assert.match(z.fertig.datei, /^ZTA-A-2026-9001_\d{4}(-\d\d){5}\.XML$/); assert.equal(z.fertig.fotos.length, 2);
  for (const r of [/<AUSBAU_STD>190\.500</, /<AA_ZT_METER ID="0001-400-078094517">/, /<RECIDZ>DEMO-KWZ-110</, /<MITA_CODE>M003</, /<HKM_ART>PKKPK</, /<TM1_CODE>N001</, /<MITA_STATUS>1</]) assert.match(z.fertig.xml, r);
  assert.doesNotMatch(z.fertig.xml, /AA_NE ID="0003"/); assert.match(z.rest, /AA_NE ID="0003"/); assert.doesNotMatch(z.rest, /AA_NE ID="000[12]"/);
  // Ohne Netz starten
  await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(300); await k.setOffline(true); await p.reload(); await p.locator('.karte').first().waitFor(); await k.setOffline(false);
  await tipp('[data-t=einst]'); await foto('einstellungen'); await breite();
  assert.deepEqual(fehler, []);
});
test('Anmelden, Auftrag laden, Funkloch, später automatisch senden', async t => {
  const { DEMO_AUFTRAG, DEMO_STAMM } = await import('../src/demo.js');
  const b = await chromium.launch(); t.after(() => b.close());
  const k = await b.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined, locale: 'de-DE' }), p = await k.newPage(); p.setDefaultTimeout(6000); let netz = true, abgabe = null, fotos = [], serverRest = false; const fehler = []; p.on('pageerror', e => fehler.push(e.message));
  await k.route('https://montage.test/**', r => { const f = new URL(r.request().url()).pathname.replace('/montage/', '') || 'index.html'; if (f === '/tp-config.json') return r.fulfill({ json: { url: 'https://db.montage.test', key: 'k' } }); if (!existsSync(D + f)) return r.fulfill({ status: 404 }); return r.fulfill({ body: readFileSync(D + f), contentType: TYP[f.split('.').pop()] }); });
  await k.route('https://db.montage.test/**', async r => {
    const q = r.request(), u = new URL(q.url()).pathname, cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, json = (j, s = 200) => r.fulfill({ status: s, headers: cors, json: j });
    if (!netz) return r.abort(); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const user = { id: '00000000-0000-0000-0000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'a@x', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
    if (u.endsWith('/token')) return q.postDataJSON().password === 'gut' ? json({ access_token: 'x.' + Buffer.from(JSON.stringify({ exp: 4e9, sub: user.id })).toString('base64url') + '.x', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: 4e9, user }) : json({ code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400);
    if (u.endsWith('/montage_ich')) return json({ name: 'M Eins', rolle: 'monteur', absys_nr: '7', monteure: [] }); if (u.endsWith('/montage_stammdaten')) return json({ ...DEMO_STAMM, beispiel: undefined });
    if (u.endsWith('/montage_auftraege')) return json(abgabe && !serverRest ? [] : [{ id: 5, datei: 'ZTA-A-2026-9001.XML', inhalt: DEMO_AUFTRAG, rest: false }]);
    if (u.endsWith('/montage_abgeben')) { abgabe = q.postDataJSON(); return json(1); } if (u.includes('/storage/v1/object/montage-fotos/')) { fotos.push(u.split('/montage-fotos/')[1]); return json({ Key: 'x', Id: 'y' }); }
    return json({}, 404);
  });
  const tipp = s => p.locator(s).first().click(), f = n => p.locator(`#app [data-f="${n}"]`);
  await p.goto('https://montage.test/montage/'); await p.getByText('Nicht angemeldet').waitFor(); await tipp('[data-t=einst]'); await f('email').fill('a@x'); await f('pass').fill('falsch'); await tipp('[data-t=anmelden]'); await p.getByText('E-Mail oder Passwort stimmt nicht.').waitFor();
  await f('pass').fill('gut'); await tipp('[data-t=anmelden]'); await p.getByText('(aus der Tourenplanung)').waitFor(); await tipp('[data-t=zurueck]'); await tipp('.karte'); await tipp('[data-ne="0003"]'); await tipp('.ger');
  await p.getByLabel('Ausgebaut, kein neues Gerät').check(); await f('stand').fill('12500'); await f('grund').selectOption('Zähler defekt'); await p.locator('[data-foto-neu="fotos"]').setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: readFileSync(D + 'icon-192.png') }); await p.locator('.foto img[src]').waitFor(); await tipp('[data-t=geraetFertig]'); await tipp('[data-t=neFertig]');
  netz = false; await tipp('[data-t=abschluss]'); await tipp('[data-t=senden]'); await p.getByText('Wird automatisch erneut versucht.').waitFor(); assert.equal(abgabe, null);
  // Reststand auf dem Gerät darf vom Server nicht überschrieben werden, solange der Teil-Rücklauf wartet
  netz = true; serverRest = true; await tipp('[data-t=zurueck]'); await p.reload(); await p.getByText('Gesendet', { exact: true }).waitFor();
  assert.equal(abgabe.p_auftrag_id, 5); assert.equal(abgabe.p_monteur, '7'); assert.equal(abgabe.p_teil, true); assert.match(abgabe.p_inhalt, /<AUSBAU_STD>12500\.000</); assert.match(abgabe.p_rest, /ID="0001"/); assert.equal(fotos.length, 1); assert.equal(fotos[0], abgabe.p_datei.replace('.XML', '/') + abgabe.p_fotos[0]);
  assert.deepEqual(fehler, []);
});
