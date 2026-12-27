// Bedient die gebaute App wie ein Monteur auf dem Handy. Vorher: npm run build
import test from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http'; import { readFileSync, existsSync } from 'node:fs'; import { createRequire } from 'node:module';
import { DEMO_AUFTRAG } from '../src/demo.js';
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
  const png = readFileSync(D + 'icon-512.png'), mach = async (ziel, n) => { const v = await p.locator('.foto img[src]').count(); await p.locator(`[data-foto-neu="${ziel}"]`).setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: png }); await p.locator(`.foto img[src] >> nth=${v}`).waitFor(); }, sagt = async re => { await tipp('[data-t=geraetFertig]'); assert.match(await p.locator('#pruef').innerText(), re); };
  await p.goto(url); await tipp('[data-t=demo]'); await foto('liste'); await breite();
  await tipp('.karte'); await foto('auftrag'); await breite();
  await tipp('[data-ne="0001"]'); await foto('ne'); await breite();
  // Ansehen ohne Eingabe hinterlässt nichts
  await tipp('.ger >> nth=0'); await tipp('[data-t=zurueck]'); await p.locator('.ger').first().waitFor().catch(async e => { console.log(fehler, (await p.locator('body').innerText()).slice(0, 300)); throw e; }); assert.equal(await p.getByText('Angefangen').count(), 0);
  // Kaltwasserzähler tauschen
  await tipp('.ger >> nth=0'); await text('Ausgebaut und neues Gerät eingebaut'); await tipp('[data-t=geraetFertig]'); assert.match(await p.locator('#pruef').innerText(), /Ausbaugrund fehlt/);
  await f('stand').fill('190,5'); await f('grund').selectOption('Eichtausch');
  await mach('fotos'); await p.evaluate(() => MPS_TEST.scan('0780945171')); assert.equal(await f('zt.nr').inputValue(), '78094517'); assert.match(await p.locator('.waehle').innerText(), /kalt 80/);
  await tipp('.waehle'); await p.locator('[data-katsuche]').fill('110'); await foto('katalog'); await tipp('.kz');
  await sagt(/neuen Gerät mit Nummer/); assert.match(await p.locator('#pruef').innerText(), /Anderes Gerät als geplant/); await f('zt.abwGrund').fill('Baulänge passt nicht'); await mach('zt.fotos');
  assert.equal(await f('stand').inputValue(), '190.500');
  // Getippte Nummer verlangt einen Grund, gescannte nicht
  await f('zt.nr').fill('78094518'); await sagt(/eingetippt/); await p.evaluate(() => MPS_TEST.scan('0780945171')); await tipp('.waehle'); await p.locator('[data-katsuche]').fill('110'); await tipp('.kz'); if (await f('zt.abwGrund').inputValue() === '') await f('zt.abwGrund').fill('Baulänge passt nicht');
  await foto('geraet'); await breite(); await tipp('[data-t=geraetFertig]'); await p.getByText('Neu: 78094517').waitFor();
  // Warmwasserzähler nicht möglich: verlangt Begründung und Foto
  await tipp('.ger >> nth=1'); await text('Kein Tausch, nicht möglich'); await sagt(/Warum/); await f('warum').selectOption('Tausch technisch nicht möglich'); await f('code').selectOption('M003'); await sagt(/Beleg/); await mach('fotos'); await tipp('[data-t=geraetFertig]'); await p.getByText('Nicht möglich').waitFor();
  // HKV: Altgerät nach Heizkörpertausch wieder montiert, Aufmaß Pflicht
  await tipp('.ger >> nth=2'); await text('Altgerät wieder montiert'); await f('stand').fill('655'); assert.equal(await f('zt.stand').inputValue(), '655.000'); await mach('fotos'); await mach('zt.fotos'); await sagt(/Stichtagswert fehlt/); await f('stichNein').check();
  await text('Neu oder geändert, Aufmaß erfassen'); await f('hk.grp').selectOption('5'); await p.locator('span:text-is("Anzahl Glieder")').waitFor(); await f('hk.art').fill('rr'); await f('hk.lang').fill('1200'); await f('hk.hoch').fill('600'); await f('hk.tief').fill('110'); await f('hk.g').fill('50'); await sagt(/Glieder eintragen/); await f('hk.lang').fill('20'); await sagt(/Foto vom Heizkörper/); await mach('hk.fotos'); await foto('aufmass'); await breite(); await tipp('[data-t=geraetFertig]');
  await p.locator('.best').waitFor();
  // Unterschrift freiwillig
  await tipp('[data-t=sigNeu]'); const c = await p.locator('#sig').boundingBox(); await p.mouse.move(c.x + 30, c.y + 60); await p.mouse.down(); for (let i = 1; i < 8; i++) await p.mouse.move(c.x + 30 + i * 25, c.y + 60 + (i % 2) * 30); await p.mouse.up(); await foto('unterschrift'); await tipp('[data-t=sigOk]'); await p.locator('.foto.breit img[src]').waitFor();
  await p.locator('header .marke.gut').waitFor(); await foto('ne-fertig'); await tipp('[data-t=neFertig]');
  // Nicht angetroffen
  await tipp('[data-ne="0002"]'); await tipp('[data-t=nichtDa]'); await tipp('[data-t=ja]'); await p.getByText('Nachtermin').waitFor();
  // Neu laden: alles noch da
  await p.waitForTimeout(400); await p.reload(); await tipp('.karte'); await p.getByText('Nachtermin').waitFor();
  await tipp('[data-t=abschluss]'); await p.getByText('Geht zuerst zur Freigabe ins Büro').waitFor(); await foto('abschluss'); await breite(); await tipp('[data-t=senden]'); await p.getByText('Fertig, aber noch nicht gesendet.').waitFor(); await foto('gesendet');
  const z = await p.evaluate(() => { const l = MPS_TEST.zustand().auftraege; return { fertig: l.find(a => a.rueck).rueck, rest: l.find(a => !a.rueck).xml }; });
  assert.match(z.fertig.datei, /^ZTA-A-2026-9001_\d{4}(-\d\d){5}\.XML$/); assert.equal(z.fertig.fotos.length, 6); assert.equal(z.fertig.unterschriften.length, 1);
  assert.deepEqual([...new Set(z.fertig.pruefung.map(x => x.art))].sort(), ['geplant', 'wieder']); assert.doesNotMatch(z.fertig.xml, /-SIG-/);
  for (const r of [/<AUSBAU_STD>190\.500</, /<AA_ZT_METER ID="0001-400-078094517">/, /<RECIDZ>DEMO-KWZ-110</, /<MITA_CODE>M003</, /<HKM_ART>RR</, /<HKM_LANG>20</, /<AA_ZT_METER ID="0001-100-000008801">/, /<TM1_CODE>N001</, /<MITA_STATUS>1</]) assert.match(z.fertig.xml, r);
  assert.doesNotMatch(z.fertig.xml, /AA_NE ID="0003"/); assert.match(z.rest, /AA_NE ID="0003"/); assert.doesNotMatch(z.rest, /AA_NE ID="000[12]"/);
  const [zipDatei] = await Promise.all([p.waitForEvent('download'), p.evaluate(() => { Object.defineProperty(navigator, 'canShare', { value: () => false }); document.querySelector('[data-t=zipTeilen]').click(); })]); assert.match(readFileSync(await zipDatei.path()).toString('latin1'), /\.XML\.gesperrt/);
  // Ohne Netz starten
  await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(300); await k.setOffline(true); await p.reload(); await p.locator('.karte').first().waitFor(); await k.setOffline(false);
  await tipp('[data-t=einst]'); await foto('einstellungen'); await breite();
  assert.deepEqual(fehler, []);
});
test('Anmelden, Auftrag laden, Funkloch, später automatisch senden', async t => {
  const { DEMO_AUFTRAG, DEMO_STAMM } = await import('../src/demo.js');
  const b = await chromium.launch(); t.after(() => b.close());
  const k = await b.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined, locale: 'de-DE' }), p = await k.newPage(); p.setDefaultTimeout(6000); let netz = true, abgabe = null, fotos = [], serverRest = false, stand = []; const fehler = []; p.on('pageerror', e => fehler.push(e.message));
  await k.route('https://montage.test/**', r => { const f = new URL(r.request().url()).pathname.replace('/montage/', '') || 'index.html'; if (f === '/tp-config.json') return r.fulfill({ json: { url: 'https://db.montage.test', key: 'k' } }); if (!existsSync(D + f)) return r.fulfill({ status: 404 }); return r.fulfill({ body: readFileSync(D + f), contentType: TYP[f.split('.').pop()] }); });
  await k.route('https://db.montage.test/**', async r => {
    const q = r.request(), u = new URL(q.url()).pathname, cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, json = (j, s = 200) => r.fulfill({ status: s, headers: cors, json: j });
    if (!netz) return r.abort(); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const user = { id: '00000000-0000-0000-0000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'a@x', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
    if (u.endsWith('/token')) return q.postDataJSON().password === 'gut' ? json({ access_token: 'x.' + Buffer.from(JSON.stringify({ exp: 4e9, sub: user.id })).toString('base64url') + '.x', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: 4e9, user }) : json({ code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400);
    if (u.endsWith('/montage_ich')) return json({ name: 'M Eins', rolle: 'monteur', absys_nr: '7', monteure: [] }); if (u.endsWith('/montage_stammdaten')) return json({ ...DEMO_STAMM, beispiel: undefined });
    if (u.endsWith('/montage_auftraege')) return json(abgabe && !serverRest ? [] : [{ id: 5, datei: 'ZTA-A-2026-9001.XML', inhalt: DEMO_AUFTRAG, rest: false }]);
    if (u.endsWith('/montage_abgeben')) { abgabe = q.postDataJSON(); return json({ id: 1, status: 'pruefung' }); } if (u.endsWith('/montage_rueckstand')) return json(stand); if (u.includes('/storage/v1/object/montage-fotos/')) { fotos.push(u.split('/montage-fotos/')[1]); return json({ Key: 'x', Id: 'y' }); }
    return json({}, 404);
  });
  const tipp = s => p.locator(s).first().click(), f = n => p.locator(`#app [data-f="${n}"]`);
  await p.goto('https://montage.test/montage/'); await p.getByText('Nicht angemeldet').waitFor(); await tipp('[data-t=einst]'); await f('email').fill('a@x'); await f('pass').fill('falsch'); await tipp('[data-t=anmelden]'); await p.getByText('E-Mail oder Passwort stimmt nicht.').waitFor();
  await f('pass').fill('gut'); await tipp('[data-t=anmelden]'); await p.getByText('(aus der Tourenplanung)').waitFor(); await tipp('[data-t=zurueck]'); await tipp('.karte'); await tipp('[data-ne="0003"]'); await tipp('.ger');
  await p.getByLabel('Ausgebaut, kein neues Gerät').check(); await f('stand').fill('12500'); await f('grund').selectOption('Zähler defekt'); await f('stichNein').check(); await p.locator('[data-foto-neu="fotos"]').setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: readFileSync(D + 'icon-192.png') }); await p.locator('.foto img[src]').waitFor(); await tipp('[data-t=geraetFertig]'); await tipp('[data-t=neFertig]');
  netz = false; await tipp('[data-t=abschluss]'); await tipp('[data-t=senden]'); await p.getByText('Wird automatisch erneut versucht.').waitFor(); assert.equal(abgabe, null);
  // Reststand auf dem Gerät darf vom Server nicht überschrieben werden, solange der Teil-Rücklauf wartet
  netz = true; serverRest = true; await tipp('[data-t=zurueck]'); await p.reload(); await p.getByText('Im Büro', { exact: true }).waitFor();
  assert.deepEqual(abgabe.p_pruefung.map(x => x.art), ['bestand']); assert.ok(abgabe.p_erf.ne['0003']);
  assert.equal(abgabe.p_auftrag_id, 5); assert.equal(abgabe.p_monteur, '7'); assert.equal(abgabe.p_teil, true); assert.match(abgabe.p_inhalt, /<AUSBAU_STD>12500\.000</); assert.match(abgabe.p_rest, /ID="0001"/); assert.equal(fotos.length, 1); assert.equal(fotos[0], abgabe.p_datei.replace('.XML', '/') + abgabe.p_fotos[0]);
  // Büro gibt zurück: mit allen Eingaben wieder offen, nur diese Einheit, erneut abgeben
  await p.waitForTimeout(1100); const erste = abgabe.p_datei; stand = [{ datei: erste, status: 'zurueck', notiz: 'Stand bitte prüfen' }]; await p.reload(); await p.getByText('Vom Büro zurück', { exact: true }).click(); await p.getByText('Stand bitte prüfen').waitFor(); assert.equal(await p.locator('[data-ne]').count(), 1);
  await tipp('[data-ne="0003"]'); await tipp('.ger'); assert.match(await f('stand').inputValue(), /^12500/); await f('stand').fill('12600'); await tipp('[data-t=geraetFertig]'); await p.locator('#blatt').getByText('auffällig hoch').waitFor(); await tipp('[data-t=ja]'); await tipp('[data-t=neFertig]'); await tipp('[data-t=abschluss]'); 
  // Anmeldung ging unterwegs verloren: klare Meldung statt Serverfehler, nichts wird übertragen, nach dem Anmelden geht alles hinaus
  await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (/auth-token/.test(k)) localStorage.removeItem(k); }); const vorher = fotos.length;
  await tipp('[data-t=senden]'); await p.getByText('Du bist nicht mehr angemeldet.').waitFor(); assert.equal(abgabe.p_datei, erste); assert.equal(fotos.length, vorher); stand = [];
  await tipp('.tipp [data-t=einst]'); await f('email').fill('a@x'); await f('pass').fill('gut'); await tipp('[data-t=anmelden]'); await p.getByText('(aus der Tourenplanung)').waitFor(); await tipp('[data-t=zurueck]'); await p.getByText('wartet auf Freigabe im Büro').waitFor();
  assert.notEqual(abgabe.p_datei, erste); assert.equal(abgabe.p_teil, true); assert.match(abgabe.p_inhalt, /<AUSBAU_STD>12600\.000</); assert.doesNotMatch(abgabe.p_inhalt, /ID="000[12]"/);
  assert.deepEqual(fehler, []);
});
test('Neuaufnahme: leere Wohnung, nur neue Geräte', async t => {
  const srv = http.createServer((q, a) => { const f = D + (q.url.split('?')[0].slice(1) || 'index.html'); if (!existsSync(f)) { a.writeHead(404); return a.end(); } a.writeHead(200, { 'content-type': TYP[f.split('.').pop()] }); a.end(readFileSync(f)); }).listen(0);
  const b = await chromium.launch(); t.after(async () => { await b.close(); srv.closeAllConnections(); srv.close(); });
  const p = await (await b.newContext({ ...devices['Pixel 7'], locale: 'de-DE' })).newPage(), fehler = []; p.setDefaultTimeout(6000); p.on('pageerror', e => fehler.push(e.message));
  const tipp = s => p.locator(s).first().click(), f = n => p.locator(`#app [data-f="${n}"]`), png = readFileSync(D + 'icon-512.png');
  const mach = async ziel => { const v = await p.locator('.foto img[src]').count(); await p.locator(`[data-foto-neu="${ziel}"]`).setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: png }); await p.locator(`.foto img[src] >> nth=${v}`).waitFor(); };
  const raum = async (pfad, q, c) => { await p.locator(`[data-raum="${pfad}"]`).fill(q); await p.locator(`.vor:visible [data-c="${c}"]`).click(); };
  await p.goto(`http://127.0.0.1:${srv.address().port}/`); await tipp('[data-t=demo]'); await tipp('[data-t=einst]'); await f('monteurNr').fill('99'); await tipp('[data-t=zurueck]');
  // Beispielauftrag ohne Geräte als Neuaufnahme
  const xml = DEMO_AUFTRAG.replace(/<AA_METER ID[\s\S]*?<\/AA_METER>\n?/g, '').replace('<TYP>2<', '<TYP>9<').replaceAll('A-2026-9001', 'A-2026-9002').replace(/(<NU_NAME>)[^<]*/, '$1').replace(/(<LAGE>)[^<]*/, '$1');
  await p.locator('input[type=file][accept*=xml]').first().setInputFiles({ name: 'ZTN-A-2026-9002.XML', mimeType: 'text/xml', buffer: Buffer.from(xml) });
  await p.locator('.karte', { hasText: 'A-2026-9002' }).click(); await tipp('[data-ne="0001"]');
  // Zuerst Nutzer und Lage: ohne beides geht es nicht zu den Geräten
  await f('name').waitFor(); assert.equal(await p.locator('[data-t=dazu]').count(), 0); assert.equal(await p.locator('[data-t=neFertig]').count(), 0);
  if (process.env.BILDER) await p.screenshot({ path: process.env.BILDER + '/neu-1.png' });
  await tipp('[data-t=nutzerFertig]'); await p.getByText('Bitte noch ausfüllen: Name und Lage.').waitFor(); await tipp('[data-t=nutzerName][data-n=Leerstand]'); assert.equal(await f('name').inputValue(), 'Leerstand');
  await tipp('[data-t=nutzerFertig]'); await p.getByText('Bitte noch ausfüllen: Lage.').waitFor(); await f('name').fill('Frau Neu'); await f('lage').fill('EG LI'); await tipp('[data-t=nutzerFertig]'); await p.getByText('Frau Neu').first().waitFor(); assert.equal(await f('name').count(), 0);
  if (process.env.BILDER) await p.screenshot({ path: process.env.BILDER + '/neu-2.png' });
  // Ohne Geräte wird nachgefragt
  await tipp('[data-t=neFertig]'); await p.getByText('Keine Geräte erfasst', { exact: true }).waitFor(); await tipp('#blatt [data-t=blattZu]');
  // Vorhandener Wärmezähler bleibt: Heizung/Warmwasser und Bauart sind Pflicht
  await tipp('[data-t=dazu][data-art=alt]'); await f('typ').selectOption('200'); await p.locator('[data-f=status][value="4"]').check(); await tipp('[data-t=geraetFertig]'); assert.match(await p.locator('#pruef').innerText(), /Heizung oder Warmwasser/); await p.locator('[data-f=hzww][value="1"]').check(); await p.locator('[data-f=bauart][value="1"]').check(); assert.doesNotMatch(await p.locator('#pruef').innerText(), /Heizung oder Warmwasser|Kompakt/); await tipp('[data-t=verwerfen]'); await tipp('[data-t=ja]');
  // Kaltwasserzähler: nur Einbau, kein Ausbau
  await tipp('[data-t=dazu][data-art=neu]'); await f('typ').selectOption('400'); assert.equal(await f('ausbau').count(), 0); assert.equal(await f('stand').count(), 1); assert.equal(await p.getByText('Ausbau', { exact: true }).count(), 0);
  await p.evaluate(() => MPS_TEST.scan('0780945171')); await tipp('.waehle'); await p.locator('.kz').first().click(); await f('stand').fill('0,125'); await raum('raum', 'bad', 'BA'); if (await f('abwGrund').count()) await f('abwGrund').fill('Neubau'); await mach('fotos'); await tipp('[data-t=geraetFertig]'); await p.getByText('78094517').first().waitFor();
  // Heizkostenverteiler: Aufmaß Pflicht, kein Stichtagswert
  await tipp('[data-t=dazu][data-art=neu]'); await f('typ').selectOption('100'); assert.equal(await f('stichWert').count(), 0); await raum('raum', 'wo', 'WO'); await f('nr').fill('8802'); await f('tippGrund').selectOption({ index: 1 }); await tipp('.waehle'); await p.locator('.kz').first().click(); if (await f('abwGrund').count()) await f('abwGrund').fill('Neubau'); await mach('fotos');
  await tipp('[data-t=geraetFertig]'); assert.match(await p.locator('#pruef').innerText(), /Aufmaß fehlt/);
  await f('hk.grp').selectOption('5'); await p.locator('span:text-is("Anzahl Glieder")').waitFor(); await f('hk.art').fill('rr'); await f('hk.lang').fill('10'); await f('hk.hoch').fill('600'); await f('hk.tief').fill('110'); await f('hk.g').fill('50'); await f('hk.h').fill('500').catch(() => {}); await mach('hk.fotos');
  await tipp('[data-t=geraetFertig]'); await p.getByText('8802').first().waitFor({ timeout: 3000 }); assert.equal(await p.locator('#pruef').count(), 0, await p.locator('#pruef').innerText().catch(() => ''));
  // Heizraum ist bei der Neuaufnahme Pflicht: ohne ihn bleibt der ganze Auftrag offen
  await tipp('[data-t=neFertig]'); await p.locator('.ampel.rot [class*=schlecht]').first().waitFor(); await tipp('[data-t=abschluss]'); await p.locator('[data-f=teil][value="0"]').check(); await p.getByText('Heizraum: Energieträger fehlt.').waitFor(); assert.ok(await p.locator('[data-t=senden]').isDisabled()); await tipp('[data-t=zurueck]');
  await tipp('.ampel[data-t=hzr]'); await tipp('[data-t=hzrKein]'); await p.getByText('Foto der verschlossenen Tür fehlt').waitFor(); await mach('tuer'); await p.locator('header .marke.warn').waitFor(); if (process.env.BILDER) await p.screenshot({ path: process.env.BILDER + '/hzr-kein.png' }); await tipp('footer [data-t=zurueck]'); await p.locator('.ampel.gelb').first().waitFor();
  await tipp('[data-t=abschluss]'); await p.locator('[data-f=teil][value="0"]').check(); await p.getByText('Kein Zugang zum Heizraum').waitFor(); await tipp('[data-t=senden]'); await tipp('[data-t=ja]'); await p.getByText('Fertig, aber noch nicht gesendet.').waitFor();
  const r = await p.evaluate(() => MPS_TEST.zustand().auftraege.find(a => a.rueck).rueck);
  assert.deepEqual(r.pruefung.filter(x => x.art === 'heizraum').map(x => x.text), ['Kein Zugang zum Heizraum']); assert.equal(r.unterschriften.filter(x => /-HT-/.test(x.f)).length, 1); assert.doesNotMatch(r.xml, /HZT_MEMO>K|-HT-/);
  assert.match(r.datei, /^ZTN-A-2026-9002_/); assert.match(r.xml, /<NU_NAME>Frau Neu</); assert.match(r.xml, /<LAGE>EG LI</); assert.equal(r.xml.match(/<AA_NEW_METER ID=/g).length, 2); assert.doesNotMatch(r.xml, /<AA_METER ID=|AUSBAU>\d|AA_ZT_METER ID=/); assert.match(r.xml, /<EINBAU_STD>0\.125</); assert.match(r.xml, /<HKM_ART>RR</); assert.ok(!r.pruefung.some(x => x.art === 'bestand'), JSON.stringify(r.pruefung));
  assert.deepEqual(fehler, []);
});

