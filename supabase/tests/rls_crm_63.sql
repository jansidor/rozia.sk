-- Testy k migrácii 0084 (údaje dokumentov uložené k náboru). Spúšťa sa PO 0084. Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = výsledok "VŠETKY TESTY 0084 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000bf01', 'b1@t63'), ('00000000-0000-0000-0000-00000000bf02', 'b2@t63'), ('00000000-0000-0000-0000-00000000bf03', 'a1@t63');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-0000000af063', 'T63-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-00000000bf01', '00000000-0000-0000-0000-0000000af063', 'broker', 'Maklér 1', 'b1@t63'),
  ('00000000-0000-0000-0000-00000000bf02', '00000000-0000-0000-0000-0000000af063', 'broker', 'Maklér 2', 'b2@t63'),
  ('00000000-0000-0000-0000-00000000bf03', '00000000-0000-0000-0000-0000000af063', 'admin', 'Admin 1', 'a1@t63');
insert into clients (id, source, source_id, full_name, phone, owner_id, branch_id) values
  ('00000000-0000-0000-0000-0000000c0f01', 'manual', null, 'Klient T63', '+421900000063', '00000000-0000-0000-0000-00000000bf01', '00000000-0000-0000-0000-0000000af063');
insert into mandates (id, client_id, broker_id, branch_id, title, transaction, property_type, address) values
  ('00000000-0000-0000-0000-0000000d0f01', '00000000-0000-0000-0000-0000000c0f01', '00000000-0000-0000-0000-00000000bf01', '00000000-0000-0000-0000-0000000af063', 'Dom T63', 'predaj', 'domy', 'Ulica 63');

do $$
declare
  b1 constant uuid := '00000000-0000-0000-0000-00000000bf01';
  b2 constant uuid := '00000000-0000-0000-0000-00000000bf02';
  a1 constant uuid := '00000000-0000-0000-0000-00000000bf03';
  m1 constant uuid := '00000000-0000-0000-0000-0000000d0f01';
  failed boolean;
begin
  -- A. maklér uloží údaje svojho náboru
  perform pg_temp.login(b1);
  assert save_mandate_doc_data(m1, '{"buyer_name":"Ján Kupujúci","buyer_address":"Dlhá 2, Žilina","deposit":"3000"}'::jsonb) = 3, 'A1 uložené 3';
  assert (select data ->> 'buyer_name' from mandate_doc_data where mandate_id = m1) = 'Ján Kupujúci', 'A2 maklér číta';
  -- B. zlúčenie a mazanie prázdnym textom
  assert save_mandate_doc_data(m1, '{"buyer_email":"jan@example.sk","deposit":""}'::jsonb) = 3, 'B1 zlúčené, záloha zmazaná';
  assert (select data ? 'deposit' from mandate_doc_data where mandate_id = m1) = false, 'B2 prázdna hodnota maže kľúč';
  -- C. rodné číslo, doklad, IBAN sa neukladajú
  failed := false; begin perform save_mandate_doc_data(m1, '{"buyer_rc":"850303/1234"}'::jsonb); exception when others then failed := true; end;
  assert failed, 'C1 kľúč rc';
  failed := false; begin perform save_mandate_doc_data(m1, '{"seller_iban":"SK3112000000198742637541"}'::jsonb); exception when others then failed := true; end;
  assert failed, 'C2 kľúč iban';
  failed := false; begin perform save_mandate_doc_data(m1, '{"note":"rc 850303/1234"}'::jsonb); exception when others then failed := true; end;
  assert failed, 'C3 hodnota ako rodné číslo';
  failed := false; begin perform save_mandate_doc_data(m1, '{"note":"SK31 1200 0000 1987 4263 7541"}'::jsonb); exception when others then failed := true; end;
  assert failed, 'C4 hodnota ako IBAN';
  failed := false; begin perform save_mandate_doc_data(m1, '{"Zly Kluc":"x"}'::jsonb); exception when others then failed := true; end;
  assert failed, 'C5 neplatný kľúč';
  -- C6. telefón s 10 číslicami nie je rodné číslo
  assert save_mandate_doc_data(m1, '{"buyer_phone":"0900123456"}'::jsonb) = 4, 'C6 telefón';
  -- D. priamy zápis nejde
  failed := false; begin insert into mandate_doc_data (mandate_id, data) values (m1, '{}'); exception when insufficient_privilege then failed := true; end;
  assert failed, 'D1 priamy zápis zakázaný';
  -- E. cudzí maklér nevidí ani nezapíše
  perform pg_temp.login(b2);
  assert (select count(*) from mandate_doc_data) = 0, 'E1 cudzí maklér nevidí';
  failed := false; begin perform save_mandate_doc_data(m1, '{"x":"y"}'::jsonb); exception when others then failed := true; end;
  assert failed, 'E2 cudzí maklér nezapíše';
  -- F. admin číta
  perform pg_temp.login(a1);
  assert (select count(*) from mandate_doc_data) = 1, 'F1 admin číta';
  -- G. anonymizácia zmaže údaje
  reset role;
  update mandates set anonymized_at = now() where id = m1;
  assert (select count(*) from mandate_doc_data where mandate_id = m1) = 0, 'G1 anonymizácia maže';

  raise notice 'VŠETKY TESTY 0084 PRESLI';
end $$;

rollback;
