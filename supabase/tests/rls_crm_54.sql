-- Testy k migrácii 0069 (past_closed_cases desatinné). Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = "VŠETKY TESTY 0069 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000054a01', 'a1@t54'), ('00000000-0000-0000-0000-000000054b01', 'b1@t54');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000054f001', 'T54-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000054a01', '00000000-0000-0000-0000-00000054f001', 'admin', 'Admin T54', 'a1@t54'),
  ('00000000-0000-0000-0000-000000054b01', '00000000-0000-0000-0000-00000054f001', 'broker', 'Maklér 1', 'b1@t54');
delete from career_levels;
insert into career_levels (name, min_deals, coefficient) values ('Junior', 0, 0.40), ('Maklér', 3, 0.45);

do $$
declare a uuid := '00000000-0000-0000-0000-000000054a01'; b uuid := '00000000-0000-0000-0000-000000054b01';
  v numeric; failed boolean; lvl text;
begin
  -- A1 admin uloží 2,5 cez admin_set_staff_profile.
  perform pg_temp.login(a);
  perform admin_set_staff_profile(b, 'Maklér 1', '', null, '', '', '', '', '', '', '', 2.5, null, null, null);
  reset role;
  select past_closed_cases into v from staff_profiles where staff_id = b;
  assert v = 2.5, 'A1 uložené 2,5, je ' || v;
  -- A2 úroveň pri 2,5 je ešte Junior, pri 3 Maklér.
  perform pg_temp.login(b);
  select level_name into lvl from career_status(b);
  assert lvl = 'Junior', 'A2 pri 2,5 Junior, je ' || lvl;
  perform set_my_profile('Maklér 1', '', null, '', '', '', '', '', '', '', 3);
  select level_name into lvl from career_status(b);
  assert lvl = 'Maklér', 'A3 pri 3 Maklér, je ' || lvl;
  -- A4 záporné a príliš veľké číslo sa odmietne.
  failed := false; begin perform set_my_profile('Maklér 1', '', null, '', '', '', '', '', '', '', -0.5); exception when check_violation then failed := true; end;
  assert failed, 'A4 záporné číslo sa odmietne';
  failed := false; begin perform set_my_profile('Maklér 1', '', null, '', '', '', '', '', '', '', 100001); exception when check_violation then failed := true; end;
  assert failed, 'A5 príliš veľké číslo sa odmietne';
  reset role;
  raise notice 'VŠETKY TESTY 0069 PRESLI';
end $$;
rollback;
