-- Rozia CRM – 0065: kariérne úrovne makléra (názov a hranica počtu uzavretých obchodov) a kariérny stav.
-- Nadväzuje na 0002 až 0064. Úrovne nastavuje admin (žiadne nie sú predvyplnené: názvy a hranice určí Radovan).
-- Kariérny stav = počet uzavretých obchodov v Rozii (nábory v stave predaný) + obchody z minulosti (staff_profiles.past_closed_cases, 0058).
-- Úroveň je najvyššia, ktorej hranica je splnená. Funkcie nemenia žiadnu províziu ani pásma 60/70 % (0018), len zobrazujú stav.
-- Bezpečné spustiť opakovane.

create table if not exists career_levels (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 60),
  min_deals int not null check (min_deals between 0 and 100000),
  created_at timestamptz not null default now(),
  unique (name),
  unique (min_deals)
);
alter table career_levels enable row level security;
drop policy if exists "staff read career levels" on career_levels;
create policy "staff read career levels" on career_levels for select to authenticated using (app_role() in ('broker', 'admin'));
-- Zápis len cez funkcie nižšie.

-- Admin pridá úroveň (p_id null) alebo zmení existujúcu.
create or replace function save_career_level(p_id uuid, p_name text, p_min int) returns uuid
  language plpgsql security definer set search_path = public as
$$
declare n text := btrim(coalesce(p_name, '')); new_id uuid := p_id;
begin
  if not app_is_admin() then raise exception 'Nedostatočné oprávnenie'; end if;
  if char_length(n) < 2 or char_length(n) > 60 then raise exception 'Názov úrovne má mať 2 až 60 znakov'; end if;
  if p_min is null or p_min < 0 or p_min > 100000 then raise exception 'Neplatná hranica úrovne'; end if;
  if exists (select 1 from career_levels where lower(name) = lower(n) and id is distinct from p_id) then raise exception 'Úroveň s týmto názvom už existuje'; end if;
  if exists (select 1 from career_levels where min_deals = p_min and id is distinct from p_id) then raise exception 'Úroveň s touto hranicou už existuje'; end if;
  if p_id is null then
    insert into career_levels (name, min_deals) values (n, p_min) returning id into new_id;
  else
    update career_levels set name = n, min_deals = p_min where id = p_id;
    if not found then raise exception 'Úroveň neexistuje'; end if;
  end if;
  perform audit('career.level_saved', 'career_levels', new_id::text, jsonb_build_object('name', n, 'min', p_min));
  return new_id;
end $$;
revoke all on function save_career_level(uuid, text, int) from public, anon, authenticated;
grant execute on function save_career_level(uuid, text, int) to authenticated;

create or replace function delete_career_level(p_id uuid) returns void
  language plpgsql security definer set search_path = public as
$$
begin
  if not app_is_admin() then raise exception 'Nedostatočné oprávnenie'; end if;
  delete from career_levels where id = p_id;
  if not found then raise exception 'Úroveň neexistuje'; end if;
  perform audit('career.level_deleted', 'career_levels', p_id::text);
end $$;
revoke all on function delete_career_level(uuid) from public, anon, authenticated;
grant execute on function delete_career_level(uuid) to authenticated;

-- Kariérny stav makléra: seba vidí každý maklér, hocikoho admin.
create or replace function career_status(p_staff uuid)
  returns table (deals int, level_name text, level_min int, next_name text, next_min int)
  language plpgsql stable security definer set search_path = public as
$$
declare total int;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_staff is distinct from auth.uid() and not app_is_admin() then raise exception 'Nedostatočné oprávnenie'; end if;
  total := (select count(*) from mandates where broker_id = p_staff and status = 'predany' and anonymized_at is null)::int
         + coalesce((select past_closed_cases from staff_profiles where staff_id = p_staff), 0);
  return query
  select total,
         (select l.name from career_levels l where l.min_deals <= total order by l.min_deals desc limit 1),
         (select l.min_deals from career_levels l where l.min_deals <= total order by l.min_deals desc limit 1),
         (select l.name from career_levels l where l.min_deals > total order by l.min_deals limit 1),
         (select l.min_deals from career_levels l where l.min_deals > total order by l.min_deals limit 1);
end $$;
revoke all on function career_status(uuid) from public, anon, authenticated;
grant execute on function career_status(uuid) to authenticated;
