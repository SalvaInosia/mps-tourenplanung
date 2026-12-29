-- MPS Montage-App: Nachtermine und Rückmeldung an „Meine Tour“ der Tourenplanung.
-- Voraussetzung: 01-montage.sql und die Tabellen der Tourenplanung. Mehrfaches Ausführen ist unschädlich.
-- Der Aufbau der Tourenplanung bleibt unverändert. Geschrieben werden dort nur Termine (tour, tour_stopp) und der Montagestand am Auftrag (vertrag), so wie es „Meine Tour“ selbst tut.
create table if not exists public.montage_nachtermin (
  id bigint generated always as identity primary key,
  schluessel uuid not null unique,            -- vom Handy, verhindert doppelte Buchungen im Funkloch
  auftrag_id bigint references public.xml_eingang(id) on delete set null,
  auftrag_nr text not null,
  monteur_nr text not null,                   -- wer gemeldet hat
  anlage text,
  adr text,
  objekt_id uuid,
  vertragsnr text,
  vertraege text[],
  stopp_id uuid,                              -- der gebuchte Termin in der Tourenplanung
  ressource_id uuid,                          -- leer = Büro plant
  tag date, von text, bis text,
  status text not null check (status in ('fest', 'angefragt', 'abgelehnt', 'ersetzt', 'fertig')),
  offen jsonb not null default '[]',          -- [{ ne, was, grund }]
  informieren text[] not null default '{}',   -- Wohnungen, die noch nichts vom Termin wissen
  mitbringen text,
  gesehen_am timestamptz,
  gesehen_von uuid,
  benutzer_id uuid default auth.uid(),
  erstellt_am timestamptz not null default now()
);
create index if not exists montage_nachtermin_nr on public.montage_nachtermin (auftrag_nr, id desc);
alter table public.montage_nachtermin enable row level security;
revoke all on public.montage_nachtermin from anon, authenticated;

