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
  status text not null default 'offen' check (status in ('offen','geschrieben')),
  fehler text,
  benutzer_id uuid default auth.uid(),
  erstellt_am timestamptz not null default now(),
  geschrieben_am timestamptz
);
create index if not exists montage_rueck_auftrag on public.montage_rueck (auftrag_nr, erstellt_am desc);
create index if not exists montage_rueck_offen on public.montage_rueck (id) where status = 'offen';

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
    select m.teil, m.rest from montage_rueck m
    where m.auftrag_nr = e.auftrag_nr and (m.auftrag_id = e.id or m.erstellt_am >= e.am) order by m.erstellt_am desc, m.id desc limit 1) r on true
  where e.monteur_nr = p_monteur
    and (case when r.teil is not null then r.teil and r.rest is not null and r.rest like '%<AA\_NE %'
         else not exists (select 1 from xml_eingang i where i.richtung = 'import' and i.auftrag_nr = e.auftrag_nr and coalesce(i.datei_datum, i.eingang_am) >= e.am) end)
  order by e.am;
end $$;

create or replace function public.montage_abgeben(p_auftrag_id bigint, p_datei text, p_inhalt text, p_fotos text[], p_monteur text, p_teil boolean, p_rest text)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_nr text; v_id bigint; v_alt montage_rueck; v_auf xml_eingang; v_kopf text; v_fehlt text;
begin
  perform montage_pruefe_nr(p_monteur);
  if coalesce(p_datei, '') !~ '^[A-Z]{3}-[A-Za-z0-9-]{3,40}_\d{4}(-\d\d){5}\.XML$' then raise exception 'Unerlaubter Dateiname.'; end if;
  if p_inhalt is null or length(p_inhalt) > 15000000 or left(p_inhalt, 300) !~ '<ABSYS_AUFTRAG' or right(p_inhalt, 60) !~ '</ABSYS_AUFTRAG>\s*$' then raise exception 'Der Rücklauf ist keine vollständige AbSys-Datei.'; end if;
  v_kopf := substring(p_inhalt from '<AA_AUFTRAG>.*?</AA_AUFTRAG>');
  v_nr := substring(v_kopf from '<NR>([^<]{1,40})</NR>');
  if v_nr is null then raise exception 'Auftragsnummer fehlt im Rücklauf.'; end if;
  if substring(v_kopf from '<MITA_NR>(\d{1,6})</MITA_NR>') is distinct from p_monteur then raise exception 'Monteur-Nummer im Rücklauf passt nicht.'; end if;

  -- Wiederholte Übertragung derselben Datei (Funkloch) ist kein Fehler
  select * into v_alt from montage_rueck where datei = p_datei;
  if found then
    if v_alt.inhalt = p_inhalt then return v_alt.id; end if;
    raise exception 'Unter diesem Namen liegt schon ein anderer Rücklauf.';
  end if;

  if p_auftrag_id is null then
    if not tp_ist_buero() then raise exception 'Dieser Auftrag wurde von Hand geladen und ist auf dem Server nicht zugeordnet. Bitte als ZIP speichern.'; end if;
  else
    select * into v_auf from xml_eingang where id = p_auftrag_id and richtung = 'export' and bereich = 'auftrag';
    if not found or v_auf.auftrag_nr is distinct from v_nr then raise exception 'Der Auftrag ist auf dem Server nicht vorhanden.'; end if;
    if not tp_ist_buero() and v_auf.monteur_nr is distinct from p_monteur then raise exception 'Der Auftrag gehört zu einem anderen Monteur.'; end if;
  end if;

  select f into v_fehlt from unnest(coalesce(p_fotos, '{}')) f where f !~ '^[A-Z]{3}-[A-Za-z0-9-]{3,70}\.jpg$'
    or not exists (select 1 from storage.objects o where o.bucket_id = 'montage-fotos' and o.name = left(p_datei, -4) || '/' || f) limit 1;
  if v_fehlt is not null then raise exception 'Foto % ist nicht angekommen.', left(v_fehlt, 90); end if;

  insert into montage_rueck (auftrag_id, auftrag_nr, datei, inhalt, fotos, monteur_nr, teil, rest)
  values (p_auftrag_id, v_nr, p_datei, p_inhalt, coalesce(p_fotos, '{}'), p_monteur, coalesce(p_teil, false), case when p_teil then p_rest end) returning montage_rueck.id into v_id;
  return v_id;
end $$;

create or replace function public.montage_stammdaten() returns jsonb language sql stable security definer set search_path = public as $$
  select daten from montage_stamm where id = 1 and tp_betrieb() $$;

create or replace function public.montage_stammdaten_setzen(p_daten jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  if not tp_ist_buero() then raise exception 'Nur das Büro kann Stammdaten freigeben.'; end if;
  if jsonb_typeof(p_daten->'geraete') is distinct from 'array' or jsonb_typeof(p_daten->'raum') is distinct from 'array' then raise exception 'Stammdaten unvollständig.'; end if;
  insert into montage_stamm (id, daten) values (1, p_daten) on conflict (id) do update set daten = excluded.daten, geaendert_am = now();
end $$;

revoke all on function public.montage_meine_nr(), public.montage_ich(), public.montage_pruefe_nr(text), public.montage_auftraege(text), public.montage_abgeben(bigint, text, text, text[], text, boolean, text), public.montage_stammdaten(), public.montage_stammdaten_setzen(jsonb) from public, anon;
grant execute on function public.montage_ich(), public.montage_auftraege(text), public.montage_abgeben(bigint, text, text, text[], text, boolean, text), public.montage_stammdaten(), public.montage_stammdaten_setzen(jsonb) to authenticated;
revoke all on function public.montage_meine_nr(), public.montage_pruefe_nr(text) from authenticated;
