-- MPS Montage-App: Tabellen, Rechte und Funktionen für Supabase.
-- Ergänzt nur Neues, bestehende Tabellen der Tourenplanung bleiben unverändert. Mehrfaches Ausführen ist unschädlich.
-- Voraussetzung: benutzer, ressource, xml_eingang, tp_betrieb(), tp_ist_buero(), tp_rolle(), tp_meine_ressource().

create table if not exists public.montage_rueck (
  id bigint generated always as identity primary key,
  auftrag_id bigint references public.xml_eingang(id) on delete set null,
  auftrag_nr text not null,
  datei text not null unique,
  inhalt text not null,
  fotos text[] not null default '{}',
  monteur_nr text not null,
  teil boolean not null default false,
  rest text,
  -- pruefung: wartet auf das Büro · offen: wartet auf das Server-Skript · geschrieben: liegt in AbSys · zurueck: wieder beim Monteur
  status text not null default 'pruefung' check (status in ('pruefung','offen','geschrieben','zurueck')),
  ne text[] not null default '{}',
  pruefung jsonb not null default '[]',
  erf jsonb,
  unterschriften jsonb not null default '[]',
  ohne_xml boolean not null default false,   -- im Büro von Hand in AbSys erledigt: nur die Fotos übergeben
  fotos_weg boolean not null default false,  -- Fotos in der Cloud gelöscht
  notiz text,
  fehler text,
  benutzer_id uuid default auth.uid(),
  erstellt_am timestamptz not null default now(),
  entschieden_von uuid,
  entschieden_am timestamptz,
  geschrieben_am timestamptz,
  eingelesen_am timestamptz
);
create index if not exists montage_rueck_auftrag on public.montage_rueck (auftrag_nr, erstellt_am desc);
create index if not exists montage_rueck_offen on public.montage_rueck (id) where status in ('offen','pruefung');

create table if not exists public.montage_stamm (
  id int primary key default 1 check (id = 1),
  daten jsonb not null,
  geaendert_am timestamptz not null default now()
);

alter table public.montage_rueck enable row level security;
alter table public.montage_stamm enable row level security;
revoke all on public.montage_rueck, public.montage_stamm from anon, authenticated;
grant select on public.montage_rueck, public.montage_stamm to authenticated;
-- Geschrieben wird nur über die Funktionen unten bzw. über die Edge Function
drop policy if exists mr_lesen on public.montage_rueck;
create policy mr_lesen on public.montage_rueck for select to authenticated using (public.tp_ist_buero());
drop policy if exists ms_lesen on public.montage_stamm;
create policy ms_lesen on public.montage_stamm for select to authenticated using (public.tp_betrieb());

-- Fotos: nicht öffentlich; Betrieb darf hochladen, aber nichts ändern oder löschen
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('montage-fotos', 'montage-fotos', false, 8388608, array['image/jpeg']) on conflict (id) do nothing;
drop policy if exists montage_fotos_hoch on storage.objects;
create policy montage_fotos_hoch on storage.objects for insert to authenticated with check (
  bucket_id = 'montage-fotos' and public.tp_betrieb()
  and name ~ '^[A-Z]{3}-[A-Za-z0-9-]{3,40}_\d{4}(-\d\d){5}/[A-Z]{3}-[A-Za-z0-9-]{3,70}\.jpg$');
drop policy if exists montage_fotos_lesen on storage.objects;
create policy montage_fotos_lesen on storage.objects for select to authenticated using (bucket_id = 'montage-fotos' and public.tp_ist_buero());

-- AbSys-Nummer des angemeldeten Monteurs
create or replace function public.montage_meine_nr() returns text language sql stable security definer set search_path = public as $$
  select nullif(btrim(r.absys_nr), '') from benutzer b join ressource r on r.id::text = b.ressource_id
  where b.user_id = auth.uid() and b.freigegeben $$;

create or replace function public.montage_ich() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not tp_betrieb() then raise exception 'Ihr Zugang ist noch nicht freigegeben.'; end if;
  return (select jsonb_build_object('name', coalesce(nullif(b.name, ''), b.email), 'rolle', b.rolle, 'absys_nr', montage_meine_nr(),
    'monteure', case when tp_ist_buero() then (select coalesce(jsonb_agg(jsonb_build_object('nr', btrim(r.absys_nr), 'name', r.name) order by r.name), '[]'::jsonb)
      from ressource r where btrim(coalesce(r.absys_nr, '')) <> '' and r.aktiv) else '[]'::jsonb end)
    from benutzer b where b.user_id = auth.uid());