test('Raumsuche, Rauchmelder aufnehmen, Gerätesuche über alle Arten, Gateway', async t => {
  const srv = http.createServer((q, a) => { const f = D + (q.url.split('?')[0].slice(1) || 'index.html'); if (!existsSync(f)) { a.writeHead(404); return a.end(); } a.writeHead(200, { 'content-type': TYP[f.split('.').pop()] }); a.end(readFileSync(f)); }).listen(0);
  const b = await chromium.launch(); t.after(async () => { await b.close(); srv.closeAllConnections(); srv.close(); });
  const p = await (await b.newContext({ ...devices['Pixel 7'], locale: 'de-DE' })).newPage(), fehler = []; p.setDefaultTimeout(6000); p.on('pageerror', e => fehler.push(e.message));
  const tipp = s => p.locator(s).first().click(), f = n => p.locator(`#app [data-f="${n}"]`), png = readFileSync(D + 'icon-512.png'), R = p.locator('[data-raum="raum"]'), sagt = async re => assert.match(await p.locator('#pruef').innerText(), re), foto = async n => { if (bild) await p.screenshot({ path: `${bild}/p1-${n}.png` }); };
  const mach = async ziel => { const v = await p.locator('.foto img[src]').count(); await p.locator(`[data-foto-neu="${ziel}"]`).setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: png }); await p.locator(`.foto img[src] >> nth=${v}`).waitFor(); };
  await p.goto(`http://127.0.0.1:${srv.address().port}/`); await tipp('[data-t=demo]'); await tipp('[data-t=einst]'); await f('monteurNr').fill('99'); await tipp('[data-t=zurueck]');
  const xml = DEMO_AUFTRAG.replace(/<AA_METER ID[\s\S]*?<\/AA_METER>\n?/g, '').replace(/<AA_NE ID="000[23]"[\s\S]*?<\/AA_NE>\n?/g, '').replace('<TYP>2<', '<TYP>9<').replaceAll('A-2026-9001', 'A-2026-9003').replace(/<ZA_DESC>Wohnungszähler kalt[^<]*/, '<ZA_DESC>Q Gateway');
  await p.locator('input[type=file][accept*=xml]').first().setInputFiles({ name: 'ZTN-A-2026-9003.XML', mimeType: 'text/xml', buffer: Buffer.from(xml) });
  await p.locator('.karte', { hasText: 'A-2026-9003' }).click(); await tipp('[data-ne="0001"]');
  // Neues Gerät: Vorauswahl Heizkostenverteiler, Suche findet Art und Typ zusammen
  await tipp('[data-t=dazu][data-art=neu]'); assert.equal(await f('typ').inputValue(), '100'); await tipp('.waehle'); assert.deepEqual(await p.locator('.kz b').allInnerTexts(), ['Heizkostenverteiler Funk']); await p.locator('[data-katsuche]').fill('warm 80'); assert.equal(await p.locator('.kz').count(), 0); await tipp('[data-t=katAlle]'); assert.equal(await p.locator('.kz').count(), 1); await foto('suche'); await tipp('.kz'); assert.equal(await f('typ').inputValue(), '300'); assert.match(await p.locator('.waehle').innerText(), /warm 80/);
  // Raum: Kürzel, Teilwort, Unsinn, Unbekannt
  await R.fill('ba'); await foto('raum'); await tipp('.vor:visible [data-c="BA"]'); assert.equal(await R.inputValue(), 'Bad (BA)'); await R.fill('ku'); await R.press('Enter'); assert.equal(await R.inputValue(), 'Küche (KU)');
  await R.fill('wohn'); await f('stand').focus(); assert.equal(await R.inputValue(), 'Wohnzimmer (WO)'); await R.fill('xyz'); await f('stand').focus(); assert.equal(await R.inputValue(), 'Wohnzimmer (WO)');
  await R.fill('unb'); await tipp('.vor:visible [data-c="?"]'); await tipp('[data-t=geraetFertig]'); await sagt(/begründen/); await f('raumGrund').fill('Schacht ohne Bezeichnung'); await f('raumGrund').blur(); await sagt(/Raum unbekannt: Schacht/); await R.fill('BA'); await R.press('Enter'); assert.equal(await f('raumGrund').count(), 0); await tipp('[data-t=verwerfen]'); await tipp('[data-t=ja]');
  // Vorhandener Rauchmelder, fremd, Einbaudatum unbekannt
  await tipp('[data-t=dazu][data-da]'); await f('nr').fill('7700001'); await f('tippGrund').selectOption({ index: 1 }); await tipp('.waehle'); await p.locator('[data-katsuche]').fill('fremd'); await tipp('.kz'); assert.ok(await p.locator('[data-f=eigen][value="0"]').isChecked());
  await R.fill('flur'); await R.press('Enter'); await tipp('[data-t=geraetFertig]'); await sagt(/Austauschjahr fehlt/); await sagt(/Einbaudatum fehlt/); await f('ohneDatum').check(); await f('bis').fill('2031'); await mach('fotos'); await foto('rwm'); await tipp('[data-t=geraetFertig]'); await p.getByText('Vor Ort aufgenommen').waitFor();
  // Der schon benutzte Raum steht beim nächsten Gerät oben
  await tipp('[data-t=dazu][data-da]'); await R.click(); assert.equal(await p.locator('.vor:visible button').first().getAttribute('data-c'), 'FL'); await tipp('.vor:visible button'); await tipp('[data-t=zurueck]'); await tipp('[data-t=neFertig]');
  // Gateway fehlt laut Materialliste: Erinnerung beim Abschluss
  await tipp('[data-t=abschluss]'); await p.getByText('Gateway noch nicht erfasst.').waitFor(); await tipp('[data-t=zurueck]');
  await tipp('[data-t=gtwNeu]'); await p.evaluate(() => MPS_TEST.scan('70B3D50000A1B2C3')); assert.equal(await f('nr').inputValue(), '70B3D50000A1B2C3'); await tipp('.waehle'); await tipp('.kz'); assert.equal(await f('portal').inputValue(), '10'); await R.fill('ar'); await R.press('Enter'); await tipp('[data-t=gtwFertig]'); await sagt(/Lage fehlt/); await f('lage').fill('EG'); await mach('fotos'); await foto('gateway'); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await tipp('[data-t=gtwFertig]'); await p.locator('.ger', { hasText: '70B3D50000A1B2C3' }).waitFor(); await foto('auftrag');
  await tipp('[data-t=hzr]'); await tipp('[data-t=hzrOhne]'); await tipp('footer [data-t=zurueck]'); await tipp('[data-t=abschluss]'); assert.equal(await p.getByText('Gateway noch nicht erfasst.').count(), 0); await tipp('[data-t=senden]'); await p.getByText('Fertig, aber noch nicht gesendet.').waitFor();
  const r = await p.evaluate(() => MPS_TEST.zustand().auftraege.find(a => a.rueck).rueck);
  assert.match(r.xml, /<AA_RWM_NEW ID="0001-1500-000007700001">[\s\S]*<EINBAU\/>[\s\S]*<ATYEAR>2031</); assert.match(r.xml, /Vorhanden, nur aufgenommen \(Fremdgerät\), Einbaudatum unbekannt/);
  assert.match(r.xml, /<AA_GTW_LIST><AA_GTW_NEW ID="3000-00A1B2C3"><GTW_NR>00A1B2C3<\/GTW_NR><GTW_NR_LONG>70B3D50000A1B2C3</); assert.equal(r.fotos.length, 2); assert.equal(r.fotos.filter(x => /-GTW-/.test(x)).length, 1); assert.equal(r.erf.gtw.length, 1);
  assert.deepEqual(r.pruefung.map(x => x.art).sort(), ['gateway', 'heizraum', 'ohneDatum']); assert.deepEqual(fehler, []);
});

