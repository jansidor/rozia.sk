-- Rozia CRM – 0067: Prehľad podľa starého CRM (karta pozície, počet nehnuteľností, meniny).
-- Nadväzuje na 0002 až 0066. Nič nemaže, údaje ostávajú. Bezpečné spustiť opakovane.
-- Koeficient úrovne je len na zobrazenie (napr. 0.4 → 0.45 ako v starom CRM). Províziu a pásma 60/70 % (0018) nemení.

alter table career_levels add column if not exists coefficient numeric(4, 3) check (coefficient is null or (coefficient > 0 and coefficient <= 1));

-- Úroveň s koeficientom: nová verzia funkcie nahrádza starú (3 parametre).
drop function if exists save_career_level(uuid, text, int);
create or replace function save_career_level(p_id uuid, p_name text, p_min int, p_coef numeric default null) returns uuid
  language plpgsql security definer set search_path = public as
$$
declare n text := btrim(coalesce(p_name, '')); new_id uuid := p_id;
begin
  if not app_is_admin() then raise exception 'Nedostatočné oprávnenie'; end if;
  if char_length(n) < 2 or char_length(n) > 60 then raise exception 'Názov úrovne má mať 2 až 60 znakov'; end if;
  if p_min is null or p_min < 0 or p_min > 100000 then raise exception 'Neplatná hranica úrovne'; end if;
  if p_coef is not null and (p_coef <= 0 or p_coef > 1) then raise exception 'Koeficient má byť väčší ako 0 a najviac 1'; end if;
  if exists (select 1 from career_levels where lower(name) = lower(n) and id is distinct from p_id) then raise exception 'Úroveň s týmto názvom už existuje'; end if;
  if exists (select 1 from career_levels where min_deals = p_min and id is distinct from p_id) then raise exception 'Úroveň s touto hranicou už existuje'; end if;
  if p_id is null then
    insert into career_levels (name, min_deals, coefficient) values (n, p_min, p_coef) returning id into new_id;
  else
    update career_levels set name = n, min_deals = p_min, coefficient = p_coef where id = p_id;
    if not found then raise exception 'Úroveň neexistuje'; end if;
  end if;
  perform audit('career.level_saved', 'career_levels', new_id::text, jsonb_build_object('name', n, 'min', p_min, 'coef', p_coef));
  return new_id;
end $$;
revoke all on function save_career_level(uuid, text, int, numeric) from public, anon, authenticated;
grant execute on function save_career_level(uuid, text, int, numeric) to authenticated;

-- Kariérny stav aj s koeficientmi (zmenil sa návratový typ, preto drop).
drop function if exists career_status(uuid);
create or replace function career_status(p_staff uuid)
  returns table (deals int, level_name text, level_min int, next_name text, next_min int, level_coef numeric, next_coef numeric)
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
         (select l.min_deals from career_levels l where l.min_deals > total order by l.min_deals limit 1),
         (select l.coefficient from career_levels l where l.min_deals <= total order by l.min_deals desc limit 1),
         (select l.coefficient from career_levels l where l.min_deals > total order by l.min_deals limit 1);
end $$;
revoke all on function career_status(uuid) from public, anon, authenticated;
grant execute on function career_status(uuid) to authenticated;

-- Celkový počet aktívnych náborov v kancelárii: len číslo, maklér nevidí cudzie nábory.
create or replace function office_active_mandates() returns int
  language plpgsql stable security definer set search_path = public as
$$
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  return (select count(*) from mandates where status = 'aktivny' and anonymized_at is null)::int;
end $$;
revoke all on function office_active_mandates() from public, anon, authenticated;
grant execute on function office_active_mandates() to authenticated;

-- Meniny: tabuľku naplní správca jednorazovo (export zo starého CRM, tabuľka meniny). Kým je prázdna, riadok sa na Prehľade nezobrazí.
create table if not exists name_days (
  month int not null check (month between 1 and 12),
  day int not null check (day between 1 and 31),
  names text not null check (char_length(names) between 1 and 200),
  primary key (month, day)
);
alter table name_days enable row level security;
drop policy if exists "staff read name days" on name_days;
create policy "staff read name days" on name_days for select to authenticated using (app_role() in ('broker', 'admin'));
