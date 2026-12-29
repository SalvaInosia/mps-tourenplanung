// Nachtermin: offene Geräte, Aufteilung der Eingaben, freie Zeiten und die Buchung in der Datenbank
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import * as K from '../src/kern.js'; import * as T from '../src/termin.js'; import { DEMO_AUFTRAG } from '../src/demo.js';
const A = K.leseAuftrag(DEMO_AUFTRAG, 'ZTA-A-2026-9001.XML'), n1 = A.ne.find(n => n.geraete.length > 1), D = '15.01.2027 09:00';
const ok = (g, status, mehr = {}) => ({ art: 'bestand', id: g.id, status, ok: true, fotos: [], ...mehr });

test('Offene Geräte und Aufteilung', () => {
  const alle = n1.geraete.filter(g => !+g.STATUS), erf = { memo: 'm', gtw: [], ne: { [n1.id]: { datum: D, stat: 1, name: 'N', lage: 'EG', geraete: alle.map((g, i) => ok(g, i ? '4' : '5', i ? {} : { warum: 'Anderer Grund', memo: 'Kappe fest' })) } } };
  const st = K.offeneStellen(A, erf), t = st.find(s => s.ne === n1.id); assert.equal(t.art, 'teil'); assert.deepEqual(t.geraete.map(g => [g.id, g.grund]), [[alle[0].id, 'Anderer Grund: Kappe fest']]);
  assert.ok(st.filter(s => s.ne !== n1.id).every(s => s.art === 'offen'));
  const q = K.teileFuerNachtermin(A, erf, st.map(s => s.ne)); assert.equal(q.jetzt.ne[n1.id].geraete.length, alle.length - 1); assert.deepEqual(q.zurueck, { [n1.id]: [alle[0].id] }); assert.equal(erf.ne[n1.id].geraete.length, alle.length, 'Original bleibt');
  const rest = K.leseAuftrag(K.restAuftrag(DEMO_AUFTRAG, q.jetzt, q.zurueck).xml, 'x.XML'); assert.equal(rest.ne.length, A.ne.length); assert.deepEqual(rest.ne.find(n => n.id === n1.id).geraete.map(g => g.id), [alle[0].id]);
  // Nicht ausgewählt: geht wie bisher als „nicht möglich“ mit
  assert.equal(K.teileFuerNachtermin(A, erf, []).jetzt.ne[n1.id].geraete.length, alle.length);
  // Alles nicht möglich: nichts zu melden, Nutzeinheit bleibt ganz offen
  const e5 = { ne: { [n1.id]: { datum: D, stat: 1, geraete: alle.map(g => ok(g, '5')) } } }, q5 = K.teileFuerNachtermin(A, e5, [n1.id]); assert.deepEqual([q5.jetzt.ne, q5.zurueck], [{}, {}]);
  // Niemand da: Besuch bleibt im Rest vermerkt
  const e2 = { ne: { [n1.id]: { datum: D, stat: 2, code: 'N001', memo: '', tm: [{ date: D, code: 'N001', memo: '' }], geraete: [] } } }, q2 = K.teileFuerNachtermin(A, e2, [n1.id]); assert.equal(q2.rest.ne[n1.id].tm[0].date, D); assert.equal(q2.rest.ne[n1.id].stat, 0); assert.equal(q2.jetzt.ne[n1.id], undefined);
  assert.equal(K.teileFuerNachtermin(A, e2, []).jetzt.ne[n1.id].stat, 2);
});
const lage = (mehr = {}) => ({ heute: '2026-12-29', bis: '2027-01-20', ich: 'i', grundzeit: 10, freifahrt: 30, richtzeit: { wasserzaehler: 7.5 }, ausnahmen: [], sperr: [{ r: '', d: '2026-12-31', grund: 'Betriebsferien' }, { r: 'k', d: '2027-01-08', grund: 'Urlaub' }], touren: [],
  leute: [{ id: 'i', name: 'Ich', intern: true, von: '08:00:00', bis: '16:00:00', pause: 30, heim: 40 }, { id: 'k', name: 'K', intern: false, von: '08:00', bis: '16:00', pause: 0, heim: 10, woche: { 1: { von: '07:00', bis: '12:00', pause: 0 } } }], ...mehr });