test('Heizkörper: Bibliothek, Formmerkmale als Bilder, Übernahme, Maßprüfung', async t => {
  const srv = http.createServer((q, a) => { const f = D + (q.url.split('?')[0].slice(1) || 'index.html'); if (!existsSync(f)) { a.writeHead(404); return a.end(); } a.writeHead(200, { 'content-type': TYP[f.split('.').pop()] }); a.end(readFileSync(f)); }).listen(0);
  const b = await chromium.launch(); t.after(async () => { await b.close(); srv.closeAllConnections(); srv.close(); });
  const p = await (await b.newContext({ ...devices['Pixel 7'], locale: 'de-DE' })).newPage(), fehler = []; p.setDefaultTimeout(6000); p.on('pageerror', e => fehler.push(e.message));
  const tipp = s => p.locator(s).first().click(), f = n => p.locator(`#app [data-f="${n}"]`), png = readFileSync(D + 'icon-512.png'), foto = async (n, s) => { if (bild) { if (s) await p.locator(s).first().evaluate(e => e.scrollIntoView({ block: 'start' })); await p.evaluate(() => scrollBy(0, -90)); await p.screenshot({ path: `${bild}/p2-${n}.png` }); } };
  const mach = async ziel => { const v = await p.locator('.foto img[src]').count(); await p.locator(`[data-foto-neu="${ziel}"]`).setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: png }); await p.locator(`.foto img[src] >> nth=${v}`).waitFor(); }, hk = () => p.evaluate(() => { const a = MPS_TEST.zustand().auftraege[0]; return a.erf.ne['0001'].geraete.at(-1).hk; });
  await p.goto(`http://127.0.0.1:${srv.address().port}/`); await tipp('[data-t=demo]'); await tipp('.karte'); await tipp('[data-ne="0001"]');
  const neu = async (nr, raum) => { await tipp('[data-t=dazu][data-art=neu]'); await f('nr').fill(nr); await f('tippGrund').selectOption({ index: 1 }); await tipp('.waehle'); await tipp('.kz'); await p.locator('[data-raum=raum]').fill(raum); await p.locator('[data-raum=raum]').press('Enter'); await mach('fotos'); };
  await neu('5001', 'WO'); await f('hk.grp').selectOption('1'); await f('hk.art').fill('pkkpc'); await f('hk.art').blur(); assert.equal(await f('hk.art').inputValue(), 'PKKPC'); assert.match(await p.locator('#arttext').innerText(), /2 Platten, 2 Konvektionsbleche, mit Verkleidung/);
  await f('hk.hoch').fill('602'); await f('hk.hoch').blur(); assert.equal(await p.locator('[data-t=bauart]').count(), 1); assert.match(await p.locator('[data-t=bauart]').innerText(), /Flach 2000/); await foto('bibliothek', '.block:has([data-t=bauart])');
  await tipp('[data-t=bauart]'); assert.deepEqual((({ hoch, tief, g, fm }) => ({ hoch, tief, g, fm }))(await hk()), { hoch: '600', tief: '100', g: '33.3', fm: 'F1=1;F3=1;F4=3;F7=1;F8=1;F9=1;F10=1;' }); await foto('merkmale', '.fmb');
  // Einzelnes Merkmal ändern, dann alle der Reihe nach
  await tipp('[data-t=fmEins][data-nr="4"]'); await tipp('[data-t=fmWert][data-v="2"]'); assert.match((await hk()).fm, /F4=2;/); assert.equal(await p.locator('[data-t=fmEins][data-nr="2"]').count(), 1);
  await tipp('[data-t=fmLeer]'); assert.equal(await p.locator('[data-t=fmKombi]').count(), 1); await foto('kombi', '.fmb'); await tipp('[data-t=fmStart]'); await p.waitForTimeout(100); await foto('bilder'); await tipp('[data-t=fmWert][data-v="1"]'); await tipp('[data-t=fmWert][data-v="1"]'); assert.match(await p.locator('#blatt').innerText(), /Wasserkanal/); await tipp('[data-t=fmFertig]'); assert.equal((await hk()).fm, 'F1=1;F3=1;'); await tipp('[data-t=fmLeer]'); await tipp('[data-t=fmKombi]');
  // Maßprüfung: Zentimeter fallen auf
  await f('hk.lang').fill('120'); await tipp('[data-t=geraetFertig]'); await mach('hk.fotos'); await tipp('[data-t=geraetFertig]'); await p.locator('#blatt', { hasText: 'In Zentimetern' }).waitFor(); await tipp('#blatt [data-t=blattZu]'); await f('hk.lang').fill('1200'); await tipp('[data-t=geraetFertig]'); await p.getByText('5001').first().waitFor();
  // Gleiche Bauart, andere Länge: alles außer Länge und Foto
  await neu('5002', 'KU'); await tipp('[data-t=hkWahl]'); await p.locator('#blatt img[src]').waitFor(); await foto('uebernehmen'); await tipp('[data-t=hkNimm][data-laenge]'); let h = await hk(); assert.equal(h.lang, ''); assert.equal(h.art, 'PKKPC'); assert.equal(h.fotos.length, 0); assert.match(h.fm, /F4=3/); await f('hk.lang').fill('800'); await mach('hk.fotos'); await tipp('[data-t=geraetFertig]'); await p.getByText('5002').first().waitFor();
  // Badheizkörper: eigene Feldnamen, zusammengesetzte Maße
  await neu('5003', 'BA'); await f('hk.grp').selectOption('2'); await p.getByText('Anzahl Querstege').waitFor(); await f('hk.art').fill('hwt'); await f('hk.lang').fill('600'); await f('hk.hoch').fill('1500'); await f('hk.tief').fill('30*40'); await f('hk.g').fill('ø25'); await f('hk.h').fill('24'); await f('hk.i').fill('7+7+10'); await f('hk.i').blur(); await foto('bad', '.block:has([data-f="hk.grp"])'); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  h = await hk(); assert.deepEqual([h.art, h.tief, h.g, h.i], ['Bad', '30 x 40', 'Ø 25', '7/7/10']); await mach('hk.fotos'); await tipp('[data-t=geraetFertig]'); await p.getByText('5003').first().waitFor(); assert.deepEqual(fehler, []);
});

