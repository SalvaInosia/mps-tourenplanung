-- MPS Montage-App: Nutzergruppen und Heizungsdaten je Liegenschaft.
-- Voraussetzung: 01-montage.sql. Mehrfaches Ausführen ist unschädlich. Ändert keine vorhandenen Daten.
create table if not exists public.montage_gruppe (
  id bigint generated always as identity primary key,
  anlage text not null check (anlage ~ '^.{1,60}$'),
  adr text,
  art text not null check (art in ('ww', 'hk', 'fbh', 'ges', 'son', 'boi')),
  bez text not null default '',        -- z. B. Vorderhaus, nötig bei mehreren gleichen Gruppen
  nr text not null default '',         -- Zählernummer ohne führende Nullen, leer = noch nicht bekannt
  quelle text,                         -- Auftrag, aus dem die Zuordnung stammt; leer = im Büro angelegt
  von uuid default auth.uid(),
  am timestamptz not null default now()
);
create unique index if not exists montage_gruppe_eindeutig on public.montage_gruppe (anlage, art, lower(bez));
create table if not exists public.montage_heizung (
  anlage text primary key check (anlage ~ '^.{1,60}$'),
  adr text,
  gk_hz numeric check (gk_hz between 0 and 100),
  gk_ww numeric check (gk_ww between 0 and 100),
  beginn date,
  von uuid default auth.uid(),
  am timestamptz not null default now()
);
alter table public.montage_gruppe enable row level security; alter table public.montage_heizung enable row level security;
revoke all on public.montage_gruppe, public.montage_heizung from anon, authenticated;

-- Lesen. Der Monteur nennt die Liegenschaften seiner Aufträge, das Büro bekommt mit null alle und dazu die Adressen aus den Aufträgen.
create or replace function public.montage_gruppen(p_anlagen text[]) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not tp_betrieb() then raise exception 'Ihr Zugang ist noch nicht freigegeben.'; end if;
  if p_anlagen is null and not tp_ist_buero() then raise exception 'Nur das Büro kann alle Liegenschaften sehen.'; end if;
  return jsonb_build_object(
    'hzt', (select k.wert from konfig k where k.schluessel = 'montage_hzt_frei'),
    'gruppen', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'a', g.anlage, 'adr', g.adr, 'art', g.art, 'bez', g.bez, 'nr', g.nr, 'quelle', g.quelle, 'am', g.am) order by g.id), '[]'::jsonb) from montage_gruppe g where p_anlagen is null or g.anlage = any(p_anlagen)),
    'heizung', (select coalesce(jsonb_agg(jsonb_build_object('a', h.anlage, 'adr', h.adr, 'gk_hz', h.gk_hz, 'gk_ww', h.gk_ww, 'beginn', h.beginn)), '[]'::jsonb) from montage_heizung h where p_anlagen is null or h.anlage = any(p_anlagen)),
    'anlagen', case when p_anlagen is null then (select coalesce(jsonb_agg(jsonb_build_object('a', q.a, 'adr', q.adr)), '[]'::jsonb) from (
      select distinct on (x.a) x.a, concat_ws(', ', substring(x.t from '<AL_STREET>([^<]{1,100})'), substring(x.t from '<AL_ORT>([^<]{1,100})')) adr
      from (select left(i.inhalt, 20000) t, substring(left(i.inhalt, 20000) from '<AL_ANLAGE_NR>([^<]{1,60})<') a, i.eingang_am from xml_eingang i where i.bereich = 'auftrag' and i.richtung = 'export') x
      where x.a is not null order by x.a, x.eingang_am desc) q) end);
end $$;

