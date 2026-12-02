-- Rozia CRM – 0010: správa tímu (pridanie, rola, pobočka, dostupnosť, deaktivácia) a prepínač pridelenia (fáza 1 / fáza 2).
-- Nadväzuje na 0002 až 0009. Len pridáva funkcie (create or replace), nič nemaže ani nemení v údajoch. Bezpečné spustiť opakovane.
-- Každá zmena ide cez funkciu s kontrolou roly a záznamom v audite. Priamy zápis admina (politiky z 0002 a 0005) ostáva, rozhranie ho nepoužíva.

-- ───────── 1. Prepínač pridelenia ─────────
create or replace function set_assignment_mode(p_mode text) returns void
  language plpgsql security definer set search_path = public as
$$
declare before text;
begin
  if not app_is_admin() then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_mode is null or p_mode not in ('manual', 'round_robin') then raise exception 'Neznámy spôsob pridelenia'; end if;
  select value #>> '{}' into before from app_settings where key = 'assignment_mode';
  insert into app_settings (key, value, updated_at) values ('assignment_mode', to_jsonb(p_mode), now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
  perform audit('settings.assignment_mode', 'app_settings', 'assignment_mode', jsonb_build_object('from', before, 'to', p_mode));
end $$;
revoke all on function set_assignment_mode(text) from public, anon;
grant execute on function set_assignment_mode(text) to authenticated;

-- ───────── 2. Pridanie zamestnanca (po pozvánke, účet už je v auth.users) ─────────
create or replace function admin_add_staff(p_user uuid, p_full_name text, p_email text, p_role text, p_branch uuid)
  returns void language plpgsql security definer set search_path = public as
$$
begin
  if not app_is_admin() then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_role is null or p_role not in ('broker', 'admin', 'finance') then raise exception 'Neznáma rola'; end if;
  if p_role = 'broker' and p_branch is null then raise exception 'Maklér musí mať pobočku'; end if;
  if p_branch is not null and not exists (select 1 from branches where id = p_branch and active) then raise exception 'Pobočka neexistuje'; end if;
  if length(trim(coalesce(p_full_name, ''))) = 0 or length(p_full_name) > 120 then raise exception 'Uveďte meno a priezvisko'; end if;
  if not exists (select 1 from auth.users where id = p_user) then raise exception 'Účet neexistuje'; end if;
  if exists (select 1 from staff where id = p_user) then raise exception 'Zamestnanec už existuje'; end if;
  insert into staff (id, branch_id, role, full_name, email)
    values (p_user, p_branch, p_role, trim(p_full_name), lower(trim(coalesce(p_email, (select email from auth.users where id = p_user)))));
  perform audit('staff.add', 'staff', p_user::text, jsonb_build_object('role', p_role, 'branch', p_branch));
end $$;
revoke all on function admin_add_staff(uuid, text, text, text, uuid) from public, anon;
grant execute on function admin_add_staff(uuid, text, text, text, uuid) to authenticated;

-- ───────── 3. Úprava zamestnanca ─────────
-- Poistky: admin nedeaktivuje ani nezníži sám seba (nezamkne sa) a v systéme ostane aspoň jeden aktívny admin.
-- availability: available (dostáva ocenenia), away (neprítomný do dátumu), inactive (dlhodobo mimo, nedostáva ocenenia, ale prihlási sa).
-- active = false: účet sa do CRM neprihlási (odchod z firmy). Rozpracované ocenenia a nábory treba predtým odovzdať; funkcia ich nepresúva.
create or replace function admin_set_staff(p_staff uuid, p_role text, p_branch uuid, p_active boolean,
                                           p_availability text, p_away_until date default null)
  returns void language plpgsql security definer set search_path = public as
$$
declare s staff; me uuid := auth.uid();
begin
  if not app_is_admin() then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into s from staff where id = p_staff for update;
  if not found then raise exception 'Zamestnanec neexistuje'; end if;
  if p_role is null or p_role not in ('broker', 'admin', 'finance') then raise exception 'Neznáma rola'; end if;
  if p_availability is null or p_availability not in ('available', 'away', 'inactive') then raise exception 'Neznámy stav dostupnosti'; end if;
  if p_role = 'broker' and p_branch is null then raise exception 'Maklér musí mať pobočku'; end if;
  if p_branch is not null and not exists (select 1 from branches where id = p_branch and active) then raise exception 'Pobočka neexistuje'; end if;
  if p_staff = me and (p_role <> 'admin' or not coalesce(p_active, false)) then raise exception 'Svoju rolu admina ani účet si nemôžete vypnúť'; end if;
  if s.role = 'admin' and s.active and (p_role <> 'admin' or not coalesce(p_active, false))
     and (select count(*) from staff where role = 'admin' and active and id <> p_staff) = 0 then
    raise exception 'V systéme musí ostať aspoň jeden aktívny admin';
  end if;
  update staff set role = p_role, branch_id = p_branch, active = coalesce(p_active, false), availability = p_availability,
                   away_until = case when p_availability = 'away' then p_away_until end
   where id = p_staff;
  perform audit('staff.update', 'staff', p_staff::text, jsonb_build_object(
    'from', jsonb_build_object('role', s.role, 'branch', s.branch_id, 'active', s.active, 'availability', s.availability),
    'to', jsonb_build_object('role', p_role, 'branch', p_branch, 'active', coalesce(p_active, false), 'availability', p_availability)));
end $$;
revoke all on function admin_set_staff(uuid, text, uuid, boolean, text, date) from public, anon;
grant execute on function admin_set_staff(uuid, text, uuid, boolean, text, date) to authenticated;
