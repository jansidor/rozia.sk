-- Testy k migrácii 0066 (komunikačné kanály). Spúšťa sa PO 0066. Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = výsledok "VŠETKY TESTY 0066 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000066a1', 'a1@t66'), ('00000000-0000-0000-0000-0000000066b1', 'b1@t66'),
  ('00000000-0000-0000-0000-0000000066b2', 'b2@t66'), ('00000000-0000-0000-0000-0000000066f1', 'f1@t66'),
  ('00000000-0000-0000-0000-0000000066c1', 'l1@t66');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000066c001', 'T66-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-0000000066a1', '00000000-0000-0000-0000-00000066c001', 'admin', 'Admin T66', 'a1@t66'),
  ('00000000-0000-0000-0000-0000000066b1', '00000000-0000-0000-0000-00000066c001', 'broker', 'Maklér Jeden', 'b1@t66'),
  ('00000000-0000-0000-0000-0000000066b2', '00000000-0000-0000-0000-00000066c001', 'broker', 'Maklér Dva', 'b2@t66'),
  ('00000000-0000-0000-0000-0000000066f1', null, 'finance', 'Účtovník T66', 'f1@t66'),
  ('00000000-0000-0000-0000-0000000066c1', null, 'lawyer', 'Právnik T66', 'l1@t66');
insert into clients (id, owner_id, branch_id, full_name) values
  ('00000000-0000-0000-0000-00000066d001', '00000000-0000-0000-0000-0000000066b1', '00000000-0000-0000-0000-00000066c001', 'Klient T66');
insert into mandates (id, client_id, broker_id, branch_id, title, property_type, transaction) values
  ('00000000-0000-0000-0000-00000066e001', '00000000-0000-0000-0000-00000066d001', '00000000-0000-0000-0000-0000000066b1', '00000000-0000-0000-0000-00000066c001', 'Byt 1', 'Byt', 'predaj'),
  ('00000000-0000-0000-0000-00000066e002', '00000000-0000-0000-0000-00000066d001', '00000000-0000-0000-0000-0000000066b1', '00000000-0000-0000-0000-00000066c001', 'Byt 2 bez žiadosti', 'Byt', 'predaj');
insert into mandate_files (mandate_id, kind, storage_path, original_name, mime, size_bytes, uploaded_by)
  values ('00000000-0000-0000-0000-00000066e001', 'lv', 'x/lv.pdf', 'lv.pdf', 'application/pdf', 1000, '00000000-0000-0000-0000-0000000066b1');
insert into legal_requests (mandate_id, contract_kind, requested_by) values ('00000000-0000-0000-0000-00000066e001', 'kupna', '00000000-0000-0000-0000-0000000066b1');

do $$
declare
  a constant uuid := '00000000-0000-0000-0000-0000000066a1';
  b1 constant uuid := '00000000-0000-0000-0000-0000000066b1';
  b2 constant uuid := '00000000-0000-0000-0000-0000000066b2';
  f constant uuid := '00000000-0000-0000-0000-0000000066f1';
  l constant uuid := '00000000-0000-0000-0000-0000000066c1';
  m1 constant uuid := '00000000-0000-0000-0000-00000066e001';
  m2 constant uuid := '00000000-0000-0000-0000-00000066e002';
  n int; failed boolean; r record;