-- Gruppe anlegen (p_id null) oder ändern
create or replace function public.montage_gruppe_setzen(p_id bigint, p_anlage text, p_adr text, p_art text, p_bez text, p_nr text) returns bigint language plpgsql security definer set search_path = public as $$
declare v bigint; v_bez text := left(btrim(coalesce(p_bez, '')), 60); v_nr text := regexp_replace(left(btrim(coalesce(p_nr, '')), 30), '^0+(?=.)', '');
begin
  if not tp_ist_buero() then raise exception 'Nur das Büro kann Nutzergruppen ändern.'; end if;
  if btrim(coalesce(p_anlage, '')) = '' then raise exception 'Liegenschaft fehlt.'; end if;
  if exists (select 1 from montage_gruppe g where g.anlage = p_anlage and g.art = p_art and lower(g.bez) = lower(v_bez) and g.id is distinct from p_id) then raise exception 'Diese Gruppe gibt es schon. Bitte eine Bezeichnung zur Unterscheidung eintragen, z. B. Vorderhaus.'; end if;
  if v_nr <> '' and exists (select 1 from montage_gruppe g where g.anlage = p_anlage and g.nr = v_nr and g.id is distinct from p_id) then raise exception 'Der Zähler % gehört schon zu einer anderen Gruppe.', v_nr; end if;
  if p_id is null then insert into montage_gruppe (anlage, adr, art, bez, nr) values (p_anlage, left(p_adr, 200), p_art, v_bez, v_nr) returning id into v;
  else update montage_gruppe set art = p_art, bez = v_bez, nr = v_nr, quelle = null, von = auth.uid(), am = now() where id = p_id and anlage = p_anlage returning id into v; end if;
  if v is null then raise exception 'Die Gruppe ist nicht mehr da.'; end if;
  return v;
end $$;
create or replace function public.montage_gruppe_weg(p_id bigint) returns void language plpgsql security definer set search_path = public as $$
begin
  if not tp_ist_buero() then raise exception 'Nur das Büro kann Nutzergruppen löschen.'; end if;
  delete from montage_gruppe where id = p_id; if not found then raise exception 'Die Gruppe ist nicht mehr da.'; end if;
end $$;
create or replace function public.montage_heizung_setzen(p_anlage text, p_adr text, p_gk_hz numeric, p_gk_ww numeric, p_beginn date) returns void language plpgsql security definer set search_path = public as $$
begin
  if not tp_ist_buero() then raise exception 'Nur das Büro kann Heizungsdaten ändern.'; end if;
  insert into montage_heizung as h (anlage, adr, gk_hz, gk_ww, beginn) values (p_anlage, left(p_adr, 200), p_gk_hz, p_gk_ww, p_beginn)
  on conflict (anlage) do update set adr = coalesce(excluded.adr, h.adr), gk_hz = excluded.gk_hz, gk_ww = excluded.gk_ww, beginn = excluded.beginn, von = auth.uid(), am = now();
end $$;

-- Zuordnung eines Zählers merken: vorhandene Gruppe bekommt die neue Nummer, sonst entsteht sie. Intern.
create or replace function public.montage_gruppe_merken(p_anlage text, p_adr text, p_id bigint, p_art text, p_bez text, p_nr text, p_quelle text) returns bigint language plpgsql security definer set search_path = public as $$
declare v bigint; v_bez text := left(btrim(coalesce(p_bez, '')), 60); v_nr text := regexp_replace(left(btrim(coalesce(p_nr, '')), 30), '^0+(?=.)', '');
begin
  if btrim(coalesce(p_anlage, '')) = '' or v_nr = '' or coalesce(p_art, '') not in ('ww', 'hk', 'fbh', 'ges', 'son', 'boi') then return null; end if;
  select g.id into v from montage_gruppe g where g.anlage = p_anlage and (g.id = p_id or (p_id is null and g.art = p_art and lower(g.bez) = lower(v_bez)));
  -- Ein Zähler gehört immer nur zu einer Gruppe
  update montage_gruppe g set nr = '', am = now() where g.anlage = p_anlage and g.nr = v_nr and g.id is distinct from v;
  if v is null then insert into montage_gruppe (anlage, adr, art, bez, nr, quelle) values (p_anlage, left(p_adr, 200), p_art, v_bez, v_nr, p_quelle) returning id into v;
  else update montage_gruppe set nr = v_nr, quelle = p_quelle, von = auth.uid(), am = now() where id = v and nr <> v_nr; end if;
  return v;
end $$;