end $$;

-- Prüft, ob der Angemeldete für diese Monteur-Nummer arbeiten darf
create or replace function public.montage_pruefe_nr(p_monteur text) returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not tp_betrieb() then raise exception 'Ihr Zugang ist noch nicht freigegeben.'; end if;
  if coalesce(p_monteur, '') !~ '^\d{1,6}$' then raise exception 'Monteur-Nummer fehlt.'; end if;
  if not tp_ist_buero() and p_monteur is distinct from montage_meine_nr() then
    raise exception 'Bei Ihnen ist in der Tourenplanung keine oder eine andere AbSys-Nummer hinterlegt. Bitte im Büro melden.'; end if;
end $$;

-- Offene Aufträge: neuester Export je Datei aus dem Ordner dieses Monteurs, noch ohne Rücklauf (nach Teilabschluss der Rest)
create or replace function public.montage_auftraege(p_monteur text)
returns table (id bigint, datei text, inhalt text, rest boolean) language plpgsql stable security definer set search_path = public as $$
begin
  perform montage_pruefe_nr(p_monteur);
  return query
  with e as (
    select distinct on (x.auftrag_nr) x.id, x.datei, x.inhalt, x.auftrag_nr, x.monteur_nr, coalesce(x.datei_datum, x.eingang_am) as am
    from xml_eingang x where x.richtung = 'export' and x.bereich = 'auftrag' and x.auftrag_nr is not null
    order by x.auftrag_nr, coalesce(x.datei_datum, x.eingang_am) desc, x.id desc)
  select e.id, e.datei, coalesce(r.rest, e.inhalt), r.rest is not null
  from e left join lateral (
    select m.teil, m.rest, m.status from montage_rueck m
    where m.auftrag_nr = e.auftrag_nr and (m.auftrag_id = e.id or m.erstellt_am >= e.am) order by m.erstellt_am desc, m.id desc limit 1) r on true
  where e.monteur_nr = p_monteur
    -- Exporte vor dem Startdatum der AbSys-Anbindung sind Altbestand
    and (r.teil is not null or e.am >= coalesce((select nullif(k.wert::jsonb ->> 'ab_datum', '')::timestamptz from konfig k where k.schluessel = 'absys'), '-infinity'))
    and (case when r.teil is not null then (r.status = 'zurueck' and not r.teil) or r.teil and r.rest is not null and r.rest like '%<AA\_NE %'
         else not exists (select 1 from xml_eingang i where i.richtung = 'import' and i.auftrag_nr = e.auftrag_nr and coalesce(i.datei_datum, i.eingang_am) >= e.am) end)
  order by e.am;
end $$;