-- Welcher Auftrag und welcher Stopp der Tourenplanung gehören zu diesem AbSys-Auftrag? Nur bei eindeutigem Ergebnis gibt es einen Stopp oder Vertrag.
create or replace function public.montage_nt_bezug(p_auftrag_id bigint, p_monteur text) returns table (nr text, anlage text, adr text, objekt uuid, ressource uuid, stopp uuid, vertragsnr text, vertraege text[])
language plpgsql stable security definer set search_path = public as $$
declare v_heute date := (now() at time zone 'Europe/Berlin')::date; t text; v_typ text; v_leist text; n int; v_nr text; v_anl text; v_adr text; v_obj uuid; v_res uuid; v_st uuid; v_vnr text; v_vtr text[];
begin
  select x.auftrag_nr, left(x.inhalt, 20000) into v_nr, t from xml_eingang x where x.id = p_auftrag_id and x.richtung = 'export' and x.bereich = 'auftrag' and (x.monteur_nr = p_monteur or tp_ist_buero());
  if not found then return; end if;
  v_typ := substring(t from '<TYP>(\d+)</TYP>'); v_leist := case when v_typ = '12' then 'ablesung' else 'montage' end;
  v_anl := substring(t from '<AL_ANLAGE_NR>([^<]{1,60})<'); v_adr := concat_ws(', ', substring(t from '<AL_STREET>([^<]{1,100})'), substring(t from '<AL_ORT>([^<]{1,100})'));
  select r.id into v_res from ressource r where btrim(coalesce(r.absys_nr, '')) = p_monteur and r.aktiv order by r.id limit 1;
  select o.id into v_obj from objekt o where o.ls_nr = v_anl or v_anl = any(o.ls_alias) order by (o.ls_nr = v_anl) desc nulls last, o.id limit 1;
  if v_obj is not null then
    -- Offener Stopp des Monteurs an diesem Haus, heute oder in den letzten 14 Tagen
    select count(*) over (), s.id, s.vertragsnr, case when cardinality(s.vertraege) > 0 then s.vertraege else array[s.vertragsnr] end into n, v_st, v_vnr, v_vtr
      from tour_stopp s join tour u on u.id = s.tour_id join vertrag v on v.vertragsnr = s.vertragsnr
      where s.objekt_id = v_obj and u.ressource_id = v_res and s.ergebnis is null and u.status <> 'vorschlag' and u.datum between v_heute - 14 and v_heute
        and coalesce(v.leistung, 'montage') = v_leist and (v.absys_nr is null or v.absys_nr = v_nr) order by (v.absys_nr = v_nr) desc nulls last, u.datum desc limit 1;
    if n > 1 and not exists (select 1 from vertrag v where v.vertragsnr = v_vnr and v.absys_nr = v_nr) then v_st := null; v_vnr := null; v_vtr := null; end if;
  end if;
  if v_vnr is null then
    select v.vertragsnr, array[v.vertragsnr], v.objekt_id into v_vnr, v_vtr, v_obj from vertrag v where v.absys_nr = v_nr and v.einbau_status in ('offen', 'geplant', 'montiert') order by v.vertragsnr limit 1;
    if not found then
      -- Schon gemeldeter Stopp mit früherem Nachtermin
      select m.vertragsnr, m.vertraege into v_vnr, v_vtr from montage_nachtermin m where m.auftrag_nr = v_nr and m.vertragsnr is not null order by m.id desc limit 1;
      v_obj := (select o.id from objekt o where o.ls_nr = v_anl or v_anl = any(o.ls_alias) order by (o.ls_nr = v_anl) desc nulls last, o.id limit 1);
    end if;
  end if;
  -- Stopp schon von Hand verschoben: Auftrag des letzten eigenen Stopps an diesem Haus, wenn er eindeutig und noch offen ist
  if v_vnr is null and v_obj is not null then
    select min(s.vertragsnr), count(distinct s.vertragsnr) into v_vnr, n from tour_stopp s join tour u on u.id = s.tour_id join vertrag v on v.vertragsnr = s.vertragsnr
      where s.objekt_id = v_obj and u.ressource_id = v_res and s.ergebnis = 'verschoben' and u.datum between v_heute - 14 and v_heute
        and coalesce(v.leistung, 'montage') = v_leist and v.einbau_status in ('offen', 'geplant') and (v.absys_nr is null or v.absys_nr = v_nr);
    if n = 1 then
      select case when cardinality(s.vertraege) > 0 then s.vertraege else array[s.vertragsnr] end into v_vtr from tour_stopp s join tour u on u.id = s.tour_id
        where s.objekt_id = v_obj and u.ressource_id = v_res and s.vertragsnr = v_vnr and s.ergebnis = 'verschoben' and u.datum between v_heute - 14 and v_heute order by u.datum desc limit 1;
    else v_vnr := null; end if;
  end if;
  -- Sonst: gilt nur, wenn es an diesem Haus genau einen offenen passenden Auftrag gibt
  if v_vnr is null and v_obj is not null then
    select min(v.vertragsnr), count(*) into v_vnr, n from vertrag v where v.objekt_id = v_obj and coalesce(v.leistung, 'montage') = v_leist and v.einbau_status in ('offen', 'geplant') and (v.absys_nr is null or v.absys_nr = v_nr);
    if n = 1 then v_vtr := array[v_vnr]; else v_vnr := null; end if;
  end if;
  nr := v_nr; anlage := v_anl; adr := v_adr; objekt := v_obj; ressource := v_res; stopp := v_st; vertragsnr := v_vnr; vertraege := v_vtr;
  return next;
end $$;

