// Prüft SQL, Edge Function und (falls PWSH gesetzt ist) das Server-Skript in einer lokalen Datenbank
import test from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http'; import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, readdirSync, copyFileSync, rmSync, utimesSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { execFile } from 'node:child_process'; import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite'; import { transform } from 'esbuild';
import * as K from '../src/kern.js'; import { DEMO_AUFTRAG } from '../src/demo.js';
const lies = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const M1 = '00000000-0000-0000-0000-000000000001', B1 = '00000000-0000-0000-0000-000000000002', X1 = '00000000-0000-0000-0000-000000000003', M2 = '00000000-0000-0000-0000-000000000004', TOK = 'a'.repeat(40);
const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create schema auth; create schema storage; grant usage on schema auth, storage, public to authenticated, anon;
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
 create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
 create table storage.objects (id serial, bucket_id text, name text, created_at timestamptz default now()); alter table storage.objects enable row level security; grant all on storage.objects to authenticated; grant usage on sequence storage.objects_id_seq to authenticated;
 create table benutzer (user_id uuid, email text, name text, rolle text, ressource_id text, freigegeben boolean);
 create table ressource (id uuid primary key default gen_random_uuid(), name text, absys_nr text, aktiv boolean default true);
 create table konfig (schluessel text primary key, wert text);
 create table xml_eingang (id bigint generated always as identity primary key, datei text, richtung text, bereich text default 'auftrag', monteur_nr text, auftrag_nr text, datei_datum timestamptz, inhalt text, eingang_am timestamptz default now());
 create function tp_betrieb() returns boolean language sql stable security definer as $$ select exists(select 1 from benutzer where user_id = auth.uid() and freigegeben and rolle in ('verwalter','buero','monteur')) $$;
 create function tp_ist_buero() returns boolean language sql stable security definer as $$ select exists(select 1 from benutzer where user_id = auth.uid() and freigegeben and rolle in ('verwalter','buero')) $$;
 insert into ressource (id, name, absys_nr) values ('${M1}', 'M Eins', '7'), ('${M2}', 'M Zwei', '8');
 insert into benutzer values ('${M1}', 'a@x', 'M Eins', 'monteur', '${M1}', true), ('${B1}', 'b@x', 'Büro', 'buero', null, true), ('${X1}', 'c@x', 'Neu', 'monteur', '${M1}', false), ('${M2}', 'd@x', 'M Zwei', 'monteur', '${M2}', true);`);
await db.exec(lies('server/01-montage.sql')); await db.exec(lies('server/01-montage.sql')); await db.exec(lies('server/03-sicherung.sql')); await db.exec(lies('server/03-sicherung.sql'));
const auftrag = (nr, m, am = '2027-01-10') => db.query('insert into xml_eingang (datei, richtung, monteur_nr, auftrag_nr, datei_datum, inhalt) values ($1,$2,$3,$4,$5,$6) returning id', [`ZTA-${nr}.XML`, 'export', m, nr, am, DEMO_AUFTRAG.replace('A-2026-9001', nr)]).then(r => r.rows[0].id);
const als = async (uid, sql, p = []) => db.transaction(async t => { await t.query(`select set_config('test.uid', $1, true)`, [uid]); await t.exec('set local role authenticated'); return (await t.query(sql, p)).rows; });
const liste = (uid, nr) => als(uid, 'select * from montage_auftraege($1)', [nr]);
const gib = (uid, a, id, o = {}) => { const xml = DEMO_AUFTRAG.replace('A-2026-9001', a), teil = !!o.teil, erf = { ne: { '0001': { datum: '15.01.2027 09:00', stat: 1, geraete: [] } } }, r = K.erzeugeRuecklauf(xml, erf, { mitaNr: '7', jetzt: o.jetzt || new Date(2027, 0, 15, 10, 0, 0), datei: `ZTA-${a}.XML`, teil }); return als(uid, 'select montage_abgeben($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) j', [id, o.datei || r.datei, o.xml || r.xml, o.fotos || [], o.nr || '7', teil, teil ? K.restAuftrag(xml, erf).xml : null, JSON.stringify(o.pruefung || []), JSON.stringify(erf), JSON.stringify(o.sig || [])]).then(x => ({ ...x[0].j, ...r })); };

test('Jeder Monteur sieht nur eigene, offene Aufträge', async () => {
  const a = await auftrag('A-2026-1001', '7'); await auftrag('A-2026-1002', '8'); await auftrag('A-2026-1003', null);
  await auftrag('A-2026-1004', '7'); await db.query(`insert into xml_eingang (datei, richtung, monteur_nr, auftrag_nr, datei_datum, inhalt) values ('r','import','7','A-2026-1004','2027-01-12','x')`);
  assert.deepEqual((await liste(M1, '7')).map(x => x.id), [a]); await assert.rejects(liste(M1, '8'), /andere AbSys-Nummer/); await assert.rejects(liste(X1, '7'), /freigegeben/); assert.equal((await liste(B1, '8')).length, 1);
  const ich = (await als(M1, 'select montage_ich() j'))[0].j; assert.equal(ich.absys_nr, '7'); assert.deepEqual(ich.monteure, []); assert.equal((await als(B1, 'select montage_ich() j'))[0].j.monteure.length, 2);
  await assert.rejects(als(M1, 'insert into montage_rueck (auftrag_nr, datei, inhalt, monteur_nr) values (1,1,1,1)'), /permission denied/); await assert.rejects(als(M1, 'select montage_meine_nr()'), /permission denied/);
});
test('Teilabschluss, Rest und Gesamtabschluss', async () => {
  const id = await auftrag('A-2026-1010', '7'); const da = async () => (await liste(M1, '7')).find(x => x.id === id);
  await gib(M1, 'A-2026-1010', id, { teil: true }); const r = await da(); assert.equal(r.rest, true); assert.doesNotMatch(r.inhalt, /ID="0001"/); assert.match(r.inhalt, /ID="0002"/);
  // Der eingelesene eigene Teil-Rücklauf darf den Rest nicht verschwinden lassen
  await db.query(`insert into xml_eingang (datei, richtung, monteur_nr, auftrag_nr, datei_datum, inhalt) values ('t','import','7','A-2026-1010','2027-01-15','x')`); assert.ok(await da());
  const jetzt = new Date(2027, 0, 16, 9, 0, 0); const e = await gib(M1, 'A-2026-1010', id, { jetzt }); assert.equal(await da(), undefined); assert.equal((await gib(M1, 'A-2026-1010', id, { jetzt })).id, e.id);
});
test('Unzulässige Rückläufer werden abgewiesen', async () => {
  const id = await auftrag('A-2026-1020', '7'), f = await auftrag('A-2026-1021', '8'), n = 'A-2026-1020';
  await assert.rejects(gib(M1, n, id, { datei: '../../x.XML' }), /Dateiname/); await assert.rejects(gib(M1, n, id, { xml: '<ABSYS_AUFTRAG>' }), /vollständige/); await assert.rejects(gib(M2, n, id), /andere AbSys-Nummer/); await assert.rejects(gib(M1, 'A-2026-1021', f), /anderen Monteur/); await assert.rejects(gib(M1, n, f), /nicht vorhanden/); await assert.rejects(gib(M1, n, id, { fotos: [`ZTA-${n}-1.jpg`] }), /nicht angekommen/); await assert.rejects(gib(M1, n, null), /von Hand/);
  await assert.rejects(als(M1, `insert into storage.objects (bucket_id, name) values ('montage-fotos', '../boese.jpg')`), /row-level security/);
  await assert.rejects(als(M1, `select montage_stammdaten_setzen('{"geraete":[],"raum":[]}')`), /Nur das Büro/); await als(B1, `select montage_stammdaten_setzen('{"geraete":[],"raum":[]}')`); assert.ok((await als(M1, 'select montage_stammdaten() d'))[0].d); assert.equal((await als(X1, 'select montage_stammdaten() d'))[0].d, null);
});
test('Freigabe: Auffälliges wartet, nur das Büro entscheidet', async () => {
  const n = 'A-2026-1040', id = await auftrag(n, '7'), pr = [{ ne: '0001', nr: '4711', art: 'stand', text: 'x' }], um = (h, o = {}) => ({ jetzt: new Date(2027, 0, 18, h, 0, 0), ...o }), ent = (u, i, w, t = '') => als(u, 'select montage_entscheiden($1,$2,$3)', [i, w, t]);
  const a = await gib(M1, n, id, um(8, { pruefung: pr })); assert.equal(a.status, 'pruefung'); await assert.rejects(ent(M1, a.id, 'frei'), /Nur das Büro/); await assert.rejects(ent(B1, a.id, 'zurueck'), /Notiz/);
  assert.equal((await als(M1, 'select * from montage_rueck')).length, 0); assert.ok((await als(B1, 'select * from montage_rueck')).length > 0);
  await ent(B1, a.id, 'zurueck', 'Stand prüfen'); assert.deepEqual((await als(M1, `select * from montage_rueckstand('7')`)).find(x => x.datei === a.datei), { datei: a.datei, status: 'zurueck', notiz: 'Stand prüfen' }); assert.ok((await liste(M1, '7')).some(x => x.id === id)); await assert.rejects(als(M2, `select * from montage_rueckstand('7')`), /andere AbSys-Nummer/);
  // Nach der Rückgabe ist der nächste kein „zweiter“, danach schon
  const b = await gib(M1, n, id, um(9)); assert.equal(b.status, 'offen'); const c = await gib(M1, n, id, um(10)); assert.equal(c.status, 'pruefung');
  assert.equal((await db.query('select pruefung from montage_rueck where id=$1', [c.id])).rows[0].pruefung[0].art, 'zweiter'); await ent(B1, c.id, 'manuell', 'in AbSys korrigiert'); await assert.rejects(ent(B1, c.id, 'frei'), /wartet nicht mehr/);
  const z = (await db.query('select status, ohne_xml, entschieden_von from montage_rueck where id=$1', [c.id])).rows[0]; assert.deepEqual(z, { status: 'offen', ohne_xml: true, entschieden_von: B1 });
});
test('Zweiter Rückläufer wird auch nach einem Rücklauf der alten App erkannt', async () => {
  const n = 'A-2026-1041', id = await auftrag(n, '7'), alt = i => db.query(`insert into xml_eingang (datei, richtung, monteur_nr, auftrag_nr, datei_datum, inhalt) values ('alt','import','7',$1,'2027-01-12',$2)`, [n, `<AA_NE ID="${i}">`]);
  await alt('0009'); assert.equal((await gib(M1, n, id)).status, 'offen'); await db.query('delete from montage_rueck where auftrag_nr=$1', [n]); await alt('0002'); assert.equal((await gib(M1, n, id)).status, 'pruefung');
});
test('Büro bestätigt das Einlesen von Hand, nur nach der Übergabe', async () => {
  const n = 'A-2026-1044', r = await gib(M1, n, await auftrag(n, '7')), ja = u => als(u, `select montage_entscheiden($1,'eingelesen','')`, [r.id]);
  await assert.rejects(ja(B1), /nichts zu bestätigen/); await db.query(`update montage_rueck set status = 'geschrieben', geschrieben_am = now() where id = $1`, [r.id]); await assert.rejects(ja(M1), /Nur das Büro/);
  await ja(B1); assert.ok((await db.query('select eingelesen_am from montage_rueck where id = $1', [r.id])).rows[0].eingelesen_am); await assert.rejects(ja(B1), /nichts zu bestätigen/);
});
test('Exporte vor dem Startdatum erscheinen nicht beim Monteur', async () => {
  const n = 'A-2026-1043', liste = async () => (await als(M1, `select datei from montage_auftraege('7')`)).some?.(x => x.datei.includes(n)); await auftrag(n, '7'); assert.equal(await liste(), true);
  await db.exec(`insert into konfig values ('absys', '{"ab_datum":"2027-06-01"}')`); assert.equal(await liste(), false);
  await db.exec(`update konfig set wert = '{"ab_datum":"2020-01-01"}' where schluessel = 'absys'`); assert.equal(await liste(), true); await db.exec(`delete from konfig where schluessel = 'absys'`);
});
test('Wiedermontage bleibt gesperrt, auch wenn die App sie nicht meldet', async () => {
  const n = 'A-2026-1042', id = await auftrag(n, '7'), g = { art: 'bestand', id: '0001-400-000004711', typ: '400', status: '1', wieder: true, ausbau: '15.01.2027', stand: '190', grund: 'x', datum: '15.01.2027 09:00', fotos: [], zt: { nr: '000004711', einbau: '15.01.2027', name: 'x', fotos: [] } };
  const xml = K.erzeugeRuecklauf(DEMO_AUFTRAG.replace('A-2026-9001', n), { ne: { '0001': { datum: '15.01.2027 09:00', stat: 1, geraete: [g] } } }, { mitaNr: '7', jetzt: new Date(2027, 0, 15, 10, 0, 0), datei: `ZTA-${n}.XML` }).xml;
  const r = await gib(M1, n, id, { xml }), frei = () => als(B1, `select montage_entscheiden($1,'frei','')`, [r.id]); assert.equal(r.status, 'pruefung'); await assert.rejects(frei(), /noch gesperrt/); await db.exec(`insert into konfig values ('montage_wieder_frei','ja')`); await frei();
});
test('Laufende Sicherung: nur eigene Aufträge, Konflikt, Teil-Rücklauf, Löschen nach der Übergabe', async () => {
  const a = 'A-2026-1040', id = await auftrag(a, '7'), datei = `ZTA-${a}.XML`, xml = DEMO_AUFTRAG.replace('A-2026-9001', a), foto = `ZTA-${a}-1700000000001.jpg`, pfad = 'sicherung/7/' + foto, G1 = 'handyeins1', G2 = 'handyzwei2';
  const erf = { memo: 'm', ne: { '0001': { stat: 1, geraete: [] }, '0002': { stat: 0, geraete: [] } }, gtw: [] };
  const sichere = async (uid, o = {}) => (await als(uid, 'select montage_sichern($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) j', [o.nr || '7', o.id || id, o.datei || datei, o.g || G1, o.basis ?? 0, o.xml === undefined ? xml : o.xml, JSON.stringify(o.erf || erf), o.fotos || [], !!o.teilfix, !!o.zwang]))[0].j;
  const stand = async () => (await db.query('select * from montage_sicherung where datei = $1', [datei])).rows[0], hole = async (uid, nr = '7') => (await als(uid, 'select montage_sicherung_holen($1,$2) j', [nr, datei]))[0].j;
  assert.deepEqual(await sichere(M1, { xml: null }), { xml_fehlt: true }); assert.deepEqual(await sichere(M1, { fotos: [foto] }), { fotos_fehlen: [foto] }); assert.equal(await stand(), undefined);
  // Fotos: nur der eigene Ordner, sichtbar für den Monteur selbst und das Büro
  await assert.rejects(als(M2, `insert into storage.objects (bucket_id, name) values ('montage-fotos', $1)`, [pfad]), /row-level security/); await assert.rejects(als(X1, `insert into storage.objects (bucket_id, name) values ('montage-fotos', $1)`, [pfad]), /row-level security/); await als(M1, `insert into storage.objects (bucket_id, name) values ('montage-fotos', $1)`, [pfad]);
  for (const [u, n] of [[M1, 1], [B1, 1], [M2, 0], [X1, 0]]) assert.equal((await als(u, 'select 1 from storage.objects where name = $1', [pfad])).length, n);
  assert.equal((await sichere(M1, { fotos: [foto] })).version, 1); assert.equal((await sichere(M1, { fotos: [foto], xml: null, basis: 1 })).version, 2); assert.equal((await stand()).xml, xml);
  await assert.rejects(sichere(M2), /andere AbSys-Nummer/); await assert.rejects(sichere(M2, { nr: '8' }), /anderen Monteur/); await assert.rejects(hole(M2), /andere AbSys-Nummer/); await assert.rejects(als(M1, 'select * from montage_sicherung'), /permission denied/); await assert.rejects(als(M1, 'select montage_sicherung_muell()'), /permission denied/);
  // Anderes Handy: ohne Kenntnis des letzten Stands Konflikt, mit Kenntnis oder ausdrücklich geht es
  assert.equal((await sichere(M1, { g: G2 })).konflikt, true); assert.equal((await stand()).geraet, G1); assert.equal((await hole(M1)).erf.memo, 'm'); assert.equal((await sichere(M1, { g: G2, basis: 2, xml: null, fotos: [foto] })).version, 3); assert.equal((await sichere(M1, { basis: 2 })).konflikt, true); assert.equal((await sichere(M1, { basis: 2, zwang: true, fotos: [foto] })).version, 4);
  // Teil gesendet: die Sicherung enthält nur noch den Rest
  const teil = await gib(M1, a, id, { teil: true, jetzt: new Date(2027, 0, 15, 11, 0, 0) }); assert.deepEqual(Object.keys((await stand()).erf.ne), ['0002']); assert.doesNotMatch((await stand()).xml, /AA_NE ID="0001"/);
  await db.query(`update montage_rueck set status = 'geschrieben' where id = $1`, [teil.id]); assert.ok(await stand());
  // Ganzer Auftrag: bleibt bis zur Übergabe, danach weg samt Fotos
  const rest = await gib(M1, a, id, { jetzt: new Date(2027, 0, 15, 12, 0, 0) }); assert.ok(await stand()); await db.exec(`update storage.objects set created_at = now() - interval '2 days'`); assert.equal((await db.query('select * from montage_sicherung_muell()')).rows.length, 0);
  await db.query(`update montage_rueck set status = 'geschrieben' where id = $1`, [rest.id]); assert.equal(await stand(), undefined); assert.deepEqual((await db.query('select * from montage_sicherung_muell()')).rows.map(x => x.montage_sicherung_muell), [pfad]); await db.query('delete from storage.objects where name = $1', [pfad]);
});
test('Artikel der Liegenschaft gelten für alle Monteure und das Büro', async () => {
  const ab = async (uid, ops, anl = ['4711']) => (await als(uid, 'select montage_artikel_abgleich($1,$2) j', [JSON.stringify(ops), anl]))[0].j, o = (was, k, m = {}) => ({ a: '4711', t: '100', w: 'ein', k, was, bez: 'Testweg 1', ...m });
  assert.deepEqual(await ab(M1, []), []); await ab(M1, [o('dazu', 'A', { g: 'Neubau' }), o('fest', 'B')]); let l = await ab(M2, [o('fest', 'C'), o('dazu', 'A'), { was: 'unsinn' }]);
  assert.deepEqual(l.map(x => [x.k, x.f, x.g, x.von]), [['A', false, 'Neubau', 'M Eins'], ['B', false, null, 'M Zwei'], ['C', true, null, 'M Zwei']]); l = await ab(B1, [o('fest', ''), o('weg', 'A')], null); assert.deepEqual(l.map(x => [x.k, x.f, x.von]), [['B', false, 'M Zwei'], ['C', false, 'Büro']]);
  await assert.rejects(ab(M1, [], null), /Nur das Büro/); await assert.rejects(ab(X1, []), /freigegeben/); await assert.rejects(als(M1, 'select * from montage_artikel'), /permission denied/);
});
test('Edge Function und Server-Skript legen XML und Fotos ab', async t => {
  await db.exec(`update montage_rueck set status = 'geschrieben'`);
  const id = await auftrag('A-2026-1030', '7'), jetzt = new Date(2027, 0, 17, 9, 0, 0), foto = 'ZTA-A-2026-1030-1700000000000.jpg', name = `ZTA-A-2026-1030_${K.dateistempel(jetzt)}`;
  await als(M1, `insert into storage.objects (bucket_id, name) values ('montage-fotos', $1)`, [name + '/' + foto]); const r = await gib(M1, 'A-2026-1030', id, { jetzt, fotos: [foto] }); assert.equal(r.status, 'offen');
  const gehalten = await gib(M1, 'A-2026-1031', await auftrag('A-2026-1031', '7'), { jetzt, pruefung: [{ art: 'bestand', text: 'x' }] }), hand = await gib(M1, 'A-2026-1032', await auftrag('A-2026-1032', '7'), { jetzt, pruefung: [{ art: 'wieder', text: 'x' }] }); assert.equal(gehalten.status, 'pruefung');
  const ordner = mkdtempSync(join(tmpdir(), 'montage-')), imp = join(ordner, 'Import', 'Auftrag'); mkdirSync(join(imp, 'Data'), { recursive: true });
  await db.query(`insert into konfig values ('absys_token_sha256', $1), ('absys', $2)`, [createHash('sha256').update(TOK).digest('hex'), JSON.stringify({ import_auftrag: imp })]);
  const FOTO = Buffer.from([255, 216, 255, 0, 13, 10, 1]); let basis = '', fn;
  // Kleiner Ersatz für den Supabase-Client auf der lokalen Datenbank
  const abfrage = tab => { const w = [], p = []; let art = 'select *', set = '', ende = ''; const q = { select: s => (art = 'select ' + s, q), update: o => { set = Object.entries(o).map(([k, v]) => (p.push(v), `${k} = $${p.length}`)).join(', '); return q; }, eq: (k, v) => (p.push(v), w.push(`${k} = $${p.length}`), q), in: (k, v) => (p.push(v), w.push(`${k} = any($${p.length})`), q), is: k => (w.push(k + ' is null'), q), order: k => (ende += ' order by ' + k, q), limit: n => (ende += ' limit ' + n, q), then: (ok, no) => db.query((set ? `update ${tab} set ${set}` : `${art} from ${tab}`) + (w.length ? ' where ' + w.join(' and ') : '') + ende, p).then(x => ({ data: x.rows, error: null }), e => ({ data: null, error: e })).then(ok, no) }; return q; };
  const js = (await transform(lies('server/montage-ausgang/index.ts').replace(/^import .*$/m, ''), { loader: 'ts' })).code;
  new Function('createClient', 'Deno', js)(() => ({ from: abfrage, rpc: (n, a) => db.query(`select * from ${n}(${a ? '$1' : ''})`, a ? [JSON.stringify(Object.values(a)[0])] : []).then(x => ({ data: n === 'montage_sicherung_muell' ? x.rows.map(y => y[n]) : x.rows, error: null }), e => ({ data: null, error: e })), storage: { from: () => ({ remove: async l => { await db.query('delete from storage.objects where name = any($1)', [l]); return { error: null }; }, createSignedUrls: async l => ({ data: l.map(x => ({ signedUrl: basis + '/foto/' + x })) }) }) } }), { env: { get: () => 'x' }, serve: f => { fn = f; } });
  const srv = http.createServer(async (q, a) => { if (q.url.startsWith('/foto/')) return a.end(FOTO); const b = []; for await (const c of q) b.push(c); const w = await fn(new Request(basis + q.url, { method: q.method, headers: q.headers, body: b.length ? Buffer.concat(b) : undefined })); a.writeHead(w.status, Object.fromEntries(w.headers)); a.end(Buffer.from(await w.arrayBuffer())); }).listen(0); basis = 'http://127.0.0.1:' + srv.address().port; t.after(() => { srv.closeAllConnections(); srv.close(); });
  const u = basis + '/montage-ausgang'; assert.equal((await fetch(u)).status, 401); assert.equal((await fetch(u, { headers: { 'x-absys-token': 'b'.repeat(40) } })).status, 401);
  const h = { 'x-absys-token': TOK }, l = (await (await fetch(u, { headers: h })).json()).rueck; assert.equal(l.length, 1); assert.equal(l[0].inhalt, r.xml); assert.equal(l[0].fotos[0].name, foto);
  if (!process.env.PWSH) { assert.equal((await fetch(u, { method: 'POST', headers: h, body: JSON.stringify({ id: l[0].id, ok: true }) })).status, 200); assert.equal((await (await fetch(u, { headers: h })).json()).rueck.length, 0); assert.equal((await db.query('select 1 from storage.objects')).rows.length, 0); return t.diagnostic('Server-Skript nicht geprüft (PWSH nicht gesetzt)'); }
  copyFileSync(new URL('../server/montage-ausgang.ps1', import.meta.url), join(ordner, 'montage-ausgang.ps1')); writeFileSync(join(ordner, 'absys-sync.json'), JSON.stringify({ adresse: basis + '/absys-eingang', schluessel: TOK }));
  mkdirSync(join(ordner, 'Bilder')); writeFileSync(join(ordner, 'Bilder', 'ZTA-A-2026-0001-1.jpg'), 'x');
  const lauf = (...a) => new Promise(ok => execFile(process.env.PWSH, ['-NoProfile', '-File', join(ordner, 'montage-ausgang.ps1'), ...a], { env: { ...process.env, DOTNET_SYSTEM_GLOBALIZATION_INVARIANT: '1', HTTP_PROXY: '', http_proxy: '' } }, (e, o, f) => ok({ code: e?.code || 0, o: o + f })));
  const probe = await lauf('-Test'); assert.equal(probe.code, 0, probe.o); assert.match(probe.o, /1 Rückläufer/); assert.match(probe.o, /Vorhandene Montagefotos: 1 in .*Bilder/); assert.deepEqual(readdirSync(imp), ['Data']);
  assert.match(probe.o, /Fotos nach .*Bilder\s/); const setzeOrdner = o => db.query(`update konfig set wert = $1 where schluessel = 'absys'`, [JSON.stringify({ import_auftrag: imp, foto_ordner: o })]); await setzeOrdner(join(ordner, 'gibtsnicht')); const ohne = await lauf(); assert.equal(ohne.code, 1); assert.match(ohne.o, /Fotoordner nicht erreichbar/); assert.deepEqual(readdirSync(imp), ['Data']);
  const bilder = join(ordner, 'Bilder'), zeile = async d => (await db.query('select * from montage_rueck where datei = $1', [d])).rows[0]; await setzeOrdner('');
  await als(B1, `select montage_entscheiden($1,'manuell','in AbSys eingetragen')`, [hand.id]);
  const echt = await lauf(); assert.equal(echt.code, 0, echt.o); assert.deepEqual(readdirSync(imp).sort(), ['Data', r.datei].sort()); assert.match(echt.o, /von Hand erledigt/); assert.equal((await zeile(gehalten.datei)).status, 'pruefung');
  // Fotos liegen lokal und sind aus der Cloud verschwunden
  assert.equal((await db.query('select 1 from storage.objects')).rows.length, 0); assert.equal((await zeile(r.datei)).fotos_weg, true);
  // Erst wenn AbSys die Datei nach Data verschiebt, gilt sie als eingelesen
  await lauf(); assert.equal((await zeile(r.datei)).eingelesen_am, null); copyFileSync(join(imp, r.datei), join(imp, 'Data', r.datei)); const drei = await lauf(); assert.equal(drei.code, 0, drei.o); assert.ok((await zeile(r.datei)).eingelesen_am); rmSync(join(imp, 'Data', r.datei)); assert.equal(readFileSync(join(imp, r.datei), 'utf8'), r.xml); assert.deepEqual(readFileSync(join(bilder, foto)), FOTO);
  assert.equal((await db.query('select status from montage_rueck where datei = $1', [r.datei])).rows[0].status, 'geschrieben');
  // Aufräumen: Fotos und Save-Dateien der alten App sofort, XML erst nach Bestätigung durch das Büro
  const alt = 'ZTN-A-2026-7777_2026-12-21-15-42-18.XML', aFoto = 'ZTN-A-2026-7777-RWM-1797847376997.jpg', frisch = 'ZTN-A-2026-7777-HK-1797847376998.jpg', doppelt = 'ZTA-A-2026-0001-1.jpg', save = 'Save_' + alt, lege = (n, i = n) => { writeFileSync(join(imp, n), i); utimesSync(join(imp, n), new Date(Date.now() - 9e5), new Date(Date.now() - 9e5)); };
  mkdirSync(join(imp, 'Save Data')); [alt, aFoto, doppelt, save].forEach(n => lege(n)); writeFileSync(join(imp, frisch), 'f');
  const vier = await lauf(); assert.equal(vier.code, 0, vier.o); assert.deepEqual(readdirSync(imp).sort(), ['Data', 'Save Data', alt, frisch, doppelt].sort(), vier.o); assert.equal(readFileSync(join(bilder, aFoto), 'utf8'), aFoto); assert.equal(readFileSync(join(bilder, doppelt), 'utf8'), 'x'); assert.deepEqual(readdirSync(join(imp, 'Save Data')), [save]) ; assert.deepEqual(readdirSync(join(imp, 'Data')), [r.datei]);
  const altListe = () => als(B1, 'select * from montage_alt_liste()'); await assert.rejects(als(M1, 'select * from montage_alt_liste()'), /Nur das Büro/); let [x] = await altListe(); assert.equal(x.datei, alt); assert.equal(x.auftrag_nr, 'A-2026-7777'); assert.equal((await altListe()).length, 1);
  await als(B1, 'select montage_alt_eingelesen($1)', [x.id]); writeFileSync(join(imp, 'Data', alt), 'schon da'); await lauf(); assert.equal(readFileSync(join(imp, 'Data', alt), 'utf8'), 'schon da'); assert.match((await altListe())[0].fehler, /in Data schon/);
  rmSync(join(imp, 'Data', alt)); await lauf(); assert.equal(readFileSync(join(imp, 'Data', alt), 'utf8'), alt); assert.ok(!readdirSync(imp).includes(alt)); assert.equal((await altListe()).length, 0);
  assert.ok(!readdirSync(imp).includes(r.datei)); assert.equal(readFileSync(join(imp, 'Data', r.datei), 'utf8'), r.xml); assert.ok((await zeile(r.datei)).verschoben_am); rmSync(join(imp, 'Data', r.datei));
  // Vorhandene Datei mit anderem Inhalt bleibt unangetastet und wird gemeldet
  await db.exec(`update montage_rueck set status = 'offen', fotos = '{}' where datei = '${r.datei}'`); writeFileSync(join(imp, r.datei), 'fremd'); const zwei = await lauf(); assert.equal(zwei.code, 1); assert.equal(readFileSync(join(imp, r.datei), 'utf8'), 'fremd'); assert.match((await db.query('select fehler from montage_rueck where datei = $1', [r.datei])).rows[0].fehler, /anderem Inhalt/);
});
test('Funkschlüssel: Monteur trägt ein, nur das Büro ändert, Listen zeigen vier Stellen', async () => {
  await db.exec(lies('server/04-funk.sql')); await db.exec(lies('server/04-funk.sql'));
  const A = 'A'.repeat(28) + '1111', B = 'B'.repeat(28) + '2222', C = 'C'.repeat(28) + '3333', setz = (u, l, e = false) => als(u, 'select montage_funk_setzen($1, $2) j', [JSON.stringify(l), e]).then(r => r[0].j), liste = (u, q = '') => als(u, 'select montage_funk_liste($1) j', [q]).then(r => r[0].j), bund = (u, n) => als(u, 'select montage_funk_bund($1) j', [n]).then(r => r[0].j);
  assert.deepEqual(await setz(M1, [{ h: 'QDS', k: A }, { h: 'QDS', k: B }, { h: 'EFE', nr: '12345678', k: B }, { nr: '87654321', k: C }]), { neu: 4, gleich: 0, ersetzt: 0, abweichend: [] });
  assert.deepEqual(await setz(M2, [{ h: 'QDS', k: A.toLowerCase() }, { h: 'EFE', nr: '12345678', k: C }]), { neu: 0, gleich: 1, ersetzt: 0, abweichend: ['12345678'] }); await assert.rejects(setz(M1, [], true), /Nur das Büro/); await assert.rejects(setz(M1, [{ h: 'QDS', k: 'YYYY' }]), /ungültig/); await assert.rejects(setz(M1, [{ k: A }]), /ungültig/);
  assert.equal((await setz(B1, [{ h: 'EFE', nr: '12345678', k: C }], true)).ersetzt, 1);
  for (const u of [M1, B1]) { const l = await liste(u, '345'); assert.deepEqual(l.master.map(x => [x.h, x.ende, x.von]), [['QDS', '1111', 'M Eins'], ['QDS', '2222', 'M Eins']]); assert.deepEqual(l.anzahl, { EFE: 1, '': 1 }); assert.deepEqual(l.geraete.map(x => [x.nr, x.ende, x.von]), [['12345678', '3333', 'Büro']]); assert.doesNotMatch(JSON.stringify(l), /AAAA|BBBB|CCCC/); } assert.equal((await liste(B1, '12')).geraete.length, 0);
  const b = await bund(M2, ['12345678']); assert.deepEqual(b.master.map(x => x.k), [B, A]); assert.deepEqual(b.geraet, [{ h: 'EFE', nr: '12345678', k: C }]);
  for (const s of [`select montage_funk_liste('')`, `select montage_funk_bund('{}')`, `select montage_funk_setzen('[]', false)`]) await assert.rejects(als(X1, s), /freigegeben/); await assert.rejects(als(B1, 'select * from montage_funk_key'), /permission denied/); await assert.rejects(db.transaction(async t => { await t.exec('set local role anon'); await t.query(`select montage_funk_bund('{}')`); }), /permission denied/);
  const id = (await liste(B1)).master[0].id; await assert.rejects(als(M1, 'select montage_funk_weg($1)', [id]), /Nur das Büro/); await als(B1, 'select montage_funk_weg($1)', [id]); await assert.rejects(als(B1, 'select montage_funk_weg($1)', [id]), /nicht mehr da/); assert.equal((await liste(B1)).master.length, 1);
});
test('Nutzergruppen: Büro gibt vor, Freigabe übernimmt Nummern, Gelb wird einmal geklärt', async () => {
  await db.exec(lies('server/05-heizraum.sql')); await db.exec(lies('server/05-heizraum.sql'));
  const A = '999-99-999', setz = (u, id, art, bez = '', nr = '') => als(u, 'select montage_gruppe_setzen($1,$2,$3,$4,$5,$6) i', [id, A, 'Beispielweg 5', art, bez, nr]).then(r => +r[0].i), les = (u, a = [A]) => als(u, 'select montage_gruppen($1) j', [a]).then(r => r[0].j);
  await assert.rejects(setz(M1, null, 'ww'), /Nur das Büro/); const ww = await setz(B1, null, 'ww'), hk = await setz(B1, null, 'hk', 'Vorderhaus', '00500'); await assert.rejects(setz(B1, null, 'ww'), /gibt es schon/); await assert.rejects(setz(B1, null, 'fbh', '', '500'), /schon zu einer anderen/);
  await als(B1, `select montage_heizung_setzen($1,'Beispielweg 5',30,50,'2027-01-01')`, [A]); await assert.rejects(als(M1, `select montage_heizung_setzen($1,'',30,50,null)`, [A]), /Nur das Büro/);
  const m = await les(M1); assert.deepEqual(m.gruppen.map(g => [g.art, g.bez, g.nr]), [['ww', '', ''], ['hk', 'Vorderhaus', '500']]); assert.equal(m.heizung[0].gk_ww, 50); assert.equal(m.anlagen, null); await assert.rejects(les(M1, null), /alle Liegenschaften/); assert.ok((await les(B1, null)).anlagen.some(x => x.a === A && /Beispielweg 5, Musterstadt/.test(x.adr))); await assert.rejects(les(X1), /freigegeben/);
  for (const s of ['select * from montage_gruppe', 'select * from montage_heizung', `select montage_gruppe_merken('a','',null,'ww','','1','')`]) await assert.rejects(als(B1, s), /permission denied/);
  // Unauffällig: Nummern werden sofort übernommen
  const rueck = async (n, liste, pruefung) => { const id = await auftrag(n, '7'), xml = DEMO_AUFTRAG.replace('A-2026-9001', n), erf = { ne: { '0001': { datum: '15.01.2027 09:00', stat: 1, geraete: [] } } }, r = K.erzeugeRuecklauf(xml, erf, { mitaNr: '7', datei: `ZTA-${n}.XML`, jetzt: new Date(2027, 0, 20) }); return (await als(M1, 'select montage_abgeben($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) j', [id, r.datei, r.xml, [], '7', false, null, JSON.stringify(pruefung || []), JSON.stringify({ ...erf, hzr: { anlage: A, adr: 'Beispielweg 5', liste } }), '[]']))[0].j; };
  assert.equal((await rueck('A-2026-1090', [{ key: 'a', nr: '700', alt: '', art: 'ww', bez: '', g: ww }, { key: 'b', nr: '701', alt: '500', art: 'hk', bez: 'Vorderhaus', g: hk }, { key: 'c', nr: '702', art: 'fbh', bez: '', g: null }])).status, 'offen');
  assert.deepEqual((await les(B1)).gruppen.map(g => [g.art, g.nr, g.quelle]), [['ww', '700', 'A-2026-1090'], ['hk', '701', 'A-2026-1090'], ['fbh', '702', 'A-2026-1090']]);
  // Unklar: wartet, nichts wird gemerkt, ein Tipp klärt
  const p = await rueck('A-2026-1091', [{ key: 'a', nr: '800', art: '?', bez: '', g: null }], [{ ne: '', nr: '800', art: 'heizraum', text: 'nicht klar' }, { ne: '', nr: '', art: 'heizraum', text: 'Kein Zugang' }]); assert.equal(p.status, 'pruefung');
  const klaer = (u, nr = '800') => als(u, 'select montage_gruppe_klaeren($1,$2,$3,$4,$5)', [p.id, nr, null, 'hk', 'Hinterhaus']); await assert.rejects(klaer(M1), /Nur das Büro/); await assert.rejects(klaer(B1, '999'), /steht nicht/); await klaer(B1);
  const z = (await db.query('select erf, pruefung, status from montage_rueck where id=$1', [p.id])).rows[0]; assert.equal(z.status, 'pruefung'); assert.deepEqual(z.pruefung.map(x => x.text), ['Kein Zugang']); assert.deepEqual([z.erf.hzr.liste[0].art, z.erf.hzr.liste[0].bez, z.erf.hzr.liste[0].buero], ['hk', 'Hinterhaus', true]);
  await als(B1, 'select montage_entscheiden($1,$2,$3)', [p.id, 'frei', '']); assert.equal((await les(B1)).gruppen.find(g => g.bez === 'Hinterhaus').nr, '800'); await assert.rejects(klaer(B1), /wartet nicht mehr/);
  // Doppelt vergeben oder kaputt: nichts merken, Rückläufer geht trotzdem durch
  assert.equal((await rueck('A-2026-1092', [{ nr: '901', art: 'ww', bez: '' }, { nr: '902', art: 'ww', bez: '' }])).status, 'offen'); assert.equal((await les(B1)).gruppen.find(g => g.art === 'ww').nr, '700'); assert.equal((await rueck('A-2026-1093', [{ nr: '903', art: 'son', bez: 'x', g: 'kaputt' }])).status, 'offen');
  await als(B1, 'select montage_gruppe_weg($1)', [ww]); await assert.rejects(als(M1, 'select montage_gruppe_weg($1)', [hk]), /Nur das Büro/);
});
test('Schätzzähler: Liste nach der Freigabe, nur das Büro hakt ab', async () => {
  await db.exec(lies('server/06-ohne-zaehler.sql')); await db.exec(lies('server/06-ohne-zaehler.sql')); const n = 'A-2026-1095', id = await auftrag(n, '7'), xml = DEMO_AUFTRAG.replace('A-2026-9001', n), o = nr => ({ uid: 'u' + nr, nr, typ: '300', raum: 'BA', grund: 'Kein Platz', nach: 'ja', fotos: [], ok: true });
  const erf = { ne: { '0001': { datum: '15.01.2027 09:00', stat: 1, geraete: [], ohne: [o('S0001Z01'), o('S0001Z02')] }, '0002': { datum: '15.01.2027 09:00', stat: 1, geraete: [] } } }, r = K.erzeugeRuecklauf(xml, erf, { mitaNr: '7', datei: `ZTA-${n}.XML`, jetzt: new Date(2027, 0, 20) });
  const j = (await als(M1, 'select montage_abgeben($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) j', [id, r.datei, r.xml, [], '7', false, null, JSON.stringify(K.pruefeAuftrag(K.leseAuftrag(xml), erf)), JSON.stringify(erf), '[]']))[0].j; assert.equal(j.status, 'pruefung');
  const liste = async (u = B1) => (await als(u, 'select montage_ohne_liste() j'))[0].j.filter(x => x.auftrag === n), haken = (u, nr, da) => als(u, 'select montage_ohne_angelegt($1,$2,$3,$4)', [j.id, '0001', nr, da]);
  assert.equal((await liste()).length, 0); await assert.rejects(haken(B1, 'S0001Z01', true), /nicht mehr in der Liste/); await als(B1, 'select montage_entscheiden($1,$2,$3)', [j.id, 'frei', '']);
  let l = await liste(); assert.deepEqual(l.map(x => [x.ne, x.o.nr, x.angelegt, x.da, x.a]), [['0001', 'S0001Z01', null, false, '999-99-999'], ['0001', 'S0001Z02', null, false, '999-99-999']]); assert.match(l[0].adr, /Beispielweg 5, Musterstadt/); assert.equal(l[0].o.uid, undefined);
  await assert.rejects(liste(M1), /Nur das Büro/); await assert.rejects(haken(M1, 'S0001Z01', true), /Nur das Büro/); await assert.rejects(haken(B1, 'S0009Z01', true), /nicht mehr/); await haken(B1, 'S0001Z01', true); l = await liste(); assert.deepEqual(l.map(x => [x.o.nr, !!x.angelegt]), [['S0001Z02', false], ['S0001Z01', true]]); await haken(B1, 'S0001Z01', false); assert.ok((await liste()).every(x => !x.angelegt));
  const z = (await db.query('select erf, status from montage_rueck where id=$1', [j.id])).rows[0]; assert.deepEqual(z.erf, erf); assert.equal(z.status, 'offen');
});
test('Heizkörper-Bibliothek lernt aus Rückläufern und Bewertungen', async () => {
  await db.exec(lies('server/02-heizkoerper.sql')); await db.exec(lies('server/02-heizkoerper.sql'));
  const hkm = '<AA_HKM ID="1"><HKM_GRP>1</HKM_GRP><HKM_ART>PKKPC</HKM_ART><HKM_LANG>1000</HKM_LANG><HKM_HOCH>600</HKM_HOCH><HKM_TIEF>100</HKM_TIEF><HKM_FDG>33</HKM_FDG><HKM_FM>F1=1;</HKM_FM></AA_HKM>', neu = (r, x) => db.query('insert into xml_eingang (datei, richtung, auftrag_nr, inhalt) values ($1,$1,$2,$3) returning id', [r, 'A-2026-5001', x]);
  await neu('import', `<?xml version="1.0" encoding="UTF-8"?><A><AA_METER>${hkm}</AA_METER><AA_NEW_METER>${hkm}</AA_NEW_METER></A>`); await neu('import', '<A><AA_HKM>kaputt');
  await neu('export', '<A><AA_METER><NR>4711</NR><HERSTZ>HKV X</HERSTZ><HKB_T>TB01=1;TB02=PKKPC;TB03=1000;TB04=600;TB05=100;TB06=33;TB07=Vogel &amp; Noot;TB08=Modell;TB09=77;TB10=1.3400;TB12=2255;</HKB_T></AA_METER><AA_METER><NR>4712</NR><HERSTZ>HKV X</HERSTZ><HKB_T>TB01=1;TB02=PKKPC;TB03=1000;TB04=600;TB05=100;TB06=33;TB07=Vogel &amp; Noot;TB08=Modell;TB09=77;TB10=1.3400;TB12=2255;TB14=2;</HKB_T></AA_METER></A>');
  const [{ j }] = await als(M1, 'select montage_heizkoerper() j'), [{ j: k }] = await als(M1, 'select montage_heizkoerper() j'), bib = K.baueBibliothek(j);
  assert.deepEqual(j.mass.find(x => x[1] === 'PKKPC'), ['1', 'PKKPC', '600', '100', '33', '', '', 'F1=1;', '', '', 2]); assert.deepEqual(j, k); assert.doesNotMatch(JSON.stringify(j), /4711|A-2026/);
  const b = bib.find(x => x.art === 'PKKPC' && x.g === '33.3'); assert.equal(b.n, 2); assert.equal(b.wert, 'Vogel & Noot Modell'); assert.equal((await db.query(`select count(*)::int n from montage_hk_gelesen where fehler is not null`)).rows[0].n, 1); assert.equal(+(await db.query('select faktor from montage_hk_wert')).rows[0].faktor, 1.34);
  await assert.rejects(als(X1, 'select montage_heizkoerper()'), /Berechtigung/); await assert.rejects(als(M1, 'select * from montage_hk_mass'), /permission denied/); await assert.rejects(als(M1, 'select montage_hk_lernen()'), /permission denied/);
});