const s = (von, bis, weg = 15) => ({ von, bis, dauer: 60, weg, ort: 'Weg 1' }), z = l => l.map(o => T.uhr(o.von) + '-' + T.uhr(o.bis));
test('Freie Zeiten', () => {
  assert.equal(T.dauer(lage(), ['300', '400', '400']), 45); assert.equal(T.dauer(lage(), ['300']), 30);
  assert.deepEqual(z(T.freieZeiten(lage(), 'i', '2027-01-07', 45)), ['08:15-09:00', '15:00-15:45']);
  const l = lage({ touren: [{ r: 'i', d: '2027-01-07', stopps: [s('08:00', '10:00'), s('11:30', '16:00')] }, { r: 'i', d: '2027-01-11', vorschlag: true, stopps: [] }, { r: 'i', d: '2027-01-12', stopps: [{ von: null, dauer: 60, weg: 5 }] }] });
  assert.deepEqual(z(T.freieZeiten(l, 'i', '2027-01-07', 45)), ['10:15-11:00']); assert.deepEqual(T.freieZeiten(l, 'i', '2027-01-07', 75), []);
  assert.deepEqual(T.freieZeiten(l, 'i', '2027-01-11', 30), [], 'Tourvorschlag'); assert.deepEqual(T.freieZeiten(l, 'i', '2027-01-12', 30), [], 'Stopp ohne Uhrzeit');
  for (const d of ['2026-12-31', '2027-01-01', '2027-01-06', '2027-01-09', '2027-03-26', '2027-05-27']) assert.deepEqual(T.freieZeiten(l, 'i', d, 30), [], d);
  assert.deepEqual(z(T.freieZeiten(l, 'k', '2027-01-04', 60, 'vm')), ['07:15-08:15', '10:45-11:45']); assert.deepEqual(T.freieZeiten(l, 'k', '2027-01-08', 30), []);
  assert.deepEqual(z(T.freieZeiten(lage({ ausnahmen: [{ r: 'i', d: '2027-01-09', von: '09:00', bis: '10:30', pause: 0 }] }), 'i', '2027-01-09', 45)), ['09:15-10:00']);
  const voll = T.suche(lage({ touren: [{ r: 'i', d: '2027-01-04', stopps: [s('08:00', '16:00')] }] }), '2027-01-04', 45, 'egal'); assert.deepEqual([voll.eigen.length, voll.naechste.map(o => o.d)[0], voll.andere[0].wer], [0, '2027-01-05', 'k']);
});