-- Alles für die Suche nach freien Zeiten. Gerechnet wird in der App (src/termin.js), gebucht wird nur nach erneuter Prüfung unten.
create or replace function public.montage_termin_lage(p_monteur text, p_auftrag_id bigint) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare b record; o record; v_heute date := (now() at time zone 'Europe/Berlin')::date; v_bis date := (now() at time zone 'Europe/Berlin')::date + 42; r_ids uuid[];
begin
  perform montage_pruefe_nr(p_monteur);
  select * into b from montage_nt_bezug(p_auftrag_id, p_monteur);
  if b.nr is null then raise exception 'Der Auftrag ist auf dem Server nicht vorhanden.'; end if;
  if b.objekt is null then return jsonb_build_object('ok', false, 'grund', 'Die Liegenschaft ist in der Tourenplanung nicht angelegt.', 'heute', v_heute); end if;
  if b.vertragsnr is null then return jsonb_build_object('ok', false, 'grund', 'In der Tourenplanung ist kein eindeutiger Termin zu diesem Auftrag zu finden.', 'heute', v_heute); end if;
  if b.ressource is null then return jsonb_build_object('ok', false, 'grund', 'Zu dieser AbSys-Nummer gibt es in der Tourenplanung keinen Monteur.', 'heute', v_heute); end if;
  select * into o from objekt where id = b.objekt;
  select array_agg(r.id) into r_ids from ressource r where r.id = b.ressource or r.aktiv and coalesce(r.faehigkeit, 'monteur') = 'monteur';
  return jsonb_build_object('ok', true, 'heute', v_heute, 'bis', v_bis, 'ich', b.ressource,
    'grundzeit', coalesce((select e.wert from einstellung e where e.schluessel = 'zugang_min'), 10) + coalesce(o.zusatzzeit_min, 0),
    'freifahrt', coalesce((select e.wert from einstellung e where e.schluessel = 'frei_fahrt_min'), 30),
    'richtzeit', (select coalesce(jsonb_object_agg(g.code, g.richtzeit_min), '{}'::jsonb) from geraetetyp g),
    'leute', (select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'intern', r.typ = 'intern', 'von', r.tag_start::text, 'bis', r.tag_ende::text, 'pause', r.pause_min, 'woche', r.wochenzeiten, 'austritt', r.austritt,
      'heim', nema_fahrzeit(r.start_lat, r.start_lon, r.start_adresse, o.lat, o.lon, o.plz::text, v_heute)) order by r.sort_nr nulls last, r.id) from ressource r where r.id = any(r_ids)),
    'ausnahmen', (select coalesce(jsonb_agg(jsonb_build_object('r', x.ressource_id, 'd', x.datum, 'frei', coalesce(x.frei, false), 'von', x.von, 'bis', x.bis, 'pause', x.pause_min)), '[]'::jsonb) from ressource_tag x where x.datum between v_heute and v_bis and x.ressource_id = any(r_ids::text[])),
    'sperr', (select coalesce(jsonb_agg(jsonb_build_object('r', x.ressource_id, 'd', x.datum, 'grund', x.grund)), '[]'::jsonb) from sperrtag x where x.datum between v_heute and v_bis and (nullif(x.ressource_id, '') is null or x.ressource_id = any(r_ids::text[]))),
    'touren', (select coalesce(jsonb_agg(jsonb_build_object('r', t.ressource_id, 'd', t.datum, 'vorschlag', t.status = 'vorschlag',
      'stopps', (select coalesce(jsonb_agg(jsonb_build_object('von', s.zeit_von, 'bis', s.zeit_bis, 'dauer', s.dauer_min, 'fahrt', s.fahrzeit_min, 'ort', q.strasse, 'weg', case when q.id = o.id then 0 else nema_fahrzeit(q.lat, q.lon, q.plz::text, o.lat, o.lon, o.plz::text, t.datum) end) order by s.zeit_von nulls last, s.reihenfolge), '[]'::jsonb)
        from tour_stopp s join objekt q on q.id = s.objekt_id where s.tour_id = t.id))), '[]'::jsonb)
      from tour t where t.datum > v_heute and t.datum <= v_bis and t.ressource_id = any(r_ids)));
end $$;

