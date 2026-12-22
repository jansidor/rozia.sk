-- Testy k migrácii 0053 (vrátenie ocenenia). Spúšťa sa PO 0053. Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = výsledok "VŠETKY TESTY 0053 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000006b01', 'b1@t40'), ('00000000-0000-0000-0000-000000006b02', 'b2@t40');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000006f022', 'T40-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000006b01', '00000000-0000-0000-0000-00000006f022', 'broker', 'Maklér 1', 'b1@t40'),
  ('00000000-0000-0000-0000-000000006b02', '00000000-0000-0000-0000-00000006f022', 'broker', 'Maklér 2', 'b2@t40');

do $$
declare
  b1 constant uuid := '00000000-0000-0000-0000-000000006b01';
  b2 constant uuid := '00000000-0000-0000-0000-000000006b02';
  br constant uuid := '00000000-0000-0000-0000-00000006f022';
  c1 constant uuid := '00000000-0000-0000-0000-000000006c01';
  v1 constant uuid := '00000000-0000-0000-0000-000000006d01';
  n int; failed boolean; st text; ow uuid;
begin
  insert into clients (id, owner_id, branch_id, full_name, phone, source) values (c1, null, br, 'T40 Klient', '0905 000 111', 'manual');
  insert into valuations (id, client_id, branch_id, source, source_id) values (v1, c1, br, 'test', 't40-1');

  -- A. b1 si ocenenie vezme: klient ide s ním, b2 ho nevidí
  perform pg_temp.login(b1);
  perform claim_unassigned(v1);
  select count(*) into n from clients where id = c1; assert n = 1, 'A1';
  perform pg_temp.login(b2);
  select count(*) into n from clients where id = c1; assert n = 0, 'A2 kolega klienta nevidí';
  begin perform release_valuation(v1); failed := false; exception when others then failed := true; end;
  assert failed, 'A3 cudzie ocenenie sa vrátiť nedá';

  -- B. b1 ho vráti: nepridelené, klient bez majiteľa, b2 ho vidí ako voľné, ale klienta nie
  perform pg_temp.login(b1);
  perform release_valuation(v1);
  reset role;
  select status, (select owner_id from clients where id = c1) into st, ow from valuations where id = v1;
  assert st = 'nepridelene' and ow is null, 'B1';
  perform pg_temp.login(b2);
  select count(*) into n from valuations where id = v1 and status = 'nepridelene'; assert n = 1, 'B2';
  select count(*) into n from clients where id = c1; assert n = 0, 'B3 klient zostáva skrytý';

  -- C. limit 24 h sa vrátením neobnoví
  perform pg_temp.login(b1);
  reset role;
  insert into valuations (id, branch_id, source, source_id) values ('00000000-0000-0000-0000-000000006d02', br, 'test', 't40-2');
  perform pg_temp.login(b1);
  begin perform claim_unassigned('00000000-0000-0000-0000-000000006d02'); failed := false; exception when others then failed := true; end;
  assert failed, 'C1 limit platí aj po vrátení';

  -- D. po vytvorení náboru sa vrátiť nedá
  perform pg_temp.login(b2);
  perform claim_unassigned(v1);
  reset role;
  insert into mandates (client_id, broker_id, valuation_id, branch_id, title) values (c1, b2, v1, br, 'T40 nábor');
  perform pg_temp.login(b2);
  begin perform release_valuation(v1); failed := false; exception when others then failed := true; end;
  assert failed, 'D1';

  raise notice 'VŠETKY TESTY 0053 PRESLI';
end $$;
select 'VŠETKY TESTY 0053 PRESLI';
rollback;