begin
  -- A. maklér píše do všetkých troch kanálov, protistrana dostane upozornenie
  perform pg_temp.login(b1);
  perform post_mandate_message(m1, 'manazer', 'Môžeme znížiť cenu?');
  perform post_mandate_message(m1, 'pravnik', 'Prosím zmluvu do piatku');
  perform post_mandate_message(m1, 'uctovnik', 'Kedy príde odmena?');
  reset role; perform set_config('request.jwt.claims', '', true);
  select count(*) into n from notifications where kind = 'sprava' and staff_id = a; assert n = 1, 'A1 admin dostal upozornenie z kanála manažéra';
  select count(*) into n from notifications where kind = 'sprava' and staff_id = l; assert n = 1, 'A2 právnik dostal upozornenie';
  select count(*) into n from notifications where kind = 'sprava' and staff_id = f; assert n = 1, 'A3 účtovník dostal upozornenie';
  select count(*) into n from notifications where kind = 'sprava' and staff_id = b1; assert n = 0, 'A4 autor upozornenie nedostane';

  -- B. kto čo vidí
  perform pg_temp.login(b1);
  select count(*) into n from list_mandate_messages(m1, 'pravnik'); assert n = 1, 'B1 maklér číta svoj kanál';
  select count(*) into n from list_mandate_messages(m1, 'uctovnik') where mine and author_name = 'Maklér Jeden'; assert n = 1, 'B2 vlastná správa s menom';
  perform pg_temp.login(b2);
  failed := false; begin perform * from list_mandate_messages(m1, 'pravnik'); exception when others then failed := true; end;
  assert failed, 'B3 cudzí maklér nečíta';
  failed := false; begin perform post_mandate_message(m1, 'pravnik', 'hoci čo'); exception when others then failed := true; end;
  assert failed, 'B4 cudzí maklér nepíše';
  perform pg_temp.login(l);
  select count(*) into n from list_mandate_messages(m1, 'pravnik'); assert n = 1, 'B5 právnik číta kanál právnika';
  failed := false; begin perform * from list_mandate_messages(m1, 'uctovnik'); exception when others then failed := true; end;
  assert failed, 'B6 právnik nečíta kanál účtovníka';
  failed := false; begin perform * from list_mandate_messages(m2, 'pravnik'); exception when others then failed := true; end;
  assert failed, 'B7 právnik nečíta nábor bez žiadosti';
  perform pg_temp.login(f);
  select count(*) into n from list_mandate_messages(m1, 'uctovnik'); assert n = 1, 'B8 účtovník číta svoj kanál';
  failed := false; begin perform * from list_mandate_messages(m1, 'manazer'); exception when others then failed := true; end;
  assert failed, 'B9 účtovník nečíta kanál manažéra';
  failed := false; begin perform * from mandate_messages; exception when others then failed := true; end;
  assert failed, 'B10 tabuľku nikto nečíta priamo';
  perform pg_temp.login(a);
  select count(*) into n from list_mandate_messages(m1, 'manazer'); assert n = 1, 'B11 admin číta kanál manažéra';

  -- C. odpoveď protistrany upozorní makléra, pravidlá obsahu
  perform pg_temp.login(l);
  perform post_mandate_message(m1, 'pravnik', 'Hotovo, pozrite dokumenty');
  perform pg_temp.login(f);
  perform post_mandate_message(m1, 'uctovnik', 'Do konca mesiaca');
  perform pg_temp.login(a);
  perform post_mandate_message(m1, 'manazer', 'Súhlasím');
  reset role; perform set_config('request.jwt.claims', '', true);
  select count(*) into n from notifications where kind = 'sprava' and staff_id = b1; assert n = 3, format('C1 maklér dostal 3 odpovede, má %s', n);
  perform pg_temp.login(b1);
  failed := false; begin perform post_mandate_message(m1, 'pravnik', '   '); exception when others then failed := true; end;
  assert failed, 'C2 prázdna správa';
  failed := false; begin perform post_mandate_message(m1, 'pravnik', 'Rodné číslo 800101/1234'); exception when others then failed := true; end;
  assert failed, 'C3 rodné číslo v správe';
  failed := false; begin perform post_mandate_message(m1, 'iny', 'x'); exception when others then failed := true; end;
  assert failed, 'C4 neznámy kanál';
  select * into r from list_mandate_messages(m1, 'pravnik') limit 1; assert r.body = 'Hotovo, pozrite dokumenty', 'C5 najnovšia správa je prvá';
end $$;

select 'VŠETKY TESTY 0066 PRESLI' as vysledok;
rollback;
