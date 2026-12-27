-- MPS Montage-App: Schätzzähler für Messstellen ohne Zähler, Liste im Büro zum Abhaken.
-- Voraussetzung: 01-montage.sql. Mehrfaches Ausführen ist unschädlich. Keine neuen Tabellen: gemerkt wird im Rückläufer der Montage-App.
create or replace function public.montage_ohne_liste() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not tp_ist_buero() then raise exception 'Nur das Büro kann die Schätzzähler sehen.'; end if;
  return (select coalesce(jsonb_agg(q.j order by q.offen desc, q.id desc, q.nr), '[]'::jsonb) from (
    select r.id, o->>'nr' nr, o->>'angelegt' is null offen, jsonb_build_object('rueck', r.id, 'auftrag', r.auftrag_nr, 'a', substring(r.inhalt from '<AL_ANLAGE_NR>([^<]{1,60})<'), 'adr', concat_ws(', ', substring(r.inhalt from '<AL_STREET>([^<]{1,100})<'), substring(r.inhalt from '<AL_ORT>([^<]{1,100})<')),
      'ne', n.key, 'da', r.eingelesen_am is not null or r.ohne_xml, 'angelegt', o->>'angelegt', 'o', o - 'fotos' - 'uid' - 'ok') j
    from montage_rueck r cross join lateral jsonb_each(case when jsonb_typeof(r.erf->'ne') = 'object' then r.erf->'ne' else '{}'::jsonb end) n
      cross join lateral jsonb_array_elements(case when jsonb_typeof(n.value->'ohne') = 'array' then n.value->'ohne' else '[]'::jsonb end) o
    where r.status in ('offen', 'geschrieben') order by 3 desc, 1 desc limit 500) q);
end $$;
create or replace function public.montage_ohne_angelegt(p_rueck bigint, p_ne text, p_nr text, p_da boolean) returns void language plpgsql security definer set search_path = public as $$
declare l jsonb;
begin
  if not tp_ist_buero() then raise exception 'Nur das Büro kann Schätzzähler abhaken.'; end if;
  select r.erf->'ne'->p_ne->'ohne' into l from montage_rueck r where r.id = p_rueck and r.status in ('offen', 'geschrieben') for update;
  if jsonb_typeof(l) is distinct from 'array' or not exists (select 1 from jsonb_array_elements(l) o where o->>'nr' = p_nr) then raise exception 'Dieser Schätzzähler ist nicht mehr in der Liste. Bitte aktualisieren.'; end if;
  update montage_rueck set erf = jsonb_set(erf, array['ne', p_ne, 'ohne'], (select jsonb_agg(case when o->>'nr' <> p_nr then o when p_da then o || jsonb_build_object('angelegt', now()) else o - 'angelegt' end order by i) from jsonb_array_elements(l) with ordinality q(o, i))) where id = p_rueck;
end $$;
revoke all on function public.montage_ohne_liste(), public.montage_ohne_angelegt(bigint, text, text, boolean) from public, anon, authenticated;
grant execute on function public.montage_ohne_liste(), public.montage_ohne_angelegt(bigint, text, text, boolean) to authenticated;