test('Buchung, Tour und Rückmeldung in der Datenbank', async () => {
  const lies = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8'), M = '00000000-0000-0000-0000-000000000001', B = '00000000-0000-0000-0000-000000000002', M2 = '00000000-0000-0000-0000-000000000004', db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth; create schema storage; grant usage on schema auth, storage, public to authenticated, anon;
   create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
   create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]); create table storage.objects (id serial, bucket_id text, name text, created_at timestamptz default now());
   create table benutzer (user_id uuid, email text, name text, rolle text, ressource_id text, freigegeben boolean); create table konfig (schluessel text primary key, wert text);
   create table ressource (id uuid primary key default gen_random_uuid(), name text, absys_nr text, aktiv boolean default true, typ text default 'intern', faehigkeit text default 'monteur', start_lat float8, start_lon float8, start_adresse text, tag_start time default '08:00', tag_ende time default '16:00', pause_min int default 30, wochenzeiten jsonb, austritt date, sort_nr int);
   create table xml_eingang (id bigint generated always as identity primary key, datei text, richtung text, bereich text default 'auftrag', monteur_nr text, auftrag_nr text, datei_datum timestamptz, inhalt text, eingang_am timestamptz default now());
   create table objekt (id uuid primary key default gen_random_uuid(), ls_nr text, ls_alias text[], lat float8, lon float8, plz text, strasse text, zusatzzeit_min int);
   create table vertrag (vertragsnr text primary key, objekt_id uuid, einbau_status text, leistung text, absys_nr text, nachtermin_grund text);
   create table tour (id uuid primary key default gen_random_uuid(), datum date, ressource_id uuid, status text default 'vorschlag', unique (datum, ressource_id));
   create table tour_stopp (id uuid primary key default gen_random_uuid(), tour_id uuid references tour(id), objekt_id uuid, vertragsnr text references vertrag(vertragsnr), vertraege text[], reihenfolge int, fahrzeit_min int, dauer_min int, teilmenge boolean, notiz text, zeit_von text, zeit_bis text, quelle text, ergebnis text, ergebnis_notiz text, ist_min int);
   create table ressource_tag (ressource_id text, datum date, frei boolean, von text, bis text, pause_min int); create table sperrtag (datum date, ressource_id text, grund text); create table einstellung (schluessel text, wert numeric); create table geraetetyp (code text, richtzeit_min numeric);
   create function nema_fahrzeit(a float8, b float8, c text, d float8, e float8, f text, g date) returns int language sql stable as $$ select 12 $$;
   create function nema_tour_ordnen(p uuid) returns void language sql as $$ update tour_stopp s set reihenfolge = x.n from (select id, row_number() over (order by zeit_von, reihenfolge) n from tour_stopp where tour_id = p) x where x.id = s.id $$;
   create function tp_betrieb() returns boolean language sql stable security definer as $$ select exists(select 1 from benutzer where user_id = auth.uid() and freigegeben) $$;
   create function tp_ist_buero() returns boolean language sql stable security definer as $$ select exists(select 1 from benutzer where user_id = auth.uid() and freigegeben and rolle = 'buero') $$;
   insert into ressource (id, name, absys_nr) values ('${M}', 'M Eins', '7'), ('${M2}', 'M Zwei', '8'); insert into geraetetyp values ('wasserzaehler', 7.5);
   insert into benutzer values ('${M}', 'a', 'M Eins', 'monteur', '${M}', true), ('${B}', 'b', 'Büro', 'buero', null, true), ('${M2}', 'd', 'M Zwei', 'monteur', '${M2}', true);`);
  for (const f of ['01-montage', '03-sicherung', '07-nachtermin', '07-nachtermin']) await db.exec(lies(`server/${f}.sql`));
  const als = (uid, sql, p = []) => db.transaction(async t => { await t.query(`select set_config('test.uid', $1, true)`, [uid]); await t.exec('set local role authenticated'); return (await t.query(sql, p)).rows; });
  const heute = (await db.query(`select ((now() at time zone 'Europe/Berlin')::date)::text d`)).rows[0].d, plus = n => new Date(Date.parse(heute) + n * 864e5).toISOString().slice(0, 10), eins = async (q, p) => (await db.query(q, p)).rows[0];
  const NR = 'A-2026-9001', anlage = A.anlage.AL_ANLAGE_NR, neu = async (nr, vn, absys = nr) => { const an = anlage + '-' + vn, xml = DEMO_AUFTRAG.replaceAll(NR, nr).replace(`<AL_ANLAGE_NR>${anlage}<`, `<AL_ANLAGE_NR>${an}<`), o = (await eins(`insert into objekt (ls_nr, strasse, plz) values ($1, 'Weg', '1') returning id`, [an])).id; await db.query(`insert into vertrag values ($1, $2, 'geplant', 'montage', $3)`, [vn, o, absys]); const id = (await eins(`insert into xml_eingang (datei, richtung, monteur_nr, auftrag_nr, inhalt, datei_datum) values ($1, 'export', '7', $2, $3, now()) returning id`, ['ZTA-' + nr + '.XML', nr, xml])).id; return { o, id, xml }; };
  const stopp = async (d, o, vn, von = '08:00', bis = '10:00', status = 'bestaetigt', r = M) => { const t = (await eins(`insert into tour (datum, ressource_id, status) values ($1, $2, $3) on conflict (datum, ressource_id) do update set status = excluded.status returning id`, [d, r, status])).id; return (await eins(`insert into tour_stopp (tour_id, objekt_id, vertragsnr, reihenfolge, dauer_min, zeit_von, zeit_bis) values ($1, $2, $3, 1, 120, $4, $5) returning id`, [t, o, vn, von, bis])).id; };
  const key = i => `11111111-1111-1111-1111-${String(i).padStart(12, '0')}`, offen = JSON.stringify([{ ne: '0002', was: 'Kaltwasserzähler, Bad', grund: 'Niemand angetroffen', nt: true }]);
  const buche = async (id, i, d, von, bis, o = {}) => (await als(o.uid || M, `select montage_nachtermin_buchen($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) j`, [o.nr || '7', id, key(i), d ? o.r || M : null, d, von, bis, offen, ['0002'], 'Schlüssel', 'Messpilot: 1 von 5']))[0].j;
  const a = await neu('A-2026-3001', 'V1'), s0 = await stopp(heute, a.o, 'V1'), and = await neu('A-2026-3002', 'V2'); await stopp(plus(3), and.o, 'V2'); await stopp(plus(4), and.o, 'V2', '08:00', '09:00', 'vorschlag');
  const l = (await als(M, 'select montage_termin_lage($1, $2) j', ['7', a.id]))[0].j; assert.deepEqual([l.ok, l.ich, l.leute.length, l.touren.length, l.touren[0].stopps[0].weg], [true, M, 2, 2, 12]); assert.ok(Array.isArray(T.freieZeiten(l, M, plus(3), 45)));
  await assert.rejects(als(M2, 'select montage_termin_lage($1, $2) j', ['7', a.id]), /AbSys-Nummer/); assert.ok(await assert.rejects(als(M2, 'select montage_termin_lage($1, $2) j', ['8', a.id]), /nicht vorhanden/) === undefined);
  await assert.rejects(als(M, 'select * from montage_nachtermin'), /permission denied/); await assert.rejects(als(M, `select montage_nt_stopp('${s0}', '{V1}', 'erledigt', '')`), /permission denied/);
  await assert.rejects(buche(a.id, 1, plus(3), '09:30', '10:15'), /belegt/); await assert.rejects(buche(a.id, 1, plus(4), '10:00', '10:45'), /plant das Büro/); await db.query('insert into sperrtag values ($1, null, $2)', [plus(5), 'Ferien']); await assert.rejects(buche(a.id, 1, plus(5), '10:00', '10:45'), /gesperrt/); await assert.rejects(buche(a.id, 1, heute, '10:00', '10:45'), /nächsten Wochen/);
  assert.equal((await eins('select ergebnis from tour_stopp where id = $1', [s0])).ergebnis, null, 'Abgelehnte Buchung ändert nichts');
  const r = await buche(a.id, 1, plus(3), '10:15', '11:00'); assert.equal(r.status, 'fest'); assert.equal((await buche(a.id, 1, plus(3), '10:15', '11:00')).id, r.id, 'Wiederholung bucht nicht doppelt');
  assert.deepEqual(await eins('select s.ergebnis, t.status from tour_stopp s join tour t on t.id = s.tour_id where s.id = $1', [s0]), { ergebnis: 'verschoben', status: 'erledigt' });
  const st = await eins(`select s.*, t.datum::text d from tour_stopp s join tour t on t.id = s.tour_id where s.quelle = 'montage'`); assert.deepEqual([st.d, st.zeit_von, st.reihenfolge, st.dauer_min, st.fahrzeit_min, st.vertragsnr], [plus(3), '10:15', 2, 45, 12, 'V1']); assert.match(st.notiz, /Mitbringen: Schlüssel\. Offen: NE 0002 Kaltwasserzähler, Bad \(Niemand angetroffen\)/);
  assert.equal((await eins(`select einbau_status e from vertrag where vertragsnr = 'V1'`)).e, 'geplant');
  let m = (await als(M, 'select montage_nachtermine($1) j', ['7']))[0].j; assert.deepEqual([m.length, m[0].status, m[0].tag], [1, 'fest', plus(3)]); await assert.rejects(als(M, 'select montage_nachtermine(null)'), /Nur das Büro/);
  // Büro verschiebt in der Tourenplanung: der Monteur sieht die neue Zeit
  await db.query(`update tour_stopp set zeit_von = '13:00', zeit_bis = '13:45' where id = $1`, [st.id]); m = (await als(M, 'select montage_nachtermine($1) j', ['7']))[0].j; assert.equal(m[0].von, '13:00');
  // Umbuchen: alter Termin wird frei. Fremde Tour ist nur eine Anfrage
  const r2 = await buche(a.id, 2, plus(6), '09:00', '09:45', { r: M2 }); assert.equal(r2.status, 'angefragt'); assert.equal((await eins(`select count(*)::int n from tour_stopp where quelle = 'montage'`)).n, 0);
  await assert.rejects(als(M, 'select montage_nachtermin_entscheiden($1, $2)', [r2.id, 'bestaetigen']), /Nur das Büro/); await als(B, 'select montage_nachtermin_entscheiden($1, $2)', [r2.id, 'bestaetigen']);
  assert.equal((await eins(`select t.ressource_id r from tour_stopp s join tour t on t.id = s.tour_id where s.quelle = 'montage'`)).r, M2); m = (await als(B, 'select montage_nachtermine(null) j'))[0].j; assert.equal(m[0].wer, 'M Zwei'); assert.ok(m[0].gesehen);
  // Ohne Termin: Büro plant, Auftrag steht wieder auf offen
  const b = await neu('A-2026-3003', 'V3'), s3 = await stopp(plus(-1), b.o, 'V3'); const r3 = await buche(b.id, 3, null, null, null); assert.equal(r3.status, 'angefragt'); assert.deepEqual(await eins(`select v.einbau_status e, s.ergebnis g from vertrag v, tour_stopp s where v.vertragsnr = 'V3' and s.id = $1`, [s3]), { e: 'offen', g: 'verschoben' });
  await assert.rejects(als(B, 'select montage_nachtermin_entscheiden($1, $2)', [r3.id, 'bestaetigen']), /keinen Termin/); await als(B, 'select montage_nachtermin_entscheiden($1, $2)', [r3.id, 'geplant']);
  // Stopp von Hand verschoben und Auftrag ohne AbSys-Nummer: der einzige offene Auftrag am Haus gilt, bei zweien keiner
  const h = await neu('A-2026-3006', 'V6', null), la = async () => (await als(M, 'select montage_termin_lage($1, $2) j', ['7', h.id]))[0].j; assert.equal((await la()).ok, true); assert.equal((await buche(h.id, 5, plus(9), '09:00', '10:00')).status, 'fest');
  await db.query(`insert into vertrag values ('V7', $1, 'offen', 'montage', null)`, [h.o]); const h2 = (await eins(`insert into xml_eingang (datei, richtung, monteur_nr, auftrag_nr, inhalt) values ('ZTA-A-2026-3007.XML', 'export', '7', 'A-2026-3007', $1) returning id`, [h.xml])).id; assert.equal((await als(M, 'select montage_termin_lage($1, $2) j', ['7', h2]))[0].j.ok, false);
  // Zwei offene Aufträge am Haus, aber nur einer davon war die eigene, von Hand verschobene Tour: dieser gilt
  const s7 = await stopp(plus(-4), h.o, 'V7'); await db.query(`update tour_stopp set ergebnis = 'verschoben' where id = $1`, [s7]); assert.equal((await eins(`select vertragsnr v from montage_nt_bezug($1, '7')`, [h2])).v, 'V7'); assert.equal((await als(M, 'select montage_termin_lage($1, $2) j', ['7', h2]))[0].j.ok, true);
  // Unbekannte Liegenschaft: Meldung geht trotzdem, ohne die Tour anzufassen
  const u = (await eins(`insert into xml_eingang (datei, richtung, monteur_nr, auftrag_nr, inhalt) values ('ZTA-u.XML', 'export', '7', 'A-2026-3009', $1) returning id`, [DEMO_AUFTRAG])).id; assert.equal((await als(M, 'select montage_termin_lage($1, $2) j', ['7', u]))[0].j.ok, false); assert.equal((await buche(u, 4, plus(8), '09:00', '10:00')).status, 'angefragt');
  // Letzter Rückläufer: alles erledigt schließt den Stopp, sonst „verschoben“
  let sek = 0; const gib = (o, nr, erf, teil = false) => { const x = K.erzeugeRuecklauf(o.xml, erf, { mitaNr: '7', jetzt: new Date(Date.now() + 1000 * sek++), datei: `ZTA-${nr}.XML`, teil }); return als(M, `select montage_abgeben($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, [o.id, x.datei, x.xml, [], '7', teil, teil ? K.restAuftrag(o.xml, erf).xml : null, '[]', JSON.stringify(erf), '[]']); };
  const voll = Object.fromEntries(A.ne.map(n => [n.id, { datum: D, stat: 1, geraete: [] }])), c = await neu('A-2026-3004', 'V4'), s4 = await stopp(plus(-2), c.o, 'V4'), e = await neu('A-2026-3005', 'V5'), s5 = await stopp(plus(-3), e.o, 'V5'), erg = async x => (await eins('select ergebnis g from tour_stopp where id = $1', [x])).g;
  await gib(c, 'A-2026-3004', { ne: { [n1.id]: voll[n1.id] } }, true); assert.equal(await erg(s4), null, 'Teil lässt den Stopp offen'); await gib(c, 'A-2026-3004', { ne: voll }); assert.equal(await erg(s4), 'erledigt'); assert.equal((await eins(`select einbau_status e from vertrag where vertragsnr = 'V4'`)).e, 'montiert');
  await gib(e, 'A-2026-3005', { ne: { [n1.id]: voll[n1.id] } }); assert.equal(await erg(s5), 'verschoben');
});
