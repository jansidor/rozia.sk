-- Testy k migrácii 0063 (tipéri). Spúšťa sa PO 0063. Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = výsledok "VŠETKY TESTY 0063 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000063a1', 'a1@t63'), ('00000000-0000-0000-0000-0000000063b1', 'b1@t63'),
  ('00000000-0000-0000-0000-0000000063b2', 'b2@t63'), ('00000000-0000-0000-0000-0000000063f1', 'f1@t63');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000063c001', 'T63-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-0000000063a1', '00000000-0000-0000-0000-00000063c001', 'admin', 'Admin T63', 'a1@t63'),
  ('00000000-0000-0000-0000-0000000063b1', '00000000-0000-0000-0000-00000063c001', 'broker', 'Maklér Jeden', 'b1@t63'),
  ('00000000-0000-0000-0000-0000000063b2', '00000000-0000-0000-0000-00000063c001', 'broker', 'Maklér Dva', 'b2@t63'),
  ('00000000-0000-0000-0000-0000000063f1', null, 'finance', 'Financie T63', 'f1@t63');
insert into clients (id, owner_id, branch_id, full_name) values
  ('00000000-0000-0000-0000-00000063d001', '00000000-0000-0000-0000-0000000063b1', '00000000-0000-0000-0000-00000063c001', 'Klient T63');
insert into mandates (id, client_id, broker_id, branch_id, title, property_type, transaction) values
  ('00000000-0000-0000-0000-00000063e001', '00000000-0000-0000-0000-00000063d001', '00000000-0000-0000-0000-0000000063b1', '00000000-0000-0000-0000-00000063c001', 'Byt T63', 'Byt', 'predaj');

do $$
declare
  a constant uuid := '00000000-0000-0000-0000-0000000063a1';
  b1 constant uuid := '00000000-0000-0000-0000-0000000063b1';
  b2 constant uuid := '00000000-0000-0000-0000-0000000063b2';
  f constant uuid := '00000000-0000-0000-0000-0000000063f1';
  m1 constant uuid := '00000000-0000-0000-0000-00000063e001';
  t_ext uuid; t_ext2 uuid; t_col uuid; t_col2 uuid; failed boolean; n int; r mandates;
begin
  -- A. pridanie tipéra
  perform pg_temp.login(b1);
  t_ext := add_tipper('externy', '  Peter Novák ', null, 'peter@example.test');
  t_ext2 := add_tipper('externy', 'peter novák');
  assert t_ext = t_ext2, 'A1 rovnaké meno externého sa nezdvojí';
  t_col := add_tipper('kolega', null, b2);
  t_col2 := add_tipper('kolega', 'ľubovoľné meno', b2);
  assert t_col = t_col2, 'A2 rovnaký kolega sa nezdvojí';
  select count(*) into n from tippers where kind = 'kolega' and full_name = 'Maklér Dva';
  assert n = 1, 'A3 meno kolegu je z jeho účtu';
  failed := false; begin perform add_tipper('kolega', null, f); exception when others then failed := true; end;
  assert failed, 'A4 tipérom kolegom nemôže byť rola Financie';
  failed := false; begin perform add_tipper('externy', 'x'); exception when others then failed := true; end;
  assert failed, 'A5 príliš krátke meno';
  failed := false; begin insert into tippers (kind, full_name) values ('externy', 'Priamy zápis'); exception when others then failed := true; end;
  assert failed, 'A6 priamy zápis do tabuľky nejde';
  perform pg_temp.login(f);
  select count(*) into n from tippers; assert n = 0, 'A7 Financie tipérov nevidia';
  failed := false; begin perform add_tipper('externy', 'Fin Tipér'); exception when others then failed := true; end;
  assert failed, 'A8 Financie tipéra nepridajú';

  -- B. priradenie k prípadu
  perform pg_temp.login(b1);
  perform save_case_terms(m1, false, 100, true, 10, t_ext);
  select * into r from mandates where id = m1;
  assert r.tipper_id = t_ext and r.tip and r.tip_pct = 10, 'B1 tipér a percento sú na prípade';
  perform save_case_terms(m1, false, 100, false, 0, t_ext);
  select * into r from mandates where id = m1;
  assert r.tipper_id is null and not r.tip and r.tip_pct = 0, 'B2 bez tipérstva sa tipér odpojí';
  failed := false; begin perform save_case_terms(m1, false, 100, true, 10, gen_random_uuid()); exception when others then failed := true; end;
  assert failed, 'B3 neexistujúci tipér';
  perform save_case_terms(m1, false, 100, true, 5, null);
  select * into r from mandates where id = m1;
  assert r.tip and r.tipper_id is null, 'B4 tipérstvo bez priradeného tipéra ostáva platné';
  perform pg_temp.login(b2);
  failed := false; begin perform save_case_terms(m1, false, 100, true, 5, t_ext); exception when others then failed := true; end;
  assert failed, 'B5 cudzí maklér nemení prípad';

  -- C. vypnutie tipéra (admin)
  perform pg_temp.login(b1);
  failed := false; begin perform set_tipper_active(t_ext, false); exception when others then failed := true; end;
  assert failed, 'C1 maklér tipéra nevypne';
  perform save_case_terms(m1, false, 100, true, 10, t_ext);
  perform pg_temp.login(a);
  perform set_tipper_active(t_ext, false);
  perform pg_temp.login(b1);
  perform save_case_terms(m1, false, 100, true, 12, t_ext);
  select * into r from mandates where id = m1;
  assert r.tipper_id = t_ext and r.tip_pct = 12, 'C2 vypnutý tipér ostáva na starom prípade';
  perform save_case_terms(m1, false, 100, false, 0, null);
  failed := false; begin perform save_case_terms(m1, false, 100, true, 12, t_ext); exception when others then failed := true; end;
  assert failed, 'C3 vypnutého tipéra už nejde pridať na prípad';
  perform add_tipper('externy', 'Peter Novák');
  perform save_case_terms(m1, false, 100, true, 12, t_ext);
  select count(*) into n from tippers where active and id = t_ext;
  assert n = 1, 'C4 opätovné pridanie tipéra ho zapne';
  reset role; perform set_config('request.jwt.claims', '', true);
  select count(*) into n from audit_log where action in ('tipper.added', 'tipper.active'); assert n >= 3, 'C5 audit tipérov';
end $$;

select 'VŠETKY TESTY 0063 PRESLI' as vysledok;
rollback;