-- Interner Schritt: Termin in die Tour schreiben. Prüft unter Sperre, ob die Zeit noch frei ist.
create or replace function public.montage_nt_eintragen(p_id bigint) returns uuid language plpgsql security definer set search_path = public as $$
declare m montage_nachtermin; v_tour tour; v_neu uuid; z record; vor record; o record; r record; v_dauer int; v_text text;
begin
  select * into m from montage_nachtermin where id = p_id for update;
  perform pg_advisory_xact_lock(hashtext('tour:' || m.ressource_id || ':' || m.tag));
  if exists (select 1 from sperrtag s where s.datum = m.tag and (nullif(s.ressource_id, '') is null or s.ressource_id = m.ressource_id::text)) then raise exception 'Der Tag ist gesperrt. Bitte einen anderen Termin wählen.'; end if;
  insert into tour (datum, ressource_id, status) values (m.tag, m.ressource_id, 'bestaetigt') on conflict (datum, ressource_id) do nothing;
  select * into v_tour from tour where datum = m.tag and ressource_id = m.ressource_id for update;
  -- Einen ganzen unbestätigten Tourvorschlag darf eine einzelne Buchung nicht nebenbei festschreiben
  if v_tour.status = 'vorschlag' then raise exception 'Für diesen Tag plant das Büro gerade eine Tour. Bitte einen anderen Tag wählen.'; end if;
  if exists (select 1 from tour_stopp s where s.tour_id = v_tour.id and s.ergebnis is null and (s.zeit_von is null or s.zeit_von < m.bis and coalesce(s.zeit_bis, to_char(s.zeit_von::time + make_interval(mins => s.dauer_min), 'HH24:MI')) > m.von)) then
    raise exception 'Diese Zeit ist inzwischen belegt. Bitte neu suchen.'; end if;
  v_dauer := extract(epoch from (m.bis::time - m.von::time)) / 60;
  -- Wohnung, Zähler und Grund stehen so direkt in „Meine Tour“
  v_text := left(concat_ws(' ', 'Nachtermin aus Messpilot.', 'Mitbringen: ' || nullif(m.mitbringen, '') || '.', 'Offen: ' || (select string_agg(concat_ws(' ', 'NE', x->>'ne', x->>'was') || coalesce(' (' || nullif(x->>'grund', '') || ')', ''), '; ') from jsonb_array_elements(m.offen) x where coalesce((x->>'nt')::boolean, true))), 1000);
  insert into tour_stopp (tour_id, objekt_id, vertragsnr, vertraege, reihenfolge, fahrzeit_min, dauer_min, teilmenge, zeit_von, zeit_bis, quelle, notiz)
    values (v_tour.id, m.objekt_id, m.vertragsnr, m.vertraege, 99, 0, v_dauer, true, m.von, m.bis, 'montage', v_text) returning id into v_neu;
  if v_tour.status = 'erledigt' then update tour set status = 'bestaetigt' where id = v_tour.id; end if;
  perform nema_tour_ordnen(v_tour.id);
  -- Fahrzeit zum neuen Termin und von dort zum nächsten
  select * into o from objekt where id = m.objekt_id; select * into r from ressource where id = m.ressource_id;
  select s.reihenfolge into z from tour_stopp s where s.id = v_neu;
  select q.id, q.lat, q.lon, q.plz into vor from tour_stopp s join objekt q on q.id = s.objekt_id where s.tour_id = v_tour.id and s.reihenfolge = z.reihenfolge - 1;
  update tour_stopp set fahrzeit_min = case when vor.id is null then nema_fahrzeit(r.start_lat, r.start_lon, r.start_adresse, o.lat, o.lon, o.plz::text, m.tag) when vor.id = o.id then 0 else nema_fahrzeit(vor.lat, vor.lon, vor.plz::text, o.lat, o.lon, o.plz::text, m.tag) end where id = v_neu;
  update tour_stopp s set fahrzeit_min = case when q.id = o.id then 0 else nema_fahrzeit(o.lat, o.lon, o.plz::text, q.lat, q.lon, q.plz::text, m.tag) end from objekt q where q.id = s.objekt_id and s.tour_id = v_tour.id and s.reihenfolge = z.reihenfolge + 1;
  update vertrag set einbau_status = 'geplant', nachtermin_grund = 'verschoben' where vertragsnr = any(m.vertraege) and einbau_status in ('offen', 'geplant', 'montiert');
  update montage_nachtermin set stopp_id = v_neu, status = 'fest' where id = p_id;
  return v_neu;
