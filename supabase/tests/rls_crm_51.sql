-- Testy k migrácii 0065 (kariérne úrovne). Spúšťa sa PO 0065. Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = výsledok "VŠETKY TESTY 0065 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000065a1', 'a1@t65'), ('00000000-0000-0000-0000-0000000065b1', 'b1@t65'),
  ('00000000-0000-0000-0000-0000000065b2', 'b2@t65');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000065c001', 'T65-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-0000000065a1', '00000000-0000-0000-0000-00000065c001', 'admin', 'Admin T65', 'a1@t65'),
  ('00000000-0000-0000-0000-0000000065b1', '00000000-0000-0000-0000-00000065c001', 'broker', 'Maklér Jeden', 'b1@t65'),
  ('00000000-0000-0000-0000-0000000065b2', '00000000-0000-0000-0000-00000065c001', 'broker', 'Maklér Dva', 'b2@t65');
insert into staff_profiles (staff_id, past_closed_cases) values ('00000000-0000-0000-0000-0000000065b1', 8);
insert into clients (id, owner_id, branch_id, full_name) values
  ('00000000-0000-0000-0000-00000065d001', '00000000-0000-0000-0000-0000000065b1', '00000000-0000-0000-0000-00000065c001', 'Klient T65');
insert into mandates (id, client_id, broker_id, branch_id, title, property_type, transaction, status) values
  ('00000000-0000-0000-0000-00000065e001', '00000000-0000-0000-0000-00000065d001', '00000000-0000-0000-0000-0000000065b1', '00000000-0000-0000-0000-00000065c001', 'Byt 1', 'Byt', 'predaj', 'predany'),
  ('00000000-0000-0000-0000-00000065e002', '00000000-0000-0000-0000-00000065d001', '00000000-0000-0000-0000-0000000065b1', '00000000-0000-0000-0000-00000065c001', 'Byt 2', 'Byt', 'predaj', 'predany'),
  ('00000000-0000-0000-0000-00000065e003', '00000000-0000-0000-0000-00000065d001', '00000000-0000-0000-0000-0000000065b1', '00000000-0000-0000-0000-00000065c001', 'Byt 3', 'Byt', 'predaj', 'aktivny');

do $$
declare
  a constant uuid := '00000000-0000-0000-0000-0000000065a1';
  b1 constant uuid := '00000000-0000-0000-0000-0000000065b1';
  b2 constant uuid := '00000000-0000-0000-0000-0000000065b2';
  l1 uuid; l2 uuid; r record; n int; failed boolean;
begin
  -- A. úrovne spravuje len admin
  perform pg_temp.login(b1);
  failed := false; begin perform save_career_level(null, 'Bronz', 0); exception when others then failed := true; end;
  assert failed, 'A1 maklér úroveň nepridá';
  select count(*) into n from career_levels; assert n = 0, 'A2 žiadne predvyplnené úrovne';
  perform pg_temp.login(a);
  l1 := save_career_level(null, 'Bronz', 0);
  l2 := save_career_level(null, 'Striebro', 10);
  perform save_career_level(null, 'Zlato', 25);
  failed := false; begin perform save_career_level(null, 'bronz', 3); exception when others then failed := true; end;
  assert failed, 'A3 rovnaký názov';
  failed := false; begin perform save_career_level(null, 'Iné', 10); exception when others then failed := true; end;
  assert failed, 'A4 rovnaká hranica';
  failed := false; begin perform save_career_level(null, 'Mínus', -1); exception when others then failed := true; end;
  assert failed, 'A5 záporná hranica';
  perform save_career_level(l2, 'Striebro+', 12);
  select name into r from career_levels where id = l2; assert r.name = 'Striebro+', 'A6 úprava úrovne';

  -- B. kariérny stav: 2 predané + 8 z minulosti = 10 obchodov, aktívny sa nepočíta
  perform pg_temp.login(b1);
  select * into r from career_status(b1);
  assert r.deals = 10, format('B1 počet obchodov %s', r.deals);
  assert r.level_name = 'Bronz' and r.next_name = 'Striebro+' and r.next_min = 12, format('B2 úroveň a ďalšia %s %s', r.level_name, r.next_name);
  perform pg_temp.login(b2);
  select * into r from career_status(b2); assert r.deals = 0 and r.level_name = 'Bronz', 'B3 maklér 2 je na začiatku';
  failed := false; begin perform * from career_status(b1); exception when others then failed := true; end;
  assert failed, 'B4 maklér nevidí stav kolegu';
  perform pg_temp.login(a);
  select * into r from career_status(b1); assert r.deals = 10, 'B5 admin vidí stav makléra';
  reset role; perform set_config('request.jwt.claims', '', true);
  update mandates set status = 'predany' where id = '00000000-0000-0000-0000-00000065e003';
  perform pg_temp.login(a);
  select * into r from career_status(b1); assert r.deals = 11, 'B6 ďalší uzavretý obchod sa započíta';

  -- C. bez úrovní alebo nad najvyššou
  perform delete_career_level(l1);
  select * into r from career_status(b2); assert r.level_name is null and r.next_name is not null, 'C1 pod najnižšou úrovňou';
  reset role; perform set_config('request.jwt.claims', '', true);
  select count(*) into n from audit_log where action like 'career.%'; assert n = 5, format('C2 audit %s', n);
  select count(*) into n from deal_commissions; assert n = 0, 'C3 provízie sa nemenili';
end $$;

select 'VŠETKY TESTY 0065 PRESLI' as vysledok;
rollback;