-- Rücklauf annehmen. Auffälliges bleibt auf „pruefung“, bis das Büro entscheidet.
create or replace function public.montage_abgeben(p_auftrag_id bigint, p_datei text, p_inhalt text, p_fotos text[], p_monteur text, p_teil boolean, p_rest text, p_pruefung jsonb, p_erf jsonb, p_unterschriften jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_nr text; v_alt montage_rueck; v_neu montage_rueck; v_auf xml_eingang; v_kopf text; v_fehlt text; v_ne text[]; v_pr jsonb := coalesce(p_pruefung, '[]'::jsonb); v_rest text; v_am timestamptz;
begin
  perform montage_pruefe_nr(p_monteur);
  if coalesce(p_datei, '') !~ '^[A-Z]{3}-[A-Za-z0-9-]{3,40}_\d{4}(-\d\d){5}\.XML$' then raise exception 'Unerlaubter Dateiname.'; end if;
  if p_inhalt is null or length(p_inhalt) > 15000000 or left(p_inhalt, 300) !~ '<ABSYS_AUFTRAG' or right(p_inhalt, 60) !~ '</ABSYS_AUFTRAG>\s*$' then raise exception 'Der Rücklauf ist keine vollständige AbSys-Datei.'; end if;
  if jsonb_typeof(v_pr) <> 'array' or jsonb_typeof(coalesce(p_unterschriften, '[]'::jsonb)) <> 'array' then raise exception 'Prüfangaben fehlen.'; end if;
  v_kopf := substring(p_inhalt from '<AA_AUFTRAG>.*?</AA_AUFTRAG>');
  v_nr := substring(v_kopf from '<NR>([^<]{1,40})</NR>');
  if v_nr is null then raise exception 'Auftragsnummer fehlt im Rücklauf.'; end if;
  if substring(v_kopf from '<MITA_NR>(\d{1,6})</MITA_NR>') is distinct from p_monteur then raise exception 'Monteur-Nummer im Rücklauf passt nicht.'; end if;
  perform pg_advisory_xact_lock(hashtext('montage:' || v_nr));

  -- Wiederholte Übertragung derselben Datei (Funkloch) ist kein Fehler
  select * into v_alt from montage_rueck where datei = p_datei;
  if found then
    if v_alt.inhalt = p_inhalt then return jsonb_build_object('id', v_alt.id, 'status', v_alt.status); end if;
    raise exception 'Unter diesem Namen liegt schon ein anderer Rücklauf.';
  end if;

  if p_auftrag_id is null then
    if not tp_ist_buero() then raise exception 'Dieser Auftrag wurde von Hand geladen und ist auf dem Server nicht zugeordnet. Bitte als ZIP speichern.'; end if;
  else
    select * into v_auf from xml_eingang where id = p_auftrag_id and richtung = 'export' and bereich = 'auftrag';
    if not found or v_auf.auftrag_nr is distinct from v_nr then raise exception 'Der Auftrag ist auf dem Server nicht vorhanden.'; end if;
    if not tp_ist_buero() and v_auf.monteur_nr is distinct from p_monteur then raise exception 'Der Auftrag gehört zu einem anderen Monteur.'; end if;
  end if;
  v_am := coalesce(v_auf.datei_datum, v_auf.eingang_am, '-infinity');

  select f into v_fehlt from unnest(coalesce(p_fotos, '{}') || array(select u->>'f' from jsonb_array_elements(coalesce(p_unterschriften, '[]'::jsonb)) u)) f
    where f is null or f !~ '^[A-Z]{3}-[A-Za-z0-9-]{3,70}\.jpg$' or not exists (select 1 from storage.objects o where o.bucket_id = 'montage-fotos' and o.name = left(p_datei, -4) || '/' || f) limit 1;
  if found then raise exception 'Foto % ist nicht angekommen.', left(coalesce(v_fehlt, '?'), 90); end if;

  select coalesce(array_agg(m[1]), '{}') into v_ne from regexp_matches(p_inhalt, '<AA_NE ID="([^"]{1,20})"', 'g') m;
  -- Zweiter Rückläufer: AbSys ergänzt nur und würde Geräte doppelt anlegen. Gilt auch, wenn der erste aus der alten App kam.
  if exists (select 1 from montage_rueck m where m.auftrag_nr = v_nr and m.status <> 'zurueck' and m.ne && v_ne and (m.auftrag_id = p_auftrag_id or m.erstellt_am >= v_am))
    or exists (select 1 from xml_eingang i where i.richtung = 'import' and i.auftrag_nr = v_nr and coalesce(i.datei_datum, i.eingang_am) >= v_am
      and not exists (select 1 from montage_rueck m where m.datei = i.datei)
      and exists (select 1 from regexp_matches(i.inhalt, '<AA_NE ID="([^"]{1,20})"', 'g') x where x[1] = any(v_ne))) then
    v_pr := v_pr || jsonb_build_array(jsonb_build_object('ne', '', 'nr', '', 'art', 'zweiter', 'text', 'Zu diesem Auftrag gibt es schon einen Rückläufer. Korrekturen direkt in AbSys machen, sonst entstehen doppelte Geräte.'));
  end if;
  -- Wiedermontage auch dann anhalten, wenn die App sie nicht gemeldet hat
  if not v_pr @> '[{"art":"wieder"}]' and p_inhalt ~ '<AA_ZT_METER ID="([^"]+)"' and exists (
    select 1 from regexp_matches(p_inhalt, '<AA_ZT_METER ID="([^"]+)"', 'g') z where p_inhalt like '%<AA_METER ID="' || replace(replace(z[1], '%', '\%'), '_', '\_') || '"%') then
    v_pr := v_pr || '[{"ne":"","nr":"","art":"wieder","text":"Altes und neues Gerät haben dieselbe Nummer"}]'::jsonb;
  end if;

  if p_teil then v_rest := coalesce(p_rest, (select m.rest from montage_rueck m where m.auftrag_nr = v_nr and m.auftrag_id is not distinct from p_auftrag_id order by m.erstellt_am desc, m.id desc limit 1)); end if;
  insert into montage_rueck (auftrag_id, auftrag_nr, datei, inhalt, fotos, monteur_nr, teil, rest, ne, pruefung, erf, unterschriften, status)
  values (p_auftrag_id, v_nr, p_datei, p_inhalt, coalesce(p_fotos, '{}'), p_monteur, coalesce(p_teil, false), v_rest, v_ne, v_pr, p_erf, coalesce(p_unterschriften, '[]'::jsonb), case when jsonb_array_length(v_pr) > 0 then 'pruefung' else 'offen' end)
  returning * into v_neu;
  return jsonb_build_object('id', v_neu.id, 'status', v_neu.status);
end $$;

-- Was wurde aus meinen Rückläufern?
create or replace function public.montage_rueckstand(p_monteur text) returns table (datei text, status text, notiz text) language plpgsql stable security definer set search_path = public as $$
begin
  perform montage_pruefe_nr(p_monteur);
  return query select m.datei, m.status, m.notiz from montage_rueck m where m.monteur_nr = p_monteur and m.erstellt_am > now() - interval '120 days' order by m.id desc;
end $$;

-- Büro: frei (an AbSys übergeben) · zurueck (an den Monteur) · manuell (in AbSys von Hand erledigt, nur Fotos übergeben)
create or replace function public.montage_entscheiden(p_id bigint, p_was text, p_notiz text) returns void language plpgsql security definer set search_path = public as $$
declare v montage_rueck;
begin
  if not tp_ist_buero() then raise exception 'Nur das Büro kann freigeben.'; end if;
  select * into v from montage_rueck where id = p_id for update;
  -- Von Hand über „Import“ im Auftrag eingelesen: AbSys verschiebt die Datei dann nicht nach Data
  if p_was = 'eingelesen' then
    if v.status is distinct from 'geschrieben' or v.ohne_xml or v.eingelesen_am is not null then raise exception 'Hier gibt es nichts zu bestätigen. Bitte die Liste aktualisieren.'; end if;
    update montage_rueck set eingelesen_am = now(), notiz = concat_ws(' · ', notiz, 'Einlesen von Hand bestätigt') where id = p_id; return;
  end if;
  if not found or v.status <> 'pruefung' then raise exception 'Dieser Rückläufer wartet nicht mehr auf eine Freigabe. Bitte die Liste aktualisieren.'; end if;
  if p_was not in ('frei', 'zurueck', 'manuell') then raise exception 'Unbekannte Entscheidung.'; end if;
  if p_was <> 'frei' and btrim(coalesce(p_notiz, '')) = '' then raise exception 'Bitte eine Notiz eintragen.'; end if;
  -- Gesperrt, bis ein Testimport zeigt, dass AbSys dabei das Austauschkennzeichen setzt
  if p_was = 'frei' and v.pruefung @> '[{"art":"wieder"}]' and not exists (select 1 from konfig where schluessel = 'montage_wieder_frei' and wert = 'ja') then
    raise exception 'Wiedermontagen sind für die automatische Übergabe noch gesperrt. Bitte in AbSys von Hand eintragen und als „von Hand erledigt“ abschließen.'; end if;
  update montage_rueck set status = case when p_was = 'zurueck' then 'zurueck' else 'offen' end, ohne_xml = p_was = 'manuell',
    notiz = nullif(btrim(coalesce(p_notiz, '')), ''), entschieden_von = auth.uid(), entschieden_am = now() where id = p_id;
end $$;

create or replace function public.montage_stammdaten() returns jsonb language sql stable security definer set search_path = public as $$
  select daten from montage_stamm where id = 1 and tp_betrieb() $$;

create or replace function public.montage_stammdaten_setzen(p_daten jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  if not tp_ist_buero() then raise exception 'Nur das Büro kann Stammdaten freigeben.'; end if;
  if jsonb_typeof(p_daten->'geraete') is distinct from 'array' or jsonb_typeof(p_daten->'raum') is distinct from 'array' then raise exception 'Stammdaten unvollständig.'; end if;
  insert into montage_stamm (id, daten) values (1, p_daten) on conflict (id) do update set daten = excluded.daten, geaendert_am = now();
end $$;

revoke all on function public.montage_meine_nr(), public.montage_ich(), public.montage_pruefe_nr(text), public.montage_auftraege(text), public.montage_abgeben(bigint, text, text, text[], text, boolean, text, jsonb, jsonb, jsonb), public.montage_rueckstand(text), public.montage_entscheiden(bigint, text, text), public.montage_stammdaten(), public.montage_stammdaten_setzen(jsonb) from public, anon;
grant execute on function public.montage_ich(), public.montage_auftraege(text), public.montage_abgeben(bigint, text, text, text[], text, boolean, text, jsonb, jsonb, jsonb), public.montage_rueckstand(text), public.montage_entscheiden(bigint, text, text), public.montage_stammdaten(), public.montage_stammdaten_setzen(jsonb) to authenticated;
revoke all on function public.montage_meine_nr(), public.montage_pruefe_nr(text) from authenticated;

-- Ablage im AbSys-Importordner, solange AbSys nicht selbst aufräumt: Das Skript meldet, was dort liegt,
-- das Büro bestätigt das Einlesen, danach verschiebt das Skript die Datei nach Data.
alter table public.montage_rueck add column if not exists verschoben_am timestamptz;
create table if not exists public.montage_import (
  id bigint generated always as identity primary key,
  datei text not null unique,          -- Rückläufer der bisherigen App
  auftrag_nr text,
  seit timestamptz,
  da boolean not null default true,    -- liegt noch im Importordner
  bestaetigt_am timestamptz,
  bestaetigt_von uuid,
  verschoben_am timestamptz,
  fehler text
);
alter table public.montage_import enable row level security;
revoke all on public.montage_import from anon, authenticated;

create or replace function public.montage_ablage() returns table (art text, id bigint, datei text) language sql stable security definer set search_path = public as $$
  (select 'neu', m.id, m.datei from montage_rueck m where m.status = 'geschrieben' and not m.ohne_xml and m.eingelesen_am is not null and m.verschoben_am is null order by m.id limit 200)
  union all
  (select 'alt', i.id, i.datei from montage_import i where i.da and i.bestaetigt_am is not null and i.verschoben_am is null order by i.id limit 200) $$;

create or replace function public.montage_ordner(p_dateien jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  update montage_import i set da = false where i.da and not exists (select 1 from jsonb_array_elements(p_dateien) x where x->>'datei' = i.datei);
  insert into montage_import as i (datei, auftrag_nr, seit)
    select distinct on (x->>'datei') x->>'datei', substring(x->>'datei' from 'A-\d{4}-\d+'), (x->>'zeit')::timestamptz from jsonb_array_elements(p_dateien) x
    where not exists (select 1 from montage_rueck m where m.datei = x->>'datei')
  on conflict (datei) do update set da = true, seit = excluded.seit,
    bestaetigt_am = case when i.verschoben_am is null then i.bestaetigt_am end, bestaetigt_von = case when i.verschoben_am is null then i.bestaetigt_von end, verschoben_am = null
    where not i.da or i.verschoben_am is not null;
end $$;

create or replace function public.montage_alt_liste() returns table (id bigint, datei text, auftrag_nr text, monteur_nr text, seit timestamptz, bestaetigt_am timestamptz, fehler text) language plpgsql stable security definer set search_path = public as $$
begin
  if not tp_ist_buero() then raise exception 'Nur das Büro kann die Ablage sehen.'; end if;
  return query select i.id, i.datei, i.auftrag_nr, (select x.monteur_nr from xml_eingang x where x.richtung = 'import' and x.datei = i.datei order by x.id desc limit 1), i.seit, i.bestaetigt_am, i.fehler
    from montage_import i where i.da and i.verschoben_am is null order by i.seit desc nulls last, i.id desc;
end $$;

create or replace function public.montage_alt_eingelesen(p_id bigint) returns void language plpgsql security definer set search_path = public as $$
begin
  if not tp_ist_buero() then raise exception 'Nur das Büro kann das Einlesen bestätigen.'; end if;
  update montage_import set bestaetigt_am = now(), bestaetigt_von = auth.uid(), fehler = null where id = p_id and da and bestaetigt_am is null;
  if not found then raise exception 'Hier gibt es nichts zu bestätigen. Bitte die Liste aktualisieren.'; end if;
end $$;
revoke all on function public.montage_ablage(), public.montage_ordner(jsonb), public.montage_alt_liste(), public.montage_alt_eingelesen(bigint) from public, anon, authenticated;
grant execute on function public.montage_alt_liste(), public.montage_alt_eingelesen(bigint) to authenticated;
do $$ begin if exists (select 1 from pg_roles where rolname = 'service_role') then
  grant execute on function public.montage_ablage(), public.montage_ordner(jsonb) to service_role; grant all on public.montage_import to service_role; end if; end $$;