end $$;

-- Interner Schritt: Ergebnis am heutigen Stopp eintragen, wie „Meine Tour“ es tut
create or replace function public.montage_nt_stopp(p_stopp uuid, p_vertraege text[], p_ergebnis text, p_text text) returns void language plpgsql security definer set search_path = public as $$
declare v_tour uuid; vn text; noch boolean;
begin
  if p_stopp is null then return; end if;
  update tour_stopp set ergebnis = p_ergebnis, ergebnis_notiz = left(p_text, 1000), ist_min = case when p_ergebnis = 'erledigt' then dauer_min end where id = p_stopp and ergebnis is null returning tour_id into v_tour;
  if not found then return; end if;
  foreach vn in array coalesce(p_vertraege, '{}') loop
    noch := exists (select 1 from tour_stopp s join tour t on t.id = s.tour_id where s.id <> p_stopp and s.ergebnis is null and t.status <> 'erledigt' and (s.vertragsnr = vn or vn = any(s.vertraege)));
    if p_ergebnis = 'erledigt' then update vertrag set einbau_status = case when noch then 'geplant' else 'montiert' end where vertragsnr = vn and einbau_status in ('offen', 'geplant');
    else update vertrag set einbau_status = case when noch then 'geplant' else 'offen' end, nachtermin_grund = 'verschoben' where vertragsnr = vn and einbau_status in ('offen', 'geplant'); end if;
  end loop;
  if not exists (select 1 from tour_stopp where tour_id = v_tour and ergebnis is null) then update tour set status = 'erledigt' where id = v_tour and status = 'bestaetigt'; end if;
end $$;