-- Gelb im Büro klären: Antwort in die Gruppe und in den Rückläufer schreiben, die Meldung zu diesem Zähler ist damit erledigt
create or replace function public.montage_gruppe_klaeren(p_rueck bigint, p_nr text, p_gruppe bigint, p_art text, p_bez text) returns void language plpgsql security definer set search_path = public as $$
declare r montage_rueck; h jsonb; v bigint; g montage_gruppe;
begin
  if not tp_ist_buero() then raise exception 'Nur das Büro kann Zuordnungen klären.'; end if;
  select * into r from montage_rueck where id = p_rueck for update;
  if not found or r.status <> 'pruefung' then raise exception 'Dieser Rückläufer wartet nicht mehr auf eine Freigabe. Bitte die Liste aktualisieren.'; end if;
  h := r.erf->'hzr';
  if not exists (select 1 from jsonb_array_elements(coalesce(h->'liste', '[]'::jsonb)) z where z->>'nr' = p_nr) then raise exception 'Der Zähler steht nicht in diesem Rückläufer.'; end if;
  v := montage_gruppe_merken(h->>'anlage', h->>'adr', p_gruppe, p_art, p_bez, p_nr, r.auftrag_nr); select * into g from montage_gruppe where id = v;
  if not found then raise exception 'Zuordnung nicht möglich.'; end if;
  update montage_rueck m set
    erf = jsonb_set(m.erf, '{hzr,liste}', (select jsonb_agg(case when z->>'nr' = p_nr then z || jsonb_build_object('g', g.id, 'art', g.art, 'bez', g.bez, 'buero', true) else z end order by o) from jsonb_array_elements(h->'liste') with ordinality q(z, o))),
    pruefung = (select coalesce(jsonb_agg(p order by o), '[]'::jsonb) from jsonb_array_elements(m.pruefung) with ordinality q(p, o) where not (p->>'art' = 'heizraum' and p->>'nr' = p_nr))
  where m.id = p_rueck;
end $$;

-- Nach der Freigabe (oder sofort, wenn nichts auffällig war) die Zuordnungen für den nächsten Auftrag merken
create or replace function public.montage_gruppen_lernen() returns trigger language plpgsql security definer set search_path = public as $$
declare z jsonb; h jsonb := new.erf->'hzr';
begin
  if new.status <> 'offen' or jsonb_typeof(h->'liste') is distinct from 'array' then return null; end if;
  -- Ein Fehler hier darf nie einen Rückläufer aufhalten
  begin
    for z in select e from jsonb_array_elements(h->'liste') e loop
      -- Zwei Zähler in derselben Gruppe: nicht geklärt, also nichts merken
      continue when exists (select 1 from jsonb_array_elements(h->'liste') y where y->>'nr' <> z->>'nr' and y->>'art' = z->>'art' and lower(coalesce(y->>'bez', '')) = lower(coalesce(z->>'bez', '')));
      perform montage_gruppe_merken(h->>'anlage', h->>'adr', (z->>'g')::bigint, z->>'art', z->>'bez', z->>'nr', new.auftrag_nr);
    end loop;
  exception when others then raise warning 'Nutzergruppen nicht übernommen: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists montage_gruppen_lernen on public.montage_rueck;
create trigger montage_gruppen_lernen after insert or update of status on public.montage_rueck for each row when (new.status = 'offen') execute function public.montage_gruppen_lernen();

revoke all on function public.montage_gruppen(text[]), public.montage_gruppe_setzen(bigint, text, text, text, text, text), public.montage_gruppe_weg(bigint), public.montage_heizung_setzen(text, text, numeric, numeric, date), public.montage_gruppe_merken(text, text, bigint, text, text, text, text), public.montage_gruppe_klaeren(bigint, text, bigint, text, text), public.montage_gruppen_lernen() from public, anon, authenticated;
grant execute on function public.montage_gruppen(text[]), public.montage_gruppe_setzen(bigint, text, text, text, text, text), public.montage_gruppe_weg(bigint), public.montage_heizung_setzen(text, text, numeric, numeric, date), public.montage_gruppe_klaeren(bigint, text, bigint, text, text) to authenticated;
do $$ begin if exists (select 1 from pg_roles where rolname = 'service_role') then grant all on public.montage_gruppe, public.montage_heizung to service_role; end if; end $$;
