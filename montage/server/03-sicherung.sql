-- MPS Montage-App: laufende Sicherung angefangener Aufträge und gemeinsame Artikel je Liegenschaft.
-- Voraussetzung: 01-montage.sql. Mehrfaches Ausführen ist unschädlich.

-- ───────── Laufende Sicherung ─────────
-- Ein Stand je Monteur und Auftrag. Gelöscht wird er, sobald der Rücklauf in AbSys liegt.
create table if not exists public.montage_sicherung (
  monteur_nr text not null,
  datei text not null,
  auftrag_id bigint references public.xml_eingang(id) on delete set null,
  auftrag_nr text not null,
  geraet text not null,               -- zufällige Kennung des Handys, das zuletzt gesichert hat
  version int not null default 1,
  xml text not null,
  erf jsonb not null,
  fotos text[] not null default '{}',
  teilfix boolean not null default false,  -- vom Büro zurückgegebener Teil
  benutzer_id uuid default auth.uid(),
  geaendert_am timestamptz not null default now(),
  primary key (monteur_nr, datei)
);
create index if not exists montage_sicherung_auftrag on public.montage_sicherung (auftrag_id);
create index if not exists montage_sicherung_nr on public.montage_sicherung (auftrag_nr);
alter table public.montage_sicherung enable row level security;
-- Kein direkter Zugriff, nur über die Funktionen unten
revoke all on public.montage_sicherung from anon, authenticated;

-- Fotos der Sicherung: sicherung/<Monteur-Nummer>/<Foto>. Nur der Monteur selbst und das Büro.
create or replace function public.montage_darf_sicherung(p_name text) returns boolean language sql stable security definer set search_path = public as $$
  select p_name ~ '^sicherung/\d{1,6}/[A-Z]{3}-[A-Za-z0-9-]{3,70}\.jpg$' and tp_betrieb() and (tp_ist_buero() or split_part(p_name, '/', 2) = montage_meine_nr()) $$;
drop policy if exists montage_sicherung_hoch on storage.objects;
create policy montage_sicherung_hoch on storage.objects for insert to authenticated with check (bucket_id = 'montage-fotos' and public.montage_darf_sicherung(name));
drop policy if exists montage_sicherung_lesen on storage.objects;
create policy montage_sicherung_lesen on storage.objects for select to authenticated using (bucket_id = 'montage-fotos' and public.montage_darf_sicherung(name));

