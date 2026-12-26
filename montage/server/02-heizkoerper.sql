-- Heizkörper-Bibliothek: lernt aus Rückläufern (Maße) und AbSys-Exporten (Bewertung, Feld HKB_T).
-- Ohne Kundenbezug: keine Liegenschaft, keine Nutzeinheit, keine Gerätenummer. Tabellen der Tourenplanung werden nur gelesen.
create table if not exists public.montage_hk_mass (
  id bigint generated always as identity primary key,
  grp text not null, art text not null, hoch text not null default '', tief text not null default '',
  g text not null default '', h text not null default '', i text not null default '', fm text not null default '', hersteller text not null default '', modell text not null default ''
);
create table if not exists public.montage_hk_wert (
  grp text not null, art text not null, lang text not null, hoch text not null, tief text not null, g text not null default '',
  cmid text not null, hersteller text not null default '', modell text not null default '', hkv text not null default '', faktor numeric, watt numeric,
  primary key (grp, art, lang, hoch, tief, g, cmid, hkv)
);
create table if not exists public.montage_hk_gelesen (quelle text primary key, am timestamptz not null default now(), fehler text);
alter table public.montage_hk_mass enable row level security;
alter table public.montage_hk_wert enable row level security;
alter table public.montage_hk_gelesen enable row level security;
revoke all on public.montage_hk_mass, public.montage_hk_wert, public.montage_hk_gelesen from anon, authenticated;

create or replace function public.montage_hk_feld(k xml, tag text) returns text language sql immutable set search_path = pg_catalog as $$
  select coalesce(btrim(replace((xpath('/*/' || tag || '/text()', k))[1]::text, '&amp;', '&')), '') $$;
create or replace function public.montage_hk_tb(t text, nr text) returns text language sql immutable set search_path = pg_catalog as $$
  select replace(coalesce(btrim(substring(t from '(?:^|;)TB' || nr || '=([^;]*)')), ''), ',', '.') $$;

create or replace function public.montage_hk_lies(p_quelle text, p_inhalt text) returns void language plpgsql security definer set search_path = public as $$
declare v_x xml; v_fehler text;
begin
  begin
    if p_inhalt like '%<AA_HKM%' or p_inhalt like '%<HKB_T>%' then
      v_x := regexp_replace(p_inhalt, '^[^<]*<\?xml[^>]*\?>', '')::xml;
      insert into montage_hk_mass (grp, art, hoch, tief, g, h, i, fm, hersteller, modell)
      select montage_hk_feld(k, 'HKM_GRP'), montage_hk_feld(k, 'HKM_ART'), montage_hk_feld(k, 'HKM_HOCH'), montage_hk_feld(k, 'HKM_TIEF'), montage_hk_feld(k, 'HKM_FDG'), montage_hk_feld(k, 'HKM_FDH'),
        montage_hk_feld(k, 'HKM_FDI'), montage_hk_feld(k, 'HKM_FM'), montage_hk_feld(k, 'HKM_FDJ'), montage_hk_feld(k, 'HKM_MODELL')
      from unnest(xpath('//AA_HKM', v_x)) k where p_quelle not like 'e%' and montage_hk_feld(k, 'HKM_GRP') <> '' and montage_hk_feld(k, 'HKM_ART') <> '';
      insert into montage_hk_wert (grp, art, lang, hoch, tief, g, cmid, hersteller, modell, hkv, faktor, watt)
      select montage_hk_tb(t, '01'), montage_hk_tb(t, '02'), montage_hk_tb(t, '03'), montage_hk_tb(t, '04'), montage_hk_tb(t, '05'), montage_hk_tb(t, '06'), montage_hk_tb(t, '09'), montage_hk_tb(t, '07'), montage_hk_tb(t, '08'), hkv,
        nullif(substring(montage_hk_tb(t, '10') from '^\d+(?:\.\d+)?$'), '')::numeric, nullif(substring(montage_hk_tb(t, '12') from '^\d+(?:\.\d+)?$'), '')::numeric
      from (select distinct on (montage_hk_tb(t, '01'), montage_hk_tb(t, '02'), montage_hk_tb(t, '03'), montage_hk_tb(t, '04'), montage_hk_tb(t, '05'), montage_hk_tb(t, '06'), montage_hk_tb(t, '09'), hkv) t, hkv from (select montage_hk_feld(k, 'HKB_T') t, montage_hk_feld(k, 'HERSTZ') hkv from unnest(xpath('//AA_METER[HKB_T]', v_x)) k) q) r where montage_hk_tb(t, '09') <> ''
      on conflict (grp, art, lang, hoch, tief, g, cmid, hkv) do update set hersteller = excluded.hersteller, modell = excluded.modell, faktor = excluded.faktor, watt = excluded.watt;
    end if;
  exception when others then v_fehler := left(sqlerrm, 200); end;
  insert into montage_hk_gelesen (quelle, fehler) values (p_quelle, v_fehler) on conflict (quelle) do nothing;
end $$;

-- Liest nur, was seit dem letzten Mal neu ist. Maße kommen nur aus Rückläufern (jeder einmal), Bewertungen aus beiden Richtungen
create or replace function public.montage_hk_lernen(p_max int default 40) returns int language plpgsql security definer set search_path = public as $$
declare v record; n int := 0;
begin
  if not pg_try_advisory_xact_lock(hashtext('montage_hk_lernen')) then return 0; end if;
  for v in select * from (
      select case e.richtung when 'import' then 'x' else 'e' end || e.id quelle, e.inhalt from xml_eingang e where e.bereich = 'auftrag' and not exists (select 1 from montage_hk_gelesen g where g.quelle in ('x' || e.id, 'e' || e.id))
        and not (e.richtung = 'import' and exists (select 1 from montage_rueck r where r.datei = e.datei))
      union all
      select 'r' || r.id, r.inhalt from montage_rueck r where r.status in ('offen', 'geschrieben') and not r.ohne_xml and not exists (select 1 from montage_hk_gelesen g where g.quelle = 'r' || r.id)) q limit p_max
  loop perform montage_hk_lies(v.quelle, v.inhalt); n := n + 1; end loop;
  return n;
end $$;

create or replace function public.montage_heizkoerper() returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not tp_betrieb() then raise exception 'Keine Berechtigung.'; end if;
  begin perform montage_hk_lernen(); exception when others then null; end;
  return jsonb_build_object(
    'mass', (select coalesce(jsonb_agg(jsonb_build_array(grp, art, hoch, tief, g, h, i, fm, hersteller, modell, n)), '[]') from (select grp, art, hoch, tief, g, h, i, fm, hersteller, modell, count(*) n from montage_hk_mass group by 1,2,3,4,5,6,7,8,9,10) q),
    'wert', (select coalesce(jsonb_agg(jsonb_build_array(grp, art, hoch, tief, g, cmid, hersteller, modell)), '[]') from (select distinct grp, art, hoch, tief, g, cmid, hersteller, modell from montage_hk_wert) q));
end $$;
revoke all on function public.montage_hk_feld(xml, text), public.montage_hk_tb(text, text), public.montage_hk_lies(text, text), public.montage_hk_lernen(int), public.montage_heizkoerper() from public, anon, authenticated;
grant execute on function public.montage_heizkoerper() to authenticated;
