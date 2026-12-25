// Prüft SQL, Edge Function und (falls PWSH gesetzt ist) das Server-Skript in einer lokalen Datenbank
import test from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http'; import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, readdirSync, copyFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { execFile } from 'node:child_process'; import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite'; import { transform } from 'esbuild';
import * as K from '../src/kern.js'; import { DEMO_AUFTRAG } from '../src/demo.js';
const lies = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const M1 = '00000000-0000-0000-0000-000000000001', B1 = '00000000-0000-0000-0000-000000000002', X1 = '00000000-0000-0000-0000-000000000003', M2 = '00000000-0000-0000-0000-000000000004', TOK = 'a'.repeat(40);
const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create schema auth; create schema storage; grant usage on schema auth, storage, public to authenticated, anon;
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
 create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
 create table storage.objects (id serial, bucket_id text, name text); alter table storage.objects enable row level security; grant all on storage.objects to authenticated; grant usage on sequence storage.objects_id_seq to authenticated;
 create table benutzer (user_id uuid, email text, name text, rolle text, ressource_id text, freigegeben boolean);
 create table ressource (id uuid primary key default gen_random_uuid(), name text, absys_nr text, aktiv boolean default true);
 create table konfig (schluessel text primary key, wert text);
 create table xml_eingang (id bigint generated always as identity primary key, datei text, richtung text, bereich text default 'auftrag', monteur_nr text, auftrag_nr text, datei_datum timestamptz, inhalt text, eingang_am timestamptz default now());
 create function tp_betrieb() returns boolean language sql stable security definer as $$ select exists(select 1 from benutzer where user_id = auth.uid() and freigegeben and rolle in ('verwalter','buero','monteur')) $$;
 create function tp_ist_buero() returns boolean language sql stable security definer as $$ select exists(select 1 from benutzer where user_id = auth.uid() and freigegeben and rolle in ('verwalter','buero')) $$;
 insert into ressource (id, name, absys_nr) values ('${M1}', 'M Eins', '7'), ('${M2}', 'M Zwei', '8');
 insert into benutzer values ('${M1}', 'a@x', 'M Eins', 'monteur', '${M1}', true), ('${B1}', 'b@x', 'Büro', 'buero', null, true), ('${X1}', 'c@x', 'Neu', 'monteur', '${M1}', false), ('${M2}', 'd@x', 'M Zwei', 'monteur', '${M2}', true);`);
await db.exec(lies('server/01-montage.sql')); await db.exec(lies('server/01-montage.sql'));
const auftrag = (nr, m, am = '2027-01-10') => db.query('insert into xml_eingang (datei, richtung, monteur_nr, auftrag_nr, datei_datum, inhalt) values ($1,$2,$3,$4,$5,$6) returning id', [`ZTA-${nr}.XML`, 'export', m, nr, am, DEMO_AUFTRAG.replace('A-2026-9001', nr)]).then(r => r.rows[0].id);
const als = async (uid, sql, p = []) => db.transaction(async t => { await t.query(`select set_config('test.uid', $1, true)`, [uid]); await t.exec('set local role authenticated'); return (await t.query(sql, p)).rows; });
const liste = (uid, nr) => als(uid, 'select * from montage_auftraege($1)', [nr]);
const gib = (uid, a, id, o = {}) => { const xml = DEMO_AUFTRAG.replace('A-2026-9001', a), teil = !!o.teil, erf = { ne: { '0001': { datum: '15.01.2027 09:00', stat: 1, geraete: [] } } }, r = K.erzeugeRuecklauf(xml, erf, { mitaNr: '7', jetzt: o.jetzt || new Date(2027, 0, 15, 10, 0, 0), datei: `ZTA-${a}.XML`, teil }); return als(uid, 'select montage_abgeben($1,$2,$3,$4,$5,$6,$7) id', [id, o.datei || r.datei, o.xml || r.xml, o.fotos || [], o.nr || '7', teil, teil ? K.restAuftrag(xml, erf).xml : null]).then(x => ({ id: x[0].id, ...r })); };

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
test('Edge Function und Server-Skript legen XML und Fotos ab', async t => {
  await db.exec(`update montage_rueck set status = 'geschrieben'`);
  const id = await auftrag('A-2026-1030', '7'), jetzt = new Date(2027, 0, 17, 9, 0, 0), foto = 'ZTA-A-2026-1030-1700000000000.jpg', name = `ZTA-A-2026-1030_${K.dateistempel(jetzt)}`;
  await als(M1, `insert into storage.objects (bucket_id, name) values ('montage-fotos', $1)`, [name + '/' + foto]); const r = await gib(M1, 'A-2026-1030', id, { jetzt, fotos: [foto] });
  const ordner = mkdtempSync(join(tmpdir(), 'montage-')), imp = join(ordner, 'Import', 'Auftrag'); mkdirSync(join(imp, 'Data'), { recursive: true });
  await db.query(`insert into konfig values ('absys_token_sha256', $1), ('absys', $2)`, [createHash('sha256').update(TOK).digest('hex'), JSON.stringify({ import_auftrag: imp })]);
  const FOTO = Buffer.from([255, 216, 255, 0, 13, 10, 1]); let basis = '', fn;
  // Kleiner Ersatz für den Supabase-Client auf der lokalen Datenbank
  const abfrage = tab => { const w = [], p = []; let art = 'select *', set = '', ende = ''; const q = { select: s => (art = 'select ' + s, q), update: o => { set = Object.entries(o).map(([k, v]) => (p.push(v), `${k} = $${p.length}`)).join(', '); return q; }, eq: (k, v) => (p.push(v), w.push(`${k} = $${p.length}`), q), in: (k, v) => (p.push(v), w.push(`${k} = any($${p.length})`), q), order: k => (ende += ' order by ' + k, q), limit: n => (ende += ' limit ' + n, q), then: (ok, no) => db.query((set ? `update ${tab} set ${set}` : `${art} from ${tab}`) + (w.length ? ' where ' + w.join(' and ') : '') + ende, p).then(x => ({ data: x.rows, error: null }), e => ({ data: null, error: e })).then(ok, no) }; return q; };
  const js = (await transform(lies('server/montage-ausgang/index.ts').replace(/^import .*$/m, ''), { loader: 'ts' })).code;
  new Function('createClient', 'Deno', js)(() => ({ from: abfrage, storage: { from: () => ({ createSignedUrls: async l => ({ data: l.map(x => ({ signedUrl: basis + '/foto/' + x })) }) }) } }), { env: { get: () => 'x' }, serve: f => { fn = f; } });
  const srv = http.createServer(async (q, a) => { if (q.url.startsWith('/foto/')) return a.end(FOTO); const b = []; for await (const c of q) b.push(c); const w = await fn(new Request(basis + q.url, { method: q.method, headers: q.headers, body: b.length ? Buffer.concat(b) : undefined })); a.writeHead(w.status, Object.fromEntries(w.headers)); a.end(Buffer.from(await w.arrayBuffer())); }).listen(0); basis = 'http://127.0.0.1:' + srv.address().port; t.after(() => { srv.closeAllConnections(); srv.close(); });
  const u = basis + '/montage-ausgang'; assert.equal((await fetch(u)).status, 401); assert.equal((await fetch(u, { headers: { 'x-absys-token': 'b'.repeat(40) } })).status, 401);
  const h = { 'x-absys-token': TOK }, l = (await (await fetch(u, { headers: h })).json()).rueck; assert.equal(l.length, 1); assert.equal(l[0].inhalt, r.xml); assert.equal(l[0].fotos[0].name, foto);
  if (!process.env.PWSH) { assert.equal((await fetch(u, { method: 'POST', headers: h, body: JSON.stringify({ id: l[0].id, ok: true }) })).status, 200); assert.equal((await (await fetch(u, { headers: h })).json()).rueck.length, 0); return t.diagnostic('Server-Skript nicht geprüft (PWSH nicht gesetzt)'); }
  copyFileSync(new URL('../server/montage-ausgang.ps1', import.meta.url), join(ordner, 'montage-ausgang.ps1')); writeFileSync(join(ordner, 'absys-sync.json'), JSON.stringify({ adresse: basis + '/absys-eingang', schluessel: TOK }));
  mkdirSync(join(ordner, 'Bilder')); writeFileSync(join(ordner, 'Bilder', 'ZTA-A-2026-0001-1.jpg'), 'x');
  const lauf = (...a) => new Promise(ok => execFile(process.env.PWSH, ['-NoProfile', '-File', join(ordner, 'montage-ausgang.ps1'), ...a], { env: { ...process.env, DOTNET_SYSTEM_GLOBALIZATION_INVARIANT: '1', HTTP_PROXY: '', http_proxy: '' } }, (e, o, f) => ok({ code: e?.code || 0, o: o + f })));
  const probe = await lauf('-Test'); assert.equal(probe.code, 0, probe.o); assert.match(probe.o, /1 Rückläufer/); assert.match(probe.o, /Vorhandene Montagefotos: 1 in .*Bilder/); assert.deepEqual(readdirSync(imp), ['Data']);
  const echt = await lauf(); assert.equal(echt.code, 0, echt.o); assert.deepEqual(readdirSync(imp).sort(), ['Data', foto, r.datei].sort()); assert.equal(readFileSync(join(imp, r.datei), 'utf8'), r.xml); assert.deepEqual(readFileSync(join(imp, foto)), FOTO);
  assert.equal((await db.query('select status from montage_rueck where datei = $1', [r.datei])).rows[0].status, 'geschrieben');
  // Vorhandene Datei mit anderem Inhalt bleibt unangetastet und wird gemeldet
  await db.exec(`update montage_rueck set status = 'offen' where datei = '${r.datei}'`); writeFileSync(join(imp, r.datei), 'fremd'); const zwei = await lauf(); assert.equal(zwei.code, 1); assert.equal(readFileSync(join(imp, r.datei), 'utf8'), 'fremd'); assert.match((await db.query('select fehler from montage_rueck where datei = $1', [r.datei])).rows[0].fehler, /anderem Inhalt/);
});