-- Antwort: { version, am } · { konflikt, version, am } anderes Handy ist weiter · { xml_fehlt } · { fotos_fehlen: [] }
create or replace function public.montage_sichern(p_monteur text, p_auftrag_id bigint, p_datei text, p_geraet text, p_basis int, p_xml text, p_erf jsonb, p_fotos text[], p_teilfix boolean, p_zwang boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v montage_sicherung; v_auf xml_eingang; v_fehlt text[];
begin
  perform montage_pruefe_nr(p_monteur);
  if coalesce(p_datei, '') !~ '^[A-Z]{3}-[A-Za-z0-9-]{3,40}(_\d{4}(-\d\d){5})?\.XML$' then raise exception 'Unerlaubter Dateiname.'; end if;
  if coalesce(p_geraet, '') !~ '^[a-z0-9]{8,40}$' then raise exception 'Kennung des Geräts fehlt.'; end if;
  if jsonb_typeof(p_erf->'ne') is distinct from 'object' or length(p_erf::text) > 5000000 or length(p_xml) > 15000000 or cardinality(p_fotos) > 3000 then raise exception 'Die Sicherung ist unvollständig oder zu groß.'; end if;
  select * into v_auf from xml_eingang where id = p_auftrag_id and richtung = 'export' and bereich = 'auftrag';
  if not found then raise exception 'Der Auftrag ist auf dem Server nicht vorhanden.'; end if;
  if v_auf.monteur_nr is distinct from p_monteur then raise exception 'Der Auftrag gehört zu einem anderen Monteur.'; end if;
  perform pg_advisory_xact_lock(hashtext('sicherung:' || p_monteur || ':' || p_datei));
  select * into v from montage_sicherung where monteur_nr = p_monteur and datei = p_datei;
  if found and v.geraet <> p_geraet and v.version > coalesce(p_basis, 0) and not coalesce(p_zwang, false) then return jsonb_build_object('konflikt', true, 'version', v.version, 'am', v.geaendert_am); end if;
  if v.datei is null and p_xml is null then return jsonb_build_object('xml_fehlt', true); end if;
  if p_xml is not null and (left(p_xml, 300) !~ '<ABSYS_AUFTRAG' or right(p_xml, 60) !~ '</ABSYS_AUFTRAG>\s*$') then raise exception 'Der Auftrag ist keine vollständige AbSys-Datei.'; end if;
  -- Der Stand darf nur auf Fotos zeigen, die wirklich angekommen sind
  select array_agg(f) into v_fehlt from unnest(coalesce(p_fotos, '{}')) f where not exists (select 1 from storage.objects o where o.bucket_id = 'montage-fotos' and o.name = 'sicherung/' || p_monteur || '/' || f);
  if v_fehlt is not null then return jsonb_build_object('fotos_fehlen', to_jsonb(v_fehlt)); end if;
  insert into montage_sicherung as s (monteur_nr, datei, auftrag_id, auftrag_nr, geraet, xml, erf, fotos, teilfix)
    values (p_monteur, p_datei, p_auftrag_id, v_auf.auftrag_nr, p_geraet, coalesce(p_xml, v.xml), p_erf, coalesce(p_fotos, '{}'), coalesce(p_teilfix, false))
  on conflict (monteur_nr, datei) do update set auftrag_id = excluded.auftrag_id, geraet = excluded.geraet, version = s.version + 1, xml = excluded.xml, erf = excluded.erf, fotos = excluded.fotos, teilfix = excluded.teilfix, benutzer_id = auth.uid(), geaendert_am = now()
  returning * into v;
  return jsonb_build_object('version', v.version, 'am', v.geaendert_am);
end $$;

create or replace function public.montage_sicherungen(p_monteur text) returns table (datei text, auftrag_id bigint, version int, geraet text, am timestamptz, teilfix boolean) language plpgsql stable security definer set search_path = public as $$
begin
  perform montage_pruefe_nr(p_monteur);
  return query select s.datei, s.auftrag_id, s.version, s.geraet, s.geaendert_am, s.teilfix from montage_sicherung s where s.monteur_nr = p_monteur order by s.geaendert_am desc;
end $$;

create or replace function public.montage_sicherung_holen(p_monteur text, p_datei text) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform montage_pruefe_nr(p_monteur);
  return (select jsonb_build_object('xml', s.xml, 'erf', s.erf, 'version', s.version, 'am', s.geaendert_am, 'teilfix', s.teilfix, 'auftrag_id', s.auftrag_id) from montage_sicherung s where s.monteur_nr = p_monteur and s.datei = p_datei);
end $$;

-- Rücklauf angenommen: Gesendete Nutzeinheiten verlassen die Sicherung, sonst würde ein neues Handy sie noch einmal senden.
-- Rücklauf liegt in AbSys: Die Sicherung des ganzen Auftrags wird gelöscht. Bis dahin kann das Büro ihn noch zurückgeben.
create or replace function public.montage_sicherung_nachfuehren() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.teil then
      update montage_sicherung s set erf = jsonb_set(s.erf, '{ne}', (s.erf->'ne') - new.ne), xml = case when s.teilfix then s.xml else coalesce(new.rest, s.xml) end where s.auftrag_nr = new.auftrag_nr and s.monteur_nr = new.monteur_nr;
      delete from montage_sicherung s where s.auftrag_nr = new.auftrag_nr and s.monteur_nr = new.monteur_nr and s.teilfix and s.erf->'ne' = '{}'::jsonb;
    end if;
  elsif new.status = 'geschrieben' and old.status is distinct from 'geschrieben' and not new.teil then
    delete from montage_sicherung s where s.auftrag_nr = new.auftrag_nr and s.monteur_nr = new.monteur_nr and s.geaendert_am <= new.erstellt_am;
  end if;
  return new;
end $$;
drop trigger if exists montage_sicherung_rueck on public.montage_rueck;
create trigger montage_sicherung_rueck after insert or update of status on public.montage_rueck for each row execute function public.montage_sicherung_nachfuehren();

-- Für die Edge Function: liefert Fotos, die zu keiner Sicherung mehr gehören. Frisch hochgeladene bleiben einen Tag, ihr Stand kann noch folgen.
create or replace function public.montage_sicherung_muell() returns setof text language plpgsql security definer set search_path = public as $$
begin
  delete from montage_sicherung where geaendert_am < now() - interval '90 days';
  return query select o.name::text from storage.objects o where o.bucket_id = 'montage-fotos' and o.name like 'sicherung/%' and o.created_at < now() - interval '1 day'
    and not exists (select 1 from montage_sicherung s where s.monteur_nr = split_part(o.name, '/', 2) and split_part(o.name, '/', 3) = any(s.fotos)) limit 200;
end $$;

-- ───────── Artikel der Liegenschaft ─────────
create table if not exists public.montage_artikel (
  nr bigint generated always as identity,
  anlage text not null,
  typ text not null,
  w text not null check (w in ('ein', 'aus')),
  key text not null,
  fest boolean not null default false,
  grund text,
  bez text,                           -- Adresse der Liegenschaft für die Büroseite
  geaendert_von uuid default auth.uid(),
  geaendert_am timestamptz not null default now(),
  primary key (anlage, typ, w, key)
);
alter table public.montage_artikel enable row level security;
revoke all on public.montage_artikel from anon, authenticated;

-- Änderungen { a, t, w, k, was: dazu|weg|fest, g, bez } der Reihe nach übernehmen, dann den Stand liefern.
-- p_anlagen null = alle Liegenschaften (Büroseite)
create or replace function public.montage_artikel_abgleich(p_ops jsonb, p_anlagen text[]) returns jsonb language plpgsql security definer set search_path = public as $$
declare x jsonb;
begin
  if not tp_betrieb() then raise exception 'Ihr Zugang ist noch nicht freigegeben.'; end if;
  if p_anlagen is null and not tp_ist_buero() then raise exception 'Nur das Büro kann alle Liegenschaften sehen.'; end if;
  if jsonb_typeof(coalesce(p_ops, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_ops, '[]'::jsonb)) > 2000 then raise exception 'Änderungen unlesbar.'; end if;
  for x in select e from jsonb_array_elements(coalesce(p_ops, '[]'::jsonb)) e loop
    -- Unbrauchbare Einträge übergehen, sonst käme ein Handy nie wieder zum Abgleich
    continue when coalesce(x->>'a', '') !~ '^.{1,60}$' or coalesce(x->>'t', '') !~ '^\d{2,5}$' or coalesce(x->>'w', '') not in ('ein', 'aus') or coalesce(x->>'was', '') not in ('dazu', 'weg', 'fest') or length(coalesce(x->>'k', '')) > 80 or (coalesce(x->>'k', '') = '' and x->>'was' <> 'fest');
    if x->>'was' = 'weg' then delete from montage_artikel m where m.anlage = x->>'a' and m.typ = x->>'t' and m.w = x->>'w' and m.key = x->>'k'; continue; end if;
    if x->>'was' = 'fest' then update montage_artikel m set fest = false, geaendert_von = auth.uid(), geaendert_am = now() where m.anlage = x->>'a' and m.typ = x->>'t' and m.w = x->>'w' and m.fest and m.key <> coalesce(x->>'k', ''); end if;
    continue when coalesce(x->>'k', '') = '';
    insert into montage_artikel as m (anlage, typ, w, key, fest, grund, bez) values (x->>'a', x->>'t', x->>'w', x->>'k', x->>'was' = 'fest', nullif(left(x->>'g', 300), ''), left(x->>'bez', 200))
    on conflict (anlage, typ, w, key) do update set fest = m.fest or excluded.fest, grund = coalesce(excluded.grund, m.grund), bez = coalesce(excluded.bez, m.bez), geaendert_von = auth.uid(), geaendert_am = now()
      where (excluded.fest and not m.fest) or (excluded.grund is not null and excluded.grund is distinct from m.grund);
  end loop;
  return (select coalesce(jsonb_agg(jsonb_build_object('a', m.anlage, 't', m.typ, 'w', m.w, 'k', m.key, 'f', m.fest, 'g', m.grund, 'bez', m.bez, 'am', m.geaendert_am, 'von', coalesce(nullif(b.name, ''), 'Unbekannt')) order by m.nr), '[]'::jsonb)
    from montage_artikel m left join lateral (select u.name from benutzer u where u.user_id = m.geaendert_von limit 1) b on true where p_anlagen is null or m.anlage = any(p_anlagen));
end $$;

revoke all on function public.montage_darf_sicherung(text), public.montage_sichern(text, bigint, text, text, int, text, jsonb, text[], boolean, boolean), public.montage_sicherungen(text), public.montage_sicherung_holen(text, text), public.montage_sicherung_nachfuehren(), public.montage_sicherung_muell(), public.montage_artikel_abgleich(jsonb, text[]) from public, anon, authenticated;
grant execute on function public.montage_darf_sicherung(text), public.montage_sichern(text, bigint, text, text, int, text, jsonb, text[], boolean, boolean), public.montage_sicherungen(text), public.montage_sicherung_holen(text, text), public.montage_artikel_abgleich(jsonb, text[]) to authenticated;
do $$ begin if exists (select 1 from pg_roles where rolname = 'service_role') then
  grant execute on function public.montage_sicherung_muell() to service_role; grant all on public.montage_sicherung, public.montage_artikel to service_role; end if; end $$;
