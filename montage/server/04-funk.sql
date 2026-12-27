-- MPS Montage-App: Funkschlüssel (AES) je Hersteller oder je Gerät.
-- Voraussetzung: 01-montage.sql. Mehrfaches Ausführen ist unschädlich.
-- Vollständige Schlüssel gibt nur montage_funk_bund heraus, und zwar zum Entschlüsseln in der App. Alle Listen zeigen nur die letzten vier Stellen.
create table if not exists public.montage_funk_key (
  id bigint generated always as identity primary key,
  h text not null default '' check (h ~ '^([A-Z]{3})?$'),    -- Hersteller-Kürzel aus dem Funk, z. B. QDS. Leer nur bei Geräten.
  nr text not null default '' check (nr ~ '^(\d{8})?$'),     -- leer = Masterkey des Herstellers
  k text not null check (k ~ '^[0-9A-F]{32}$'),
  von uuid default auth.uid(),
  am timestamptz not null default now(),
  check (h <> '' or nr <> '')
);
create unique index if not exists montage_funk_key_master on public.montage_funk_key (h, k) where nr = '';
create unique index if not exists montage_funk_key_geraet on public.montage_funk_key (nr, h) where nr <> '';
alter table public.montage_funk_key enable row level security;
revoke all on public.montage_funk_key from anon, authenticated;

-- [{ h, nr, k }] speichern. Vorhandene Geräteschlüssel ersetzt nur das Büro, und nur mit p_ersetzen.
create or replace function public.montage_funk_setzen(p_liste jsonb, p_ersetzen boolean) returns jsonb language plpgsql security definer set search_path = public as $$
declare x jsonb; v_h text; v_nr text; v_k text; v_alt text; n_neu int := 0; n_gleich int := 0; n_ers int := 0; v_ab text[] := '{}';
begin
  if not tp_betrieb() then raise exception 'Ihr Zugang ist noch nicht freigegeben.'; end if;
  if coalesce(p_ersetzen, false) and not tp_ist_buero() then raise exception 'Nur das Büro kann Schlüssel ersetzen.'; end if;
  if jsonb_typeof(p_liste) is distinct from 'array' or jsonb_array_length(p_liste) > 5000 then raise exception 'Liste unlesbar oder zu lang.'; end if;
  for x in select e from jsonb_array_elements(p_liste) e loop
    v_h := upper(coalesce(x->>'h', '')); v_nr := coalesce(x->>'nr', ''); v_k := upper(coalesce(x->>'k', ''));
    if v_h !~ '^([A-Z]{3})?$' or v_nr !~ '^(\d{8})?$' or v_k !~ '^[0-9A-F]{32}$' or (v_h = '' and v_nr = '') then raise exception 'Ein Schlüssel ist ungültig (Gerät %).', coalesce(nullif(left(v_nr, 20), ''), 'ohne Nummer'); end if;
    if v_nr = '' then
      insert into montage_funk_key (h, k) values (v_h, v_k) on conflict do nothing;
      if found then n_neu := n_neu + 1; else n_gleich := n_gleich + 1; end if; continue;
    end if;
    insert into montage_funk_key (h, nr, k) values (v_h, v_nr, v_k) on conflict do nothing;
    if found then n_neu := n_neu + 1; continue; end if;
    select f.k into v_alt from montage_funk_key f where f.nr = v_nr and f.h = v_h;
    if v_alt = v_k then n_gleich := n_gleich + 1;
    elsif coalesce(p_ersetzen, false) then update montage_funk_key f set k = v_k, von = auth.uid(), am = now() where f.nr = v_nr and f.h = v_h; n_ers := n_ers + 1;
    else v_ab := v_ab || v_nr; end if;
  end loop;
  return jsonb_build_object('neu', n_neu, 'gleich', n_gleich, 'ersetzt', n_ers, 'abweichend', to_jsonb(v_ab));
end $$;

-- Anzeige: alle Masterkeys, Anzahl der Geräteschlüssel je Hersteller, Geräte nur auf Suche. Nie mehr als vier Stellen.
create or replace function public.montage_funk_liste(p_suche text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_s text := regexp_replace(coalesce(p_suche, ''), '\D', '', 'g');
begin
  if not tp_betrieb() then raise exception 'Ihr Zugang ist noch nicht freigegeben.'; end if;
  return jsonb_build_object(
    'master', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'h', f.h, 'ende', right(f.k, 4), 'am', f.am, 'von', (select coalesce(nullif(b.name, ''), 'Unbekannt') from benutzer b where b.user_id = f.von limit 1)) order by f.h, f.id), '[]'::jsonb) from montage_funk_key f where f.nr = ''),
    'anzahl', (select coalesce(jsonb_object_agg(q.h, q.n), '{}'::jsonb) from (select f.h, count(*) n from montage_funk_key f where f.nr <> '' group by f.h) q),
    'geraete', (select coalesce(jsonb_agg(q.j), '[]'::jsonb) from (select jsonb_build_object('id', f.id, 'h', f.h, 'nr', f.nr, 'ende', right(f.k, 4), 'am', f.am, 'von', (select coalesce(nullif(b.name, ''), 'Unbekannt') from benutzer b where b.user_id = f.von limit 1)) j
      from montage_funk_key f where length(v_s) >= 3 and f.nr like '%' || v_s || '%' order by f.nr limit 100) q));
end $$;

create or replace function public.montage_funk_weg(p_id bigint) returns void language plpgsql security definer set search_path = public as $$
begin
  if not tp_ist_buero() then raise exception 'Nur das Büro kann Schlüssel löschen.'; end if;
  delete from montage_funk_key where id = p_id; if not found then raise exception 'Der Schlüssel ist nicht mehr da.'; end if;
end $$;

-- Zum Entschlüsseln: Masterkeys und nur die Schlüssel der genannten Geräte
create or replace function public.montage_funk_bund(p_nrn text[]) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not tp_betrieb() then raise exception 'Ihr Zugang ist noch nicht freigegeben.'; end if;
  if cardinality(p_nrn) > 5000 then raise exception 'Zu viele Geräte auf einmal.'; end if;
  return jsonb_build_object('master', (select coalesce(jsonb_agg(jsonb_build_object('h', f.h, 'k', f.k) order by f.id desc), '[]'::jsonb) from montage_funk_key f where f.nr = ''),
    'geraet', (select coalesce(jsonb_agg(jsonb_build_object('h', f.h, 'nr', f.nr, 'k', f.k) order by f.h desc), '[]'::jsonb) from montage_funk_key f where f.nr <> '' and f.nr = any(coalesce(p_nrn, '{}'))));
end $$;

revoke all on function public.montage_funk_setzen(jsonb, boolean), public.montage_funk_liste(text), public.montage_funk_weg(bigint), public.montage_funk_bund(text[]) from public, anon, authenticated;
grant execute on function public.montage_funk_setzen(jsonb, boolean), public.montage_funk_liste(text), public.montage_funk_weg(bigint), public.montage_funk_bund(text[]) to authenticated;
do $$ begin if exists (select 1 from pg_roles where rolname = 'service_role') then grant all on public.montage_funk_key to service_role; end if; end $$;
