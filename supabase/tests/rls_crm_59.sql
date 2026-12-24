-- Testy k migrácii 0079 (pobočky: kontakty a save_branch). Spúšťa sa PO 0079. Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = výsledok "VŠETKY TESTY 0079 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000dd01', 'b1@t59'), ('00000000-0000-0000-0000-00000000dd02', 'a1@t59');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-0000000df059', 'T59-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email, active) values
  ('00000000-0000-0000-0000-00000000dd01', '00000000-0000-0000-0000-0000000df059', 'broker', 'Maklér 1', 'b1@t59', true),
  ('00000000-0000-0000-0000-00000000dd02', '00000000-0000-0000-0000-0000000df059', 'admin', 'Admin 1', 'a1@t59', true);

do $$
declare
  b1 constant uuid := '00000000-0000-0000-0000-00000000dd01';
  a1 constant uuid := '00000000-0000-0000-0000-00000000dd02';
  bid uuid; n int; failed boolean; r record;
begin
  perform pg_temp.login(b1);
  failed := false;
  begin perform save_branch(null, 'T59-Nová', 'Žilina', null, null, null, null); exception when others then failed := true; end;
  assert failed, 'A1 maklér pobočku nepridá';
  select count(*) into n from branches where id = '00000000-0000-0000-0000-0000000df059'; assert n = 1, 'A2 maklér pobočky číta';

  perform pg_temp.login(a1);
  bid := save_branch(null, ' T59-Nová ', 'Žilina', 'Hlavná 1', '01001', '0900 000 000', 'z@t59.test');
  select * into r from branches where id = bid;
  assert r.name = 'T59-Nová' and r.street = 'Hlavná 1' and r.active, 'B1 pobočka sa uloží (orezaný názov)';
  perform save_branch(bid, 'T59-Nová', 'Žilina', '', '', '', '');
  select * into r from branches where id = bid; assert r.street is null and r.phone is null, 'B2 prázdne polia sa vymažú';
  failed := false;
  begin perform save_branch(null, 'T59-Nová', 'Žilina', null, null, null, null); exception when others then failed := true; end;
  assert failed, 'B3 duplicitný názov nejde';
  failed := false;
  begin perform save_branch(null, '  ', 'Žilina', null, null, null, null); exception when others then failed := true; end;
  assert failed, 'B4 prázdny názov nejde';
  failed := false;
  begin perform save_branch(gen_random_uuid(), 'X', 'Y', null, null, null, null); exception when others then failed := true; end;
  assert failed, 'B5 neexistujúca pobočka nejde';
  select count(*) into n from audit_log where entity = 'branch' and entity_id = bid::text; assert n = 2, 'B6 zápis do auditu';

  raise notice 'VŠETKY TESTY 0079 PRESLI';
end $$;
rollback;