test('Artikel der Liegenschaft: Vorauswahl, Schnellerfassung, nur die gewählte Geräteart', async t => {
  const srv = http.createServer((q, a) => { const f = D + (q.url.split('?')[0].slice(1) || 'index.html'); if (!existsSync(f)) { a.writeHead(404); return a.end(); } a.writeHead(200, { 'content-type': TYP[f.split('.').pop()] }); a.end(readFileSync(f)); }).listen(0);
  const b = await chromium.launch(); t.after(async () => { await b.close(); srv.closeAllConnections(); srv.close(); });
  const p = await (await b.newContext({ ...devices['Pixel 7'], locale: 'de-DE' })).newPage(), fehler = []; p.setDefaultTimeout(6000); p.on('pageerror', e => fehler.push(e.message));
  const tipp = s => p.locator(s).first().click(), f = n => p.locator(`#app [data-f="${n}"]`), png = readFileSync(D + 'icon-512.png'), foto = async n => { if (bild) await p.screenshot({ path: `${bild}/art-${n}.png` }); }, zurueck = () => tipp('[data-t=zurueck]');
  const mach = async ziel => { const v = await p.locator('.foto img[src]').count(); await p.locator(`[data-foto-neu="${ziel}"]`).setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: png }); await p.locator(`.foto img[src] >> nth=${v}`).waitFor(); }, raum = async (n, r) => { await p.locator(`[data-raum="${n}"]`).fill(r); await p.locator(`[data-raum="${n}"]`).press('Enter'); };
  const typ = i => p.locator('.waehle').nth(i || 0).innerText();
  await p.goto(`http://127.0.0.1:${srv.address().port}/`); await tipp('[data-t=demo]'); await tipp('.karte'); assert.match(await p.locator('[data-t=artikel]').innerText(), /KWZ: Wohnungszähler kalt 80/);
  // Heizkostenverteiler einmal festlegen, danach überall eingetragen
  await tipp('[data-t=artikel]'); await tipp('[data-t=artNeu][data-typ="100"][data-w=ein]'); assert.deepEqual(await p.locator('.kz b').allInnerTexts(), ['Heizkostenverteiler Funk']); await tipp('.kz'); await tipp('[data-t=artNeu][data-typ="400"][data-w=ein]'); await p.locator('.kz', { hasText: '110' }).click(); await foto('liste'); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal(await p.locator('[data-t=artStd][data-typ="400"][data-w=ein]').count(), 2); assert.match(await p.locator('[data-t=artStd][data-typ="400"].an').innerText(), /kalt 80[\s\S]*aus dem Auftrag/); await zurueck();
  await tipp('[data-ne="0001"]'); await tipp('[data-t=dazu][data-art=neu]'); assert.match(await typ(), /Heizkostenverteiler Funk/);
  // Umstellen auf Kaltwasserzähler: geplanter Artikel steht drin, der andere ist einen Tipp entfernt und merkt sich den Grund
  await f('typ').selectOption('400'); assert.match(await typ(), /kalt 80/); await tipp('.waehle'); assert.ok((await p.locator('.kz b').allInnerTexts()).every(x => /kalt/.test(x))); await tipp('#blatt [data-t=blattZu]'); await foto('schnell'); await tipp('[data-t=artWahl]'); assert.match(await typ(), /kalt 110/);
  await f('abwGrund').fill('Baulänge'); await f('nr').fill('6001'); await f('tippGrund').selectOption({ index: 1 }); await raum('raum', 'BA'); await mach('fotos'); await tipp('[data-t=geraetFertig]'); await p.getByText('6001').first().waitFor();
  await tipp('[data-t=dazu][data-art=neu]'); await f('typ').selectOption('400'); assert.match(await typ(), /kalt 80/); await tipp('[data-t=artWahl]'); assert.equal(await f('abwGrund').inputValue(), 'Baulänge'); await tipp('[data-t=verwerfen]'); await tipp('[data-t=ja]');
  // Fremder Heizkostenverteiler: Altartikel einmal wählen, beim nächsten ist er eingetragen, auch in einer anderen Nutzeinheit
  await tipp('[data-t=dazu][data-art=alt]'); assert.match(await typ(0), /Gerätetyp wählen/); assert.match(await typ(1), /Heizkostenverteiler Funk/); await tipp('.waehle'); await tipp('.kz');
  await f('nr').fill('7001'); await raum('raum', 'WO'); await f('stand').fill('10'); await f('grund').selectOption({ index: 1 }); await mach('fotos'); await f('zt.nr').fill('7002'); await f('zt.tippGrund').selectOption({ index: 1 }); await raum('zt.raum', 'WO'); await mach('zt.fotos'); await f('stichNein').check();
  await p.getByLabel('Neu oder geändert, Aufmaß erfassen', { exact: true }).check();
  await f('hk.grp').selectOption('1'); await f('hk.art').fill('PKKPC'); await f('hk.hoch').fill('600'); await f('hk.hoch').blur(); await tipp('[data-t=bauart]'); await f('hk.lang').fill('1000'); await mach('hk.fotos'); await tipp('[data-t=geraetFertig]'); await p.getByText('7001').first().waitFor();
  await zurueck(); await tipp('[data-ne="0002"]'); await tipp('[data-t=dazu][data-art=alt]'); assert.match(await typ(0), /Heizkostenverteiler Funk/); await zurueck(); await p.locator('.ger').first().waitFor(); assert.deepEqual(fehler, []);
});