-- Nachtermin melden. Eigene freie Zeit: sofort fest. Zeit bei anderen oder ohne Termin: Anfrage ans Büro.
create or replace function public.montage_nachtermin_buchen(p_monteur text, p_auftrag_id bigint, p_schluessel uuid, p_ressource uuid, p_tag date, p_von text, p_bis text, p_offen jsonb, p_informieren text[], p_mitbringen text, p_ergebnis text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b record; m montage_nachtermin; v_heute date := (now() at time zone 'Europe/Berlin')::date; v_fest boolean; x record;
begin
  perform montage_pruefe_nr(p_monteur);
  if p_schluessel is null then raise exception 'Kennung fehlt.'; end if;
  perform pg_advisory_xact_lock(hashtext('nachtermin:' || p_auftrag_id));
  select * into m from montage_nachtermin where schluessel = p_schluessel;
  if found then return jsonb_build_object('id', m.id, 'status', m.status, 'tag', m.tag, 'von', m.von, 'bis', m.bis); end if;
  if jsonb_typeof(p_offen) is distinct from 'array' or jsonb_array_length(p_offen) not between 1 and 2000 or length(p_offen::text) > 300000 then raise exception 'Offene Zähler fehlen.'; end if;
  if p_tag is not null then
    if p_ressource is null or coalesce(p_von, '') !~ '^([01]\d|2[0-3]):[0-5]\d$' or coalesce(p_bis, '') !~ '^([01]\d|2[0-3]):[0-5]\d$' or p_von >= p_bis then raise exception 'Der Termin ist unvollständig.'; end if;
    if p_tag <= v_heute or p_tag > v_heute + 60 then raise exception 'Der Termin muss in den nächsten Wochen liegen.'; end if;
  end if;
  select * into b from montage_nt_bezug(p_auftrag_id, p_monteur);
  if b.nr is null then raise exception 'Der Auftrag ist auf dem Server nicht vorhanden.'; end if;
  if p_ressource is not null and not exists (select 1 from ressource r where r.id = p_ressource and r.aktiv) then raise exception 'Der Monteur ist nicht mehr aktiv.'; end if;
  v_fest := p_tag is not null and p_ressource = b.ressource and b.objekt is not null and b.vertragsnr is not null;
  -- Ein neuer Nachtermin ersetzt den alten; ein noch bevorstehender Termin wird frei
  for x in select n.id, n.stopp_id from montage_nachtermin n where n.auftrag_nr = b.nr and n.status in ('fest', 'angefragt') loop
    if b.stopp is distinct from x.stopp_id then delete from tour_stopp s using tour t where s.id = x.stopp_id and t.id = s.tour_id and s.quelle = 'montage' and s.ergebnis is null and t.datum > v_heute; end if;
    update montage_nachtermin set status = 'ersetzt' where id = x.id;
  end loop;
  insert into montage_nachtermin (schluessel, auftrag_id, auftrag_nr, monteur_nr, anlage, adr, objekt_id, vertragsnr, vertraege, ressource_id, tag, von, bis, status, offen, informieren, mitbringen)
    values (p_schluessel, p_auftrag_id, b.nr, p_monteur, b.anlage, b.adr, b.objekt, b.vertragsnr, b.vertraege, case when p_tag is not null then p_ressource end, p_tag, case when p_tag is not null then p_von end, case when p_tag is not null then p_bis end, 'angefragt', p_offen, coalesce(p_informieren, '{}'), nullif(left(btrim(coalesce(p_mitbringen, '')), 300), '')) returning * into m;
  perform montage_nt_stopp(b.stopp, b.vertraege, 'verschoben', p_ergebnis);
  if v_fest then perform montage_nt_eintragen(m.id); end if;
  return (select jsonb_build_object('id', n.id, 'status', n.status, 'tag', n.tag, 'von', n.von, 'bis', n.bis) from montage_nachtermin n where n.id = m.id);
end $$;

-- Liste. Monteur: der letzte Stand je eigenem Auftrag. Büro (p_monteur null): alles Offene und die letzten 30 Tage. Tag und Zeit kommen aus der Tour, falls das Büro dort verschoben hat.
create or replace function public.montage_nachtermine(p_monteur text) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if p_monteur is null then if not tp_ist_buero() then raise exception 'Nur das Büro kann alle Nachtermine sehen.'; end if; else perform montage_pruefe_nr(p_monteur); end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'nr', n.auftrag_nr, 'adr', n.adr, 'monteur', n.monteur_nr, 'wer', (select r.name from ressource r where r.id = coalesce(t.ressource_id, n.ressource_id)), 'tag', coalesce(t.datum, n.tag), 'von', coalesce(s.zeit_von, n.von), 'bis', coalesce(s.zeit_bis, n.bis),
      'status', case when n.status = 'fest' and s.id is null then 'weg' else n.status end, 'offen', n.offen, 'informieren', n.informieren, 'mit', n.mitbringen, 'gesehen', n.gesehen_am, 'am', n.erstellt_am, 'vertrag', n.vertragsnr) order by n.id desc), '[]'::jsonb)
    from montage_nachtermin n left join tour_stopp s on s.id = n.stopp_id left join tour t on t.id = s.tour_id
    where case when p_monteur is null then n.status in ('fest', 'angefragt') or n.status <> 'ersetzt' and n.erstellt_am > now() - interval '30 days'
      else n.monteur_nr = p_monteur and n.status in ('fest', 'angefragt', 'abgelehnt') and n.id = (select max(k.id) from montage_nachtermin k where k.auftrag_nr = n.auftrag_nr) end);
end $$;

