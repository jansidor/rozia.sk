-- Rozia CRM – 0064: narodeniny kolegov a klientov na Prehľade (najbližších N dní).
-- Nadväzuje na 0002 až 0063. Dátum narodenia kolegu je už v staff_profiles (0058), klienta v clients.birth_date (0002), nové sú dve funkcie.
-- Pravidlá: kolegov vidí každý maklér a admin (len meno a deň, bez roka narodenia), klientov len ich maklér (a admin).
-- Dátum narodenia klienta je nepovinný a do dokumentov sa nikdy nedopĺňa samo. Bezpečné spustiť opakovane.

-- Uloží alebo zmaže dátum narodenia klienta. Maklér len svojho klienta, admin hocijakého. Zmena ide do auditu (bez samotného dátumu).
create or replace function set_client_birth(p_client uuid, p_birth date) returns void
  language plpgsql security definer set search_path = public as
$$
declare c clients;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into c from clients where id = p_client for update;
  if not found or c.anonymized_at is not null then raise exception 'Klient neexistuje'; end if;
  if not app_is_admin() and c.owner_id is distinct from auth.uid() then raise exception 'Klient neexistuje'; end if;
  if p_birth is not null and (p_birth < date '1900-01-01' or p_birth > current_date) then raise exception 'Neplatný dátum narodenia'; end if;
  update clients set birth_date = p_birth, updated_at = now() where id = p_client;
  perform audit('client.birth', 'clients', p_client::text, jsonb_build_object('set', p_birth is not null));
end $$;
revoke all on function set_client_birth(uuid, date) from public, anon, authenticated;
grant execute on function set_client_birth(uuid, date) to authenticated;

-- Najbližšie narodeniny do p_days dní (0 až 30) vrátane dneška. Deň 29. 2. sa v nepriestupnom roku slávi 28. 2.
create or replace function upcoming_birthdays(p_days int default 7)
  returns table (kind text, who text, on_date date, entity_id uuid)
  language plpgsql stable security definer set search_path = public as
$$
declare d int := least(greatest(coalesce(p_days, 7), 0), 30); today date := (now() at time zone 'Europe/Bratislava')::date;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  return query
  with src as (
    select 'kolega'::text as k, s.full_name as w, p.birth_date as b, s.id as e
      from staff s join staff_profiles p on p.staff_id = s.id
     where s.active and p.birth_date is not null and s.id <> auth.uid()
    union all
    select 'klient', c.full_name, c.birth_date, c.id
      from clients c
     where c.birth_date is not null and c.anonymized_at is null and (app_is_admin() or c.owner_id = auth.uid())
  ), nxt as (
    select k, w, e,
           case when extract(month from b) = 2 and extract(day from b) = 29 and not (extract(year from t.y) % 4 = 0 and (extract(year from t.y) % 100 <> 0 or extract(year from t.y) % 400 = 0))
                then make_date(extract(year from t.y)::int, 2, 28)
                else make_date(extract(year from t.y)::int, extract(month from b)::int, extract(day from b)::int) end as this_year,
           b
      from src, lateral (select today as y) t
  ), fixed as (
    select k, w, e,
           case when this_year >= today then this_year
                else case when extract(month from b) = 2 and extract(day from b) = 29 and not ((extract(year from this_year) + 1)::int % 4 = 0 and ((extract(year from this_year) + 1)::int % 100 <> 0 or (extract(year from this_year) + 1)::int % 400 = 0))
                          then make_date(extract(year from this_year)::int + 1, 2, 28)
                          else make_date(extract(year from this_year)::int + 1, extract(month from b)::int, extract(day from b)::int) end end as nd
      from nxt
  )
  select f.k, f.w, f.nd, f.e from fixed f where f.nd <= today + d order by f.nd, f.w;
end $$;
revoke all on function upcoming_birthdays(int) from public, anon, authenticated;
grant execute on function upcoming_birthdays(int) to authenticated;
