-- Rozia CRM – 0063: evidencia tipérov (externý človek alebo kolega) s väzbou na obchodný prípad.
-- Nadväzuje na 0002 až 0062. Pridáva tabuľku tippers, stĺpec mandates.tipper_id a nový podpis save_case_terms.
-- Percento tipérstva ostáva v mandates.tip_pct (0056), prepočet odmeny sa nemení. Tipér sa k prípadu len priradí.
-- Starý podpis save_case_terms (bez tipéra) sa nahrádza; existujúce nábory s tipérstvom bez tipéra ostávajú platné.
-- Bezpečné spustiť opakovane.

create table if not exists tippers (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('externy', 'kolega')),
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  staff_id uuid references staff (id) on delete set null,
  contact text check (contact is null or char_length(contact) <= 200),
  active boolean not null default true,
  created_by uuid references staff (id) on delete set null,
  created_at timestamptz not null default now(),
  check (kind <> 'kolega' or staff_id is not null)
);
create unique index if not exists tippers_staff_uq on tippers (staff_id) where staff_id is not null;
create index if not exists tippers_created_by_idx on tippers (created_by) where created_by is not null;
alter table tippers enable row level security;
drop policy if exists "staff read tippers" on tippers;
create policy "staff read tippers" on tippers for select to authenticated using (app_role() in ('broker', 'admin'));
-- Zápis len cez funkcie nižšie.

alter table mandates add column if not exists tipper_id uuid references tippers (id) on delete set null;
create index if not exists mandates_tipper_idx on mandates (tipper_id) where tipper_id is not null;

-- Pridá tipéra. Kolega: p_staff je aktívny maklér alebo admin, meno sa vezme z jeho účtu. Externý: meno a voliteľný kontakt.
-- Rovnaký kolega alebo rovnaké meno externého (bez ohľadu na veľkosť písmen) sa nezdvojí, vráti sa existujúci záznam.
create or replace function add_tipper(p_kind text, p_name text, p_staff uuid default null, p_contact text default null) returns uuid
  language plpgsql security definer set search_path = public as
$$
declare v_name text := btrim(coalesce(p_name, '')); v_contact text := nullif(btrim(coalesce(p_contact, '')), ''); s staff; t tippers; new_id uuid;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_kind is null or p_kind not in ('externy', 'kolega') then raise exception 'Neplatný druh tipéra'; end if;
  if v_contact is not null and char_length(v_contact) > 200 then raise exception 'Kontakt je príliš dlhý'; end if;
  if p_kind = 'kolega' then
    select * into s from staff where id = p_staff and active and role in ('broker', 'admin');
    if not found then raise exception 'Kolega neexistuje'; end if;
    select * into t from tippers where staff_id = s.id;
    if found then
      if not t.active then update tippers set active = true where id = t.id; end if;
      return t.id;
    end if;
    insert into tippers (kind, full_name, staff_id, created_by) values ('kolega', s.full_name, s.id, auth.uid()) returning id into new_id;
  else
    if char_length(v_name) < 2 or char_length(v_name) > 120 then raise exception 'Zadajte meno tipéra'; end if;
    select * into t from tippers where kind = 'externy' and lower(full_name) = lower(v_name) limit 1;
    if found then
      if not t.active then update tippers set active = true where id = t.id; end if;
      return t.id;
    end if;
    insert into tippers (kind, full_name, contact, created_by) values ('externy', v_name, v_contact, auth.uid()) returning id into new_id;
  end if;
  perform audit('tipper.added', 'tippers', new_id::text, jsonb_build_object('kind', p_kind));
  return new_id;
end $$;
revoke all on function add_tipper(text, text, uuid, text) from public, anon, authenticated;
grant execute on function add_tipper(text, text, uuid, text) to authenticated;

-- Admin tipéra vypne alebo zapne. Vypnutý sa neponúka pri novom prípade, na starých ostáva.
create or replace function set_tipper_active(p_id uuid, p_active boolean) returns void
  language plpgsql security definer set search_path = public as
$$
begin
  if not app_is_admin() then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_active is null then raise exception 'Chýba hodnota'; end if;
  update tippers set active = p_active where id = p_id;
  if not found then raise exception 'Tipér neexistuje'; end if;
  perform audit('tipper.active', 'tippers', p_id::text, jsonb_build_object('active', p_active));
end $$;
revoke all on function set_tipper_active(uuid, boolean) from public, anon, authenticated;
grant execute on function set_tipper_active(uuid, boolean) to authenticated;

-- save_case_terms s tipérom. Tipér sa uloží len pri zapnutom tipérstve; vypnutý tipér sa dá ponechať len ak je už na prípade.
drop function if exists save_case_terms(uuid, boolean, numeric, boolean, numeric);
create or replace function save_case_terms(p_mandate uuid, p_cooperation boolean, p_share numeric, p_tip boolean, p_tip_pct numeric, p_tipper uuid default null)
  returns void language plpgsql security definer set search_path = public as
$$
declare m mandates; v_share numeric := coalesce(p_share, 100); v_tip numeric := coalesce(p_tip_pct, 0); v_tipper uuid := case when p_tip then p_tipper else null end;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_cooperation is null or p_tip is null then raise exception 'Chýba hodnota'; end if;
  select * into m from mandates where id = p_mandate for update;
  if not found or m.anonymized_at is not null then raise exception 'Nábor neexistuje'; end if;
  if not app_is_admin() then
    if m.broker_id <> auth.uid() then raise exception 'Nábor neexistuje'; end if;
    if m.status <> 'aktivny' then raise exception 'Uzavretý nábor mení už len admin'; end if;
  end if;
  if p_cooperation and (v_share <= 0 or v_share > 100) then raise exception 'Neplatný podiel spolupráce'; end if;
  if p_tip and (v_tip < 0 or v_tip > 100) then raise exception 'Neplatné tipérstvo'; end if;
  if v_tipper is not null and v_tipper is distinct from m.tipper_id
     and not exists (select 1 from tippers where id = v_tipper and active) then
    raise exception 'Tipér neexistuje';
  end if;
  update mandates
     set cooperation = p_cooperation, cooperation_share = case when p_cooperation then v_share else 100 end,
         tip = p_tip, tip_pct = case when p_tip then v_tip else 0 end, tipper_id = v_tipper, updated_at = now()
   where id = p_mandate;
  perform audit('mandate.case_terms', 'mandates', p_mandate::text,
    jsonb_build_object('cooperation', p_cooperation, 'share', v_share, 'tip', p_tip, 'tip_pct', v_tip, 'tipper', v_tipper));
end $$;
revoke all on function save_case_terms(uuid, boolean, numeric, boolean, numeric, uuid) from public, anon, authenticated;
grant execute on function save_case_terms(uuid, boolean, numeric, boolean, numeric, uuid) to authenticated;