-- Büro: gesehen · bestaetigen (Anfrage mit Termin eintragen) · ablehnen
create or replace function public.montage_nachtermin_entscheiden(p_id bigint, p_was text) returns void language plpgsql security definer set search_path = public as $$
declare m montage_nachtermin;
begin
  if not tp_ist_buero() then raise exception 'Nur das Büro kann Nachtermine bestätigen.'; end if;
  select * into m from montage_nachtermin where id = p_id for update;
  if not found or m.status not in ('fest', 'angefragt') then raise exception 'Dieser Nachtermin ist nicht mehr offen. Bitte die Liste aktualisieren.'; end if;
  if p_was = 'bestaetigen' then
    if m.status <> 'angefragt' or m.tag is null then raise exception 'Hier gibt es keinen Termin zu bestätigen.'; end if;
    if m.objekt_id is null or m.vertragsnr is null then raise exception 'Der Auftrag ist in der Tourenplanung nicht eindeutig. Bitte dort von Hand planen und hier auf „Selbst geplant“ tippen.'; end if;
    if m.tag <= (now() at time zone 'Europe/Berlin')::date then raise exception 'Der Termin liegt nicht mehr in der Zukunft.'; end if;
    perform montage_nt_eintragen(p_id);
  elsif p_was = 'ablehnen' then
    if m.status <> 'angefragt' then raise exception 'Der Termin steht schon in der Tour. Bitte dort ändern.'; end if;
    update montage_nachtermin set status = 'abgelehnt' where id = p_id;
  elsif p_was = 'geplant' then update montage_nachtermin set status = 'fertig' where id = p_id and status = 'angefragt';
  elsif p_was <> 'gesehen' then raise exception 'Unbekannte Entscheidung.'; end if;
  update montage_nachtermin set gesehen_am = now(), gesehen_von = auth.uid() where id = p_id;
end $$;

-- Letzter Rückläufer eines Auftrags: der Stopp in „Meine Tour“ bekommt automatisch sein Ergebnis. Ein Fehler hier darf die Abgabe nie aufhalten.
create or replace function public.montage_rueck_tour() returns trigger language plpgsql security definer set search_path = public as $$
declare b record; n_offen int; n_alle int;
begin
  if new.teil or new.auftrag_id is null or new.erf is null then return new; end if;
  begin
    select * into b from montage_nt_bezug(new.auftrag_id, new.monteur_nr);
    select count(*) into n_alle from regexp_matches(new.inhalt, '<AA_NE ID=', 'g');
    select count(*) into n_offen from regexp_matches(new.inhalt, '<MITA_STAT>(0|2|)</MITA_STAT>|<MITA_STAT/>', 'g');
    if n_offen = 0 and jsonb_path_exists(new.erf, '$.ne.*.geraete[*] ? (@.status == "5")') then n_offen := 1; end if;
    if n_offen = 0 then
      perform montage_nt_stopp(b.stopp, b.vertraege, 'erledigt', 'Messpilot: alles erledigt.');
      update montage_nachtermin set status = 'fertig' where auftrag_nr = new.auftrag_nr and status in ('fest', 'angefragt');
    else perform montage_nt_stopp(b.stopp, b.vertraege, 'verschoben', 'Messpilot: abgeschlossen, aber nicht alles getauscht. Bitte Nachtermin prüfen.'); end if;
  exception when others then raise warning 'Meine Tour nicht aktualisiert: %', sqlerrm; end;
  return new;
end $$;
drop trigger if exists montage_rueck_tour on public.montage_rueck;
create trigger montage_rueck_tour after insert on public.montage_rueck for each row execute function public.montage_rueck_tour();

revoke all on function public.montage_nt_bezug(bigint, text), public.montage_nt_eintragen(bigint), public.montage_nt_stopp(uuid, text[], text, text), public.montage_rueck_tour(), public.montage_termin_lage(text, bigint), public.montage_nachtermin_buchen(text, bigint, uuid, uuid, date, text, text, jsonb, text[], text, text), public.montage_nachtermine(text), public.montage_nachtermin_entscheiden(bigint, text) from public, anon, authenticated;
grant execute on function public.montage_termin_lage(text, bigint), public.montage_nachtermin_buchen(text, bigint, uuid, uuid, date, text, text, jsonb, text[], text, text), public.montage_nachtermine(text), public.montage_nachtermin_entscheiden(bigint, text) to authenticated;
do $$ begin if exists (select 1 from pg_roles where rolname = 'service_role') then grant all on public.montage_nachtermin to service_role; end if; end $$;
