-- Testy k migrácii 0068 (podiel provízie podľa kariérnej úrovne). Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = "VŠETKY TESTY 0068 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000053a01', 'a1@t53'), ('00000000-0000-0000-0000-000000053b01', 'b1@t53'), ('00000000-0000-0000-0000-000000053b02', 'b2@t53');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000053f001', 'T53-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000053a01', '00000000-0000-0000-0000-00000053f001', 'admin', 'Admin T53', 'a1@t53'),
  ('00000000-0000-0000-0000-000000053b01', '00000000-0000-0000-0000-00000053f001', 'broker', 'Maklér 1', 'b1@t53'),
  ('00000000-0000-0000-0000-000000053b02', '00000000-0000-0000-0000-00000053f001', 'broker', 'Maklér 2', 'b2@t53');
insert into clients (id, owner_id, branch_id, full_name, phone, email) values
  ('00000000-0000-0000-0000-00000053d001', '00000000-0000-0000-0000-000000053b01', '00000000-0000-0000-0000-00000053f001', 'Klient T53', '0905 000 053', 'k@t53');
-- Úrovne zo starého CRM (koeficient = podiel makléra).
delete from career_levels;
insert into career_levels (name, min_deals, coefficient) values
  ('Junior', 0, 0.40), ('Maklér', 3, 0.45), ('Senior', 7, 0.51), ('Elitný', 33, 0.99);
-- Päť predaných náborov makléra 1: odmena 4 000 € = 1 predaj, 2 000 € = 0,5 (0088; spolupráca predaj nekráti), 3. nábor má príznak spolupráce.
insert into mandates (id, client_id, broker_id, branch_id, title, status, closed_at, cooperation) values
  ('00000000-0000-0000-0000-00000053e001', '00000000-0000-0000-0000-00000053d001', '00000000-0000-0000-0000-000000053b01', '00000000-0000-0000-0000-00000053f001', 'N1', 'predany', now() - interval '50 days', false),
  ('00000000-0000-0000-0000-00000053e002', '00000000-0000-0000-0000-00000053d001', '00000000-0000-0000-0000-000000053b01', '00000000-0000-0000-0000-00000053f001', 'N2', 'predany', now() - interval '40 days', false),
  ('00000000-0000-0000-0000-00000053e003', '00000000-0000-0000-0000-00000053d001', '00000000-0000-0000-0000-000000053b01', '00000000-0000-0000-0000-00000053f001', 'N3', 'predany', now() - interval '30 days', true),
  ('00000000-0000-0000-0000-00000053e004', '00000000-0000-0000-0000-00000053d001', '00000000-0000-0000-0000-000000053b01', '00000000-0000-0000-0000-00000053f001', 'N4', 'predany', now() - interval '20 days', false),
  ('00000000-0000-0000-0000-00000053e005', '00000000-0000-0000-0000-00000053d001', '00000000-0000-0000-0000-000000053b01', '00000000-0000-0000-0000-00000053f001', 'N5', 'predany', now() - interval '10 days', false);

do $$
declare a uuid := '00000000-0000-0000-0000-000000053a01'; s numeric;
begin
  perform pg_temp.login(a);
  s := record_commission('00000000-0000-0000-0000-00000053e001', null, 4000);
  assert s = 0.40, 'A1 prvý obchod 40 %, je ' || s;
  s := record_commission('00000000-0000-0000-0000-00000053e002', null, 4000);
  assert s = 0.40, 'A2 druhý obchod (pred ním 1) 40 %, je ' || s;
  s := record_commission('00000000-0000-0000-0000-00000053e003', null, 2000);
  assert s = 0.40, 'A3 tretí obchod (pred ním 2) 40 %, je ' || s;
  s := record_commission('00000000-0000-0000-0000-00000053e004', null, 4000);
  assert s = 0.40, 'A4 štvrtý obchod (pred ním 2,5) ešte 40 %, je ' || s;
  s := record_commission('00000000-0000-0000-0000-00000053e005', null, 4000);
  assert s = 0.45, 'A5 piaty obchod (pred ním 3,5) už 45 %, je ' || s;
  assert (select broker_amount from deal_commissions where mandate_id = '00000000-0000-0000-0000-00000053e005') = 1800.00, 'A6 suma 1800';
  assert (select company_amount from deal_commissions where mandate_id = '00000000-0000-0000-0000-00000053e005') = 2200.00, 'A7 zvyšok Rozii';
  -- Ručné percento makléra má prednosť pred úrovňou.
  reset role;
  insert into staff_profiles (staff_id, commission_pct) values ('00000000-0000-0000-0000-000000053b01', 55)
    on conflict (staff_id) do update set commission_pct = 55;
  perform pg_temp.login(a);
  s := record_commission('00000000-0000-0000-0000-00000053e005', null, 4000);
  assert s = 0.55, 'A8 ručné percento 55 %, je ' || s;
  -- Minulé obchody z karty makléra sa rátajú: 7 minulých obchodov = Senior 51 %.
  reset role;
  update staff_profiles set commission_pct = null, past_closed_cases = 7 where staff_id = '00000000-0000-0000-0000-000000053b01';
  perform pg_temp.login(a);
  s := record_commission('00000000-0000-0000-0000-00000053e005', null, 4000);
  assert s = 0.51, 'A9 s minulými obchodmi Senior 51 %, je ' || s;
  -- Koeficient nad 70 % sa zastaví na 70 % (Elitný 0.99 → 0.70).
  reset role;
  update staff_profiles set past_closed_cases = 40 where staff_id = '00000000-0000-0000-0000-000000053b01';
  perform pg_temp.login(a);
  s := record_commission('00000000-0000-0000-0000-00000053e005', null, 4000);
  assert s = 0.70, 'A10 strop 70 %, je ' || s;
  -- Bez koeficientov platí staré pásmo (60 %), nič sa nerozbije.
  reset role;
  update career_levels set coefficient = null; update staff_profiles set past_closed_cases = 0 where staff_id = '00000000-0000-0000-0000-000000053b01';
  perform pg_temp.login(a);
  s := record_commission('00000000-0000-0000-0000-00000053e005', null, 4000);
  assert s = 0.60, 'A11 bez koeficientov staré pásmo, je ' || s;
  reset role;
  -- 0088: váha predaja podľa hrubej odmeny ako v starom CRM.
  assert sale_weight(1999.99) = 0 and sale_weight(2000) = 0.5 and sale_weight(3999.99) = 0.5 and sale_weight(4000) = 1 and sale_weight(null) = 1, 'B1 váhy predaja';
  reset role;
  update staff_profiles set past_closed_cases = 0 where staff_id = '00000000-0000-0000-0000-000000053b01';
  perform pg_temp.login(a);
  assert (select deals from career_status('00000000-0000-0000-0000-000000053b01')) = 4.5, 'B2 4 x 1 + 0,5 = 4,5 (spolupráca nekráti)';
  assert (select deals from career_status_many(array['00000000-0000-0000-0000-000000053b01'::uuid])) = 4.5, 'B3 hromadný stav rovnako';
  perform record_commission('00000000-0000-0000-0000-00000053e004', null, 1000);
  assert (select deals from career_status('00000000-0000-0000-0000-000000053b01')) = 3.5, 'B4 odmena pod 2 000 € sa nepočíta';
  reset role;
  raise notice 'VŠETKY TESTY 0088 PRESLI';
  raise notice 'VŠETKY TESTY 0068 PRESLI';
end $$;
rollback;