test('Zug um Zug: nächstes Gerät, Überspringen, Neumontage in einer Maske, unscharfes Foto', async t => {
  const srv = http.createServer((q, a) => { const f = D + (q.url.split('?')[0].slice(1) || 'index.html'); if (!existsSync(f)) { a.writeHead(404); return a.end(); } a.writeHead(200, { 'content-type': TYP[f.split('.').pop()] }); a.end(readFileSync(f)); }).listen(0);
  const b = await chromium.launch(); t.after(async () => { await b.close(); srv.closeAllConnections(); srv.close(); });
  const p = await (await b.newContext({ ...devices['Pixel 7'], locale: 'de-DE' })).newPage(), fehler = []; p.setDefaultTimeout(6000); p.on('pageerror', e => fehler.push(e.message)); let nr = 0;
  const tipp = s => p.locator(s).first().click(), f = n => p.locator(`#app [data-f="${n}"]`), png = readFileSync(D + 'icon-512.png'), knopf = async x => { await p.locator('#fuss1', { hasText: x }).waitFor(); }, bildschirm = async n => { if (bild) await p.screenshot({ path: `${bild}/zug-${++nr}-${n}.png` }); };
  const mach = async (ziel, buffer = png) => { const v = await p.locator('#app .foto img[src]').count(); await p.locator(`[data-foto-neu="${ziel}"]`).setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer }); await p.locator(`#app .foto img[src] >> nth=${v}`).waitFor(); };
  const kopf = () => p.locator('header .kt').innerText(), zu = () => p.locator('#blatt[open]').waitFor({ state: 'detached' }).catch(() => {});
  await p.goto(`http://127.0.0.1:${srv.address().port}/`); await tipp('[data-t=demo]'); await tipp('.karte'); await tipp('[data-ne="0001"]'); await tipp('.ger');
  assert.match(await kopf(), /Gerät 1 von 3/); await knopf('Weiter: Was wurde gemacht?');
  // Erstes Gerät: der Knopf führt Punkt für Punkt
  await p.getByLabel('Ausgebaut und neues Gerät eingebaut').check(); await knopf('Weiter: Ausbaustand'); await p.waitForFunction(() => document.activeElement?.dataset.f === 'stand');
  await f('stand').fill('190'); await p.locator('#standinfo', { hasText: 'Verbrauch seit der letzten Ablesung' }).waitFor(); await f('stand').press('Enter'); await knopf('Weiter: Ausbaugrund'); await bildschirm('grund'); await f('grund').selectOption('Eichtausch'); await knopf('Weiter: Foto altes Gerät');
  // Unscharfes Foto: Rückfrage, neu aufnehmen löscht das alte
  const matt = Buffer.from(await p.evaluate(async () => { const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const x = c.getContext('2d'); x.fillStyle = '#bbb'; x.fillRect(0, 0, 1200, 900); x.filter = 'blur(7px)'; x.fillStyle = '#111'; x.font = '90px sans-serif'; for (let i = 0; i < 8; i++) x.fillText('78094517 00190,5 m3', 60, 110 + i * 105); return c.toDataURL('image/png').split(',')[1]; }), 'base64');
  await mach('fotos', matt); await p.getByText('Foto ist unscharf').waitFor(); await bildschirm('unscharf'); const wahl = p.waitForEvent('filechooser'); await tipp('[data-t=fotoNochmal]'); await wahl; assert.equal(await p.locator('#app .foto img').count(), 0);
  await mach('fotos'); await zu(); await knopf('Weiter: Neues Gerät scannen'); await p.evaluate(() => MPS_TEST.scan('0780945171')); while (await p.locator('[data-t=typOk]').count()) await tipp('[data-t=typOk]'); await knopf('Weiter: Foto neues Gerät'); await mach('zt.fotos'); await knopf('Fertig, nächstes Gerät'); await bildschirm('fertig'); await tipp('#fuss1');
  // Zweites Gerät: überspringen, kommt am Ende wieder; Ausbaugrund ist übernommen
  await p.waitForFunction(() => /Gerät 2 von 3/.test(document.querySelector('header').innerText)); const zwei = await p.locator('h1').innerText(); await bildschirm('zweites'); await tipp('[data-t=ueberspringen]'); assert.match(await kopf(), /Gerät 3 von 3/); assert.notEqual(await p.locator('h1').innerText(), zwei);
  await p.getByLabel('Kein Tausch, nicht notwendig').check(); await knopf('Fertig, nächstes Gerät'); await tipp('#fuss1'); await p.waitForFunction(() => /Gerät 2 von 3/.test(document.querySelector('header').innerText)); assert.equal(await p.locator('[data-t=ueberspringen]').count(), 0);
  await p.getByLabel('Ausgebaut, kein neues Gerät').check(); assert.equal(await f('grund').inputValue(), 'Eichtausch'); await p.getByText('Vom vorigen Gerät übernommen').waitFor(); await f('stand').fill('1'); await p.getByText('Stand bitte noch einmal ablesen.').waitFor(); await mach('fotos'); await knopf('Fertig, zur Nutzeinheit'); await tipp('#fuss1');
  // Auffälliger Stand wird vor Ort nachgefragt
  await p.locator('#blatt', { hasText: 'kleiner als die letzte Ablesung' }).waitFor(); await bildschirm('stand'); await tipp('[data-t=ja]'); await p.getByText('3. Abschluss der Nutzeinheit').waitFor(); assert.ok(await p.evaluate(() => scrollY > 200)); await bildschirm('abschluss');
  // Neumontage: Maske bleibt offen, Geräteart per Tipp, Rauchmelder in derselben Maske
  await tipp('[data-t=dazu][data-art=neu]'); await bildschirm('neu'); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await tipp('.arten [data-typ="400"]'); assert.equal(await f('typ').inputValue(), '400'); await p.locator('[data-raum="raum"]').fill('bad'); await tipp('.vor:visible [data-c="BA"]');
  await f('nr').fill('78094518'); await f('nr').press('Enter'); await knopf('Weiter: Warum getippt?'); await f('tippGrund').selectOption({ index: 1 }); while (await p.locator('[data-t=typOk]').count()) await tipp('[data-t=typOk]'); if (await f('abwGrund').count()) await f('abwGrund').fill('Zusatz'); await mach('fotos'); await tipp('.arten [data-typ="1500"]'); await p.getByText('zuerst fertig machen').waitFor(); if (await p.locator('#fuss1').innerText() === 'Weiter: Gerätetyp wählen') { await tipp('#fuss1'); await tipp('#blatt .kz'); } await knopf('Fertig, nächstes Gerät'); await tipp('#fuss1');
  await knopf('Weiter: Neues Gerät scannen'); assert.equal(await f('typ').inputValue(), '400'); assert.equal(await f('nr').inputValue(), ''); await tipp('.arten [data-typ="1500"]'); await p.locator('h1', { hasText: 'Rauchmelder' }).waitFor(); await tipp('.arten [data-typ="100"]'); assert.equal(await f('typ').inputValue(), '100'); await tipp('[data-t=zurueck]');
  // Leere Masken hinterlassen nichts
  await p.getByText('Unterschrift Nutzer').waitFor(); const l = await p.evaluate(() => MPS_TEST.zustand().auftraege[0].erf.ne['0001'].geraete.map(g => [g.art, !!g.ok])); assert.deepEqual(l, [['bestand', true], ['bestand', true], ['bestand', true], ['neu', true]].sort((x, y) => 0)); assert.deepEqual(fehler, []);
});
test('Laufende Sicherung: zweites Handy macht weiter, Konflikt, Fotos nur einmal übertragen, Artikel gemeinsam', async t => {
  const { DEMO_AUFTRAG, DEMO_STAMM } = await import('../src/demo.js'), XML = DEMO_AUFTRAG;
  const b = await chromium.launch(); t.after(() => b.close()); const fotos = new Map(), kopien = [], fehler = []; let sich = null, artikel = [], abgabe = null, netz = true;
  const handy = async () => {
    const k = await b.newContext({ ...devices['Pixel 7'], locale: 'de-DE' }), p = await k.newPage(); p.setDefaultTimeout(6000); p.on('pageerror', e => fehler.push(e.message));
    await k.route('https://montage.test/**', r => { const f = new URL(r.request().url()).pathname.replace('/montage/', '') || 'index.html'; if (f === '/tp-config.json') return r.fulfill({ json: { url: 'https://db.montage.test', key: 'k' } }); return existsSync(D + f) ? r.fulfill({ body: readFileSync(D + f), contentType: TYP[f.split('.').pop()] }) : r.fulfill({ status: 404 }); });
    await k.route('https://db.montage.test/**', async r => {
      const q = r.request(), u = decodeURIComponent(new URL(q.url()).pathname), h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, json = (j, s = 200) => r.fulfill({ status: s, headers: h, json: j }); if (!netz) return r.abort(); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h });
      const user = { id: '00000000-0000-0000-0000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'a@x', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }, am = new Date().toISOString();
      if (u.endsWith('/token')) return json({ access_token: 'x.' + Buffer.from(JSON.stringify({ exp: 4e9, sub: user.id })).toString('base64url') + '.x', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: 4e9, user });
      if (u.endsWith('/montage_ich')) return json({ name: 'M Eins', rolle: 'monteur', absys_nr: '7', monteure: [] }); if (u.endsWith('/montage_stammdaten')) return json({ ...DEMO_STAMM, beispiel: undefined }); if (u.endsWith('/montage_rueckstand')) return json([]);
      if (u.endsWith('/montage_auftraege')) return json(abgabe ? [] : [{ id: 5, datei: 'ZTA-A-2026-9001.XML', inhalt: XML, rest: false }]); if (u.endsWith('/montage_abgeben')) { abgabe = q.postDataJSON(); return json({ id: 1, status: 'offen' }); }
      if (u.endsWith('/montage_sicherungen')) return json(sich ? [{ datei: sich.datei, version: sich.version, geraet: sich.geraet, am: sich.am, teilfix: false, auftrag_id: 5 }] : []); if (u.endsWith('/montage_sicherung_holen')) return json({ ...sich, teilfix: false, auftrag_id: 5 });
      if (u.endsWith('/montage_sichern')) { const x = q.postDataJSON(); if (sich && sich.geraet !== x.p_geraet && sich.version > x.p_basis && !x.p_zwang) return json({ konflikt: true, version: sich.version, am: sich.am }); if (!sich && !x.p_xml) return json({ xml_fehlt: true }); const fehlt = x.p_fotos.filter(f => !fotos.has('sicherung/7/' + f)); if (fehlt.length) return json({ fotos_fehlen: fehlt }); sich = { datei: x.p_datei, geraet: x.p_geraet, version: (sich?.version || 0) + 1, xml: x.p_xml || sich.xml, erf: x.p_erf, am }; return json({ version: sich.version, am }); }
      if (u.endsWith('/montage_artikel_abgleich')) { for (const o of q.postDataJSON().p_ops) { if (o.was === 'fest') artikel.forEach(x => { if (x.t === o.t && x.w === o.w) x.f = false; }); if (o.was === 'weg') artikel = artikel.filter(x => x.k !== o.k); else if (o.k) { const x = artikel.find(y => y.k === o.k && y.w === o.w); if (x) x.f ||= o.was === 'fest'; else artikel.push({ a: o.a, t: o.t, w: o.w, k: o.k, f: o.was === 'fest', g: o.g || null, am, von: 'M Eins' }); } } return json(artikel); }
      if (u.endsWith('/object/copy')) { const x = q.postDataJSON(); if (!fotos.has(x.sourceKey)) return json({ message: 'Object not found' }, 404); kopien.push(x.destinationKey); fotos.set(x.destinationKey, fotos.get(x.sourceKey)); return json({ Key: 'x' }); }
      if (u.includes('/object/') && u.includes('montage-fotos/')) { const n = u.split('montage-fotos/')[1]; if (q.method() === 'GET') return fotos.has(n) ? r.fulfill({ headers: h, body: fotos.get(n), contentType: 'image/jpeg' }) : json({ message: 'not found' }, 404); fotos.set(n, readFileSync(D + 'icon-192.png')); return json({ Key: 'x', Id: 'y' }); }
      return json({}, 404);
    });
    const tipp = s => p.locator(s).first().click(), f = n => p.locator(`#app [data-f="${n}"]`);
    await p.goto('https://montage.test/montage/'); await tipp('[data-t=einst]'); await f('email').fill('a@x'); await f('pass').fill('gut'); await tipp('[data-t=anmelden]'); await p.getByText('(aus der Tourenplanung)').waitFor(); await tipp('[data-t=zurueck]'); return { p, tipp, f };
  };
  const bis = async f => { for (let i = 0; i < 60 && !f(); i++) await new Promise(r => setTimeout(r, 100)); assert.ok(f(), f.toString()); };
  // Handy 1: Artikel festlegen, Gerät erfassen, alles landet von selbst in der Sicherung
  const e = await handy(); await e.tipp('.karte'); await e.tipp('[data-t=artikel]'); await e.tipp('[data-t=artNeu][data-typ="200"][data-w=ein]'); await e.tipp('#blatt .kz'); await bis(() => artikel.some(x => x.f && x.t === '200')); await e.tipp('[data-t=zurueck]');
  await e.tipp('[data-ne="0003"]'); await e.tipp('.ger'); await e.p.getByLabel('Ausgebaut, kein neues Gerät').check(); await e.f('stand').fill('12500'); await e.f('grund').selectOption('Zähler defekt'); await e.f('stichNein').check(); await e.p.locator('[data-foto-neu="fotos"]').setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: readFileSync(D + 'icon-192.png') }); await e.p.locator('.foto img[src]').waitFor(); await e.tipp('[data-t=geraetFertig]');
  await bis(() => sich?.erf.ne['0003']?.geraete[0]?.ok); assert.equal([...fotos.keys()].filter(x => x.startsWith('sicherung/7/')).length, 1); await e.tipp('[data-t=zurueck]'); await e.p.getByText('In der Cloud gesichert').waitFor(); if (bild) await e.p.screenshot({ path: bild + '/sicherung-1.png' });
  // Handy 2: gleiche Anmeldung, Eingaben, Foto und Artikel sind da
  const z = await handy(); await z.p.getByText('In Arbeit').waitFor(); await z.tipp('.karte'); assert.match(await z.p.locator('[data-t=artikel]').innerText(), /WMZ: /); await z.tipp('[data-t=artikel]'); await z.p.getByText('M Eins, ').first().waitFor(); await z.tipp('[data-t=zurueck]'); await z.tipp('[data-ne="0003"]'); await z.tipp('.ger'); assert.match(await z.f('stand').inputValue(), /^12500/); await z.p.locator('.foto img[src]').waitFor(); await z.f('memo').fill('von Handy zwei'); await z.tipp('[data-t=geraetFertig]'); if (await z.p.locator('#blatt[open]').count()) await z.tipp('[data-t=ja]'); await z.p.locator('.best').waitFor(); await bis(() => /von Handy zwei/.test(JSON.stringify(sich.erf)));
  // Handy 1 arbeitet mit altem Stand weiter: Rückfrage statt stillem Überschreiben
  await e.f('memo').fill('von Handy eins'); await e.p.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }); await e.p.getByText('Auf einem anderen Handy wurde weitergearbeitet').waitFor(); assert.doesNotMatch(JSON.stringify(sich.erf), /von Handy eins/); if (bild) await e.p.screenshot({ path: bild + '/sicherung-2.png' });
  await e.tipp('[data-t=abschluss]'); assert.ok(await e.p.locator('[data-t=senden]').isDisabled()); await e.tipp('[data-t=zurueck]'); await e.tipp('[data-t=standAnderes]'); await e.tipp('[data-t=ja]'); await e.p.getByText('Stand übernommen.').waitFor(); await e.p.getByText('In der Cloud gesichert').waitFor(); assert.match(await e.p.evaluate(() => JSON.stringify(MPS_TEST.zustand().auftraege[0].erf)), /von Handy zwei/);
  // Senden: Foto wird auf dem Server kopiert, nicht noch einmal übertragen
  await e.tipp('[data-t=abschluss]'); await e.p.getByLabel('Den ganzen Auftrag, auch mit offenen').check(); await e.tipp('[data-t=senden]'); await e.tipp('[data-t=ja]'); await bis(() => abgabe); assert.equal(kopien.length, 1); assert.equal(kopien[0], abgabe.p_datei.replace('.XML', '/') + abgabe.p_fotos[0]); assert.deepEqual(fehler, []);
});
test('Funk mithören: Empfänger, Schlüssel eintragen und nachladen, Mitschnitt', async t => {
  const T = await import('./telegramm.mjs'), { DEMO_STAMM } = await import('../src/demo.js'), b = await chromium.launch(); t.after(() => b.close());
  const k = await b.newContext({ ...devices['Pixel 7'], locale: 'de-DE', acceptDownloads: true }), p = await k.newPage(), fehler = []; p.setDefaultTimeout(6000); p.on('pageerror', e => fehler.push(e.message)); const keys = [], gefragt = []; let gesperrt = false;
  await k.addInitScript(() => { let gib; const port = { readable: null, writable: null, open: async o => { window.baud = o.baudRate; port.readable = new ReadableStream({ start: c => { gib = c; } }); }, close: async () => { port.readable = null; } }; window.empfang = l => gib.enqueue(Uint8Array.from(l)); window.weg = () => gib.error(new DOMException('weg', 'NetworkError')); Object.defineProperty(navigator, 'serial', { configurable: true, value: { requestPort: async () => port } }); });
  await k.route('https://montage.test/**', r => { const f = new URL(r.request().url()).pathname.replace('/montage/', '') || 'index.html'; if (f === '/tp-config.json') return r.fulfill({ json: { url: 'https://db.montage.test', key: 'k' } }); return existsSync(D + f) ? r.fulfill({ body: readFileSync(D + f), contentType: TYP[f.split('.').pop()] }) : r.fulfill({ status: 404 }); });
  await k.route('https://db.montage.test/**', r => {
    const q = r.request(), u = new URL(q.url()).pathname, h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, json = (j, s = 200) => r.fulfill({ status: s, headers: h, json: j }); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h });
    const user = { id: '00000000-0000-0000-0000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'a@x', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
    if (u.endsWith('/token')) return json({ access_token: 'x.' + Buffer.from(JSON.stringify({ exp: 4e9, sub: user.id })).toString('base64url') + '.x', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: 4e9, user }); if (u.endsWith('/logout')) return r.fulfill({ status: 204, headers: h });
    if (gesperrt) return json({ message: 'Ihr Zugang ist noch nicht freigegeben.' }, 400);
    if (u.endsWith('/montage_ich')) return json({ name: 'M Eins', rolle: 'monteur', absys_nr: '7', monteure: [] }); if (u.endsWith('/montage_stammdaten')) return json(DEMO_STAMM); if (/montage_(auftraege|rueckstand|sicherungen|artikel_abgleich)$/.test(u)) return json([]);
    if (u.endsWith('/montage_funk_setzen')) { keys.push(...q.postDataJSON().p_liste); return json({ neu: 1, gleich: 0, ersetzt: 0, abweichend: [] }); } if (u.endsWith('/montage_funk_liste')) return json({ master: keys.filter(x => !x.nr).map((x, i) => ({ id: i, h: x.h, ende: x.k.slice(-4), von: 'M Eins', am: '2027-01-01T08:00:00Z' })), anzahl: {}, geraete: [] });
    if (u.endsWith('/montage_funk_bund')) { const n = q.postDataJSON().p_nrn; gefragt.push(...n); return json({ master: keys.filter(x => !x.nr).map(x => ({ h: x.h, k: x.k })), geraet: n.includes('11112222') ? [{ h: 'SON', nr: '11112222', k: T.KEY.replace('00', 'AA') }] : [] }); } return json({}, 404); });
  const tipp = s => p.locator(s).first().click(), foto = async n => { if (bild) await p.screenshot({ path: `${bild}/funk-${n}.png`, fullPage: true }); }, gib = t => p.evaluate(l => window.empfang(l), [...t]);
  await p.goto('https://montage.test/montage/'); await tipp('[data-t=demo]'); await tipp('[data-t=einst]'); await p.locator('[data-f=email]').fill('a@x'); await p.locator('[data-f=pass]').fill('p'); await tipp('[data-t=anmelden]'); await p.getByText('M Eins').waitFor();
  await tipp('[data-t=funk]'); await tipp('[data-t=funkVerbinden]'); await p.getByText('Warte auf das erste Gerät').waitFor(); await gib([1, 2, 3, ...T.qundis(), 9]); await p.getByText('Schlüssel fehlt').waitFor();
  // Einzelschlüssel kommt von selbst nach, sobald das Gerät gehört wurde
  await gib(T.formatA(T.mode5({ h: 'SON', nr: '11112222', key: T.KEY.replace('00', 'AA') }))); await p.getByText('Einzelschlüssel •••• 0E0F').waitFor(); assert.ok(gefragt.includes('87654321')); await foto('ohne');
  // Masterkey vor Ort eintragen, danach ist das schon gehörte Gerät lesbar
  await tipp('[data-t=fkey]'); await p.locator('#fkH').selectOption('QDS'); await p.locator('#fkK').fill(T.KEY); await p.getByText('32 Zeichen, vollständig').waitFor(); await foto('eingabe'); await tipp('[data-t=fkeyNeu]'); await p.getByText('Qundis, Masterkey').waitFor(); await foto('schluessel'); assert.ok(!(await p.locator('body').innerText()).includes(T.KEY));
  await tipp('[data-t=zurueck]'); await p.getByText('28,774 m³').waitFor(); await p.getByText('25,121 m³').waitFor(); await p.getByText('Stichtag 31.12.2026').first().waitFor();
  // Gerät aus dem Auftrag steht oben und ist gekennzeichnet
  await gib(T.mode5({ nr: '00008801', key: '' })); await p.getByText('Im Auftrag:').waitFor(); assert.match(await p.locator('#funkliste section').first().innerText(), /00008801/); await foto('liste'); await tipp('[data-k=mein]'); assert.equal(await p.getByText('28,774').count(), 0); await p.getByText('Noch nicht empfangen').waitFor(); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const roh = await p.evaluate(() => new Promise(ok => { const r = indexedDB.open('mps-montage'); r.onsuccess = () => { const q = r.result.transaction('werte').objectStore('werte').get('funkBund'); q.onsuccess = () => ok({ frei: q.result.master.some(x => x.key.extractable), felder: JSON.stringify(q.result), geraete: q.result.geraet.length }); }; })); assert.deepEqual([roh.frei, roh.geraete], [false, 0]); assert.ok(!roh.felder.includes(T.KEY));
  await p.locator('summary').click(); const [d] = await Promise.all([p.waitForEvent('download'), tipp('[data-t=funkSpeichern]')]), inhalt = readFileSync(await d.path(), 'utf8'); assert.match(inhalt, /^\d+ms 010203/m); assert.ok(!inhalt.includes(T.KEY));
  await p.evaluate(() => window.weg()); await p.getByText('Verbindung verloren').waitFor(); await p.locator('#funkhex, summary').first().waitFor(); if (!await p.locator('#funkhex').isVisible()) await p.locator('summary').click();
  await p.locator('[data-funkdatei]').setInputFiles({ name: 'm.txt', mimeType: 'text/plain', buffer: Buffer.from(inhalt) }); await p.getByText('3 Telegramme ausgewertet').waitFor();
  // Zugang gesperrt: Schlüssel verschwinden beim nächsten Kontakt
  gesperrt = true; await p.reload(); await p.waitForFunction(() => new Promise(ok => { const r = indexedDB.open('mps-montage'); r.onsuccess = () => { const q = r.result.transaction('werte').objectStore('werte').get('funkBund'); q.onsuccess = () => ok(!q.result); }; }));
  assert.deepEqual(fehler, []);
});
test('Funkablesung: Liste aus dem Auftrag, Ergebnis prüfen, ins Gerät springen, Ablesung ohne Auftrag', async t => {
  const T = await import('./telegramm.mjs'), { bereite } = await import('../src/ablesung.js'), b = await chromium.launch(); t.after(() => b.close());
  const k = await b.newContext({ ...devices['Pixel 7'], locale: 'de-DE', acceptDownloads: true }), p = await k.newPage(), fehler = []; p.setDefaultTimeout(6000); p.on('pageerror', e => fehler.push(e.message));
  await k.route('https://montage.test/**', r => { const f = new URL(r.request().url()).pathname.replace('/montage/', '') || 'index.html'; return existsSync(D + f) ? r.fulfill({ body: readFileSync(D + f), contentType: TYP[f.split('.').pop()] }) : r.fulfill({ status: 404 }); });
  const tipp = s => p.locator(s).first().click(), foto = async n => { if (bild) await p.screenshot({ path: `${bild}/abl-${n}.png`, fullPage: true }); }, oeffne = l => p.locator('[data-abldatei]').setInputFiles({ name: 'Haus.CSV', mimeType: 'text/csv', buffer: Buffer.from(T.ablCsv(l)) });
  await p.goto('https://montage.test/montage/'); await tipp('[data-t=demo]'); await tipp('[data-t=auftrag]'); const vorher = await p.evaluate(() => JSON.stringify(MPS_TEST.zustand().auftraege[0].erf));
  await p.evaluate(() => { const a = MPS_TEST.zustand().auftraege[0]; a.xml = a.xml.replaceAll('<FUNK>0</FUNK>', '<FUNK>1</FUNK>'); }); await tipp('[data-t=abl]'); await foto('leer');
  const [d] = await Promise.all([p.waitForEvent('download'), tipp('[data-t=ablListe][data-k=alt]')]); assert.equal(d.suggestedFilename(), 'Musterstadt-Beispielweg_5-alte-Geraete.CSV'); const zl = readFileSync(await d.path(), 'latin1').split('\r\n').slice(1).filter(Boolean).map(x => x.split(';')); assert.ok(zl.length > 2); assert.ok(zl.every(x => /^\d{8}$/.test(x[10]) && x[4] === '999-99-999' && x[17] === '')); const hkv = zl.find(x => x[16] === '0x08'); assert.ok(hkv);
  // Ein Gerät empfangen, dazu eine ähnliche unbekannte Nummer zu einem fehlenden
  const zwei = zl.find(x => x[10] !== hkv[10] && x[16] !== '0x08'), falsch = '1' + zwei[10].slice(1); await oeffne([[1, hkv[10], '0x08', 'EFE', '', '', Buffer.from(T.mode5({ nr: hkv[10], key: '' })).toString('hex').toUpperCase()], [1, zwei[10], zwei[16], '', ''], [0, falsch, zwei[16], 'QDS', '3']]);
  await p.getByText('242 Einh.').waitFor(); const k1 = p.locator('#app .stapel .karte').first(); assert.match(await k1.innerText(), /Nicht empfangen/); await foto('abgleich'); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); assert.equal(await p.evaluate(() => JSON.stringify(MPS_TEST.zustand().auftraege[0].erf)), vorher);
  // Antippen öffnet das Gerät, zurück geht es über die Einheit zum Ergebnis
  await p.locator('.stapel .karte', { hasText: '242 Einh.' }).click(); const weg = await p.evaluate(() => MPS_TEST.zustand().weg.map(x => x.s)); assert.deepEqual(weg.slice(0, 4), ['liste', 'auftrag', 'abl', 'ne']); if (weg.length > 4) { assert.equal(weg[4], 'geraet'); await tipp('[data-t=zurueck]'); } await tipp('[data-t=zurueck]'); await p.getByText('242 Einh.').waitFor(); await tipp('[data-t=zurueck]'); await tipp('[data-t=zurueck]');
  // Reine Ablesung
  await tipp('[data-t=abl]'); await p.getByText('Ablesung ohne Auftrag').waitFor(); assert.equal(await p.locator('.stapel .karte').count(), 0); await oeffne(); await p.getByText('Kaltwasser (0x07)').waitFor(); await foto('rein'); const [x] = await Promise.all([p.waitForEvent('download'), tipp('[data-t=ablSpeichern]')]); assert.equal(x.suggestedFilename(), 'Haus_korrigiert.csv'); assert.deepEqual(new Uint8Array(readFileSync(await x.path())), bereite(T.ablCsv()).bytes);
  await p.locator('[data-abldatei]').setInputFiles({ name: 'x.csv', mimeType: 'text/csv', buffer: Buffer.from('a;b\n1;2') }); await p.getByText('keine Ablesedatei der Engelmann-Software').waitFor(); assert.deepEqual(fehler, []);
});
test('Heizraum: Zähler tauschen, Zuordnung übernehmen, Farben, Teilabschluss', async t => {
  const srv = http.createServer((q, a) => { const f = D + (q.url.split('?')[0].slice(1) || 'index.html'); if (!existsSync(f)) { a.writeHead(404); return a.end(); } a.writeHead(200, { 'content-type': TYP[f.split('.').pop()] }); a.end(readFileSync(f)); }).listen(0);
  const b = await chromium.launch(); t.after(async () => { await b.close(); srv.closeAllConnections(); srv.close(); });
  const p = await (await b.newContext({ ...devices['Pixel 7'], locale: 'de-DE' })).newPage(), fehler = []; p.setDefaultTimeout(6000); p.on('pageerror', e => fehler.push(e.message));
  const tipp = s => p.locator(s).first().click(), f = n => p.locator(`#app [data-f="${n}"]`), png = readFileSync(D + 'icon-512.png'), foto = async n => { if (bild) await p.screenshot({ path: `${bild}/hzr-${n}.png`, fullPage: true }); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); };
  const mach = async ziel => { const v = await p.locator('.foto img[src]').count(); await p.locator(`[data-foto-neu="${ziel}"]`).setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: png }); await p.locator(`.foto img[src] >> nth=${v}`).waitFor(); await p.waitForFunction(() => !document.querySelector('#blatt').open); };
  await p.goto(`http://127.0.0.1:${srv.address().port}/`); await tipp('[data-t=demo]'); await tipp('.karte'); assert.equal(await p.locator('.ampel.rot').count(), 2); await foto('auftrag');
  // Kein Zugang setzt den Nachtermin und lässt sich zurücknehmen
  await tipp('.ampel[data-t=hzr]'); await foto('offen'); await tipp('[data-t=hzrKein]'); const ne = () => p.evaluate(() => MPS_TEST.zustand().auftraege[0].erf.ne['2000']); assert.equal((await ne()).stat, 2); await tipp('[data-t=hzrOffen]'); assert.equal((await ne()).stat, 0); assert.equal((await ne()).memo, ''); await tipp('footer [data-t=zurueck]');
  await tipp('.karte.ne[data-ne="2000"]');
  for (const [i, nr] of [[0, '7001'], [1, '7002']]) {
    await tipp(`.ger >> nth=${i}`); await p.locator('[data-f=status][value="1"]').check(); await f('grund').selectOption('Eichtausch'); await f('stand').fill('42000'); if (await f('stichNein').count()) await f('stichNein').check(); await mach('fotos'); await f('zt.nr').fill(nr); await f('zt.tippGrund').selectOption({ index: 1 });
    await tipp('.waehle'); await p.locator('.kz', { hasText: i ? 'Split' : 'Kompakt' }).first().click(); if (await f('zt.abwGrund').count()) await f('zt.abwGrund').fill('x'); if (i) assert.ok(await p.locator('[data-f="zt.bauart"][value="2"]').isChecked(), 'Split wird erkannt'); else await p.locator('[data-f="zt.bauart"][value="1"]').check();
    await p.locator(`[data-f="zt.hzww"][value="${i ? 1 : 2}"]`).check(); await mach('zt.fotos'); await tipp('[data-t=geraetFertig]'); if (await p.locator('#blatt [data-t=ja]').isVisible().catch(() => false)) await tipp('#blatt [data-t=ja]'); await p.getByText('Neu: ' + nr).waitFor().catch(async e => { console.log(await p.locator('#pruef').innerText()); throw e; });
  }
  await tipp('[data-t=hzr]'); await p.getByText('7001 (vorher 6001): Warmwasser').waitFor(); await foto('passt'); await tipp('[data-t=hzrPasst]'); await p.locator('[data-zaehler="7001"] .marke.gut').waitFor();
  await tipp('[data-zaehler="7002"] [data-art="?"]'); await p.locator('header .marke.warn').waitFor(); await p.getByText('Zuordnung vor Ort nicht klar').waitFor(); await foto('gelb');
  await tipp('[data-zaehler="7002"] [data-g="2"]'); await p.locator('header .marke.gut').waitFor(); await tipp('[data-was=en][data-k=pellet]'); await f('en.pellet.einheit').selectOption('t'); await f('en.pellet.stand').fill('4,5'); await tipp('[data-was=en][data-k=wp]'); await p.locator('[data-f="en.wp.eigen"][value=nein]').check(); await p.locator('header .marke.warn').waitFor(); await p.locator('[data-f="en.wp.eigen"][value=ja]').check(); await f('en.wp.stand').fill('1.234,5'); await f('en.wp.stand').blur(); await tipp('[data-was=zusatz][data-k=pv]'); await p.locator('[data-f=pvHeizt][value=ja]').check(); await p.locator('[data-f=pvEigen][value=ja]').check(); await f('pvStand').fill('300'); await tipp('[data-was=en][data-k=oel]'); await tipp('[data-was=en][data-k=oel]'); assert.equal(await f('en.oel.stand').count(), 0);
  await tipp('[data-was=en][data-k=pellet]'); await p.getByText('mit den Eingaben entfernen?').waitFor(); await tipp('#blatt [data-t=blattZu]'); await mach('fotos'); await foto('gruen'); await tipp('footer [data-t=zurueck]'); await tipp('[data-t=zurueck]'); assert.equal(await p.locator('.ampel.gruen').count(), 2); await foto('auftrag-gruen');
  // Teilabschluss: Heizraum geht mit der Allgemeineinheit und wird im Rest nicht noch einmal verlangt
  await tipp('[data-t=abschluss]'); await tipp('[data-t=senden]'); await p.getByText('Fertig, aber noch nicht gesendet.').waitFor(); const z = await p.evaluate(() => { const l = MPS_TEST.zustand().auftraege; return { r: l.find(a => a.rueck).rueck, rest: l.find(a => !a.rueck) }; });
  assert.deepEqual(z.r.erf.hzr.liste.map(x => [x.nr, x.alt, x.art, x.bez, x.g]), [['7001', '6001', 'ww', '', 1], ['7002', '6002', 'hk', 'Vorderhaus', 2]]); assert.deepEqual(z.r.erf.hzr.en, [{ art: 'pellet', einheit: 't', stand: '4.5' }, { art: 'wp', einheit: 'kWh', eigen: 'ja', stand: '1234.5' }]); assert.equal(z.r.erf.hzr.pvStand, '300'); assert.ok(!z.r.pruefung.some(x => x.art === 'heizraum')); assert.equal(z.r.unterschriften.length, 1); assert.doesNotMatch(z.r.xml, /HZT_KEY/); assert.deepEqual(z.rest.erf.hzr, { weg: true });
  await tipp('[data-t=zurueck]'); await p.locator('.karte', { hasText: 'Rest' }).click(); await p.locator('.karte.ne').first().waitFor(); assert.equal(await p.locator('.ampel').count(), 0); assert.deepEqual(fehler, []);
});
