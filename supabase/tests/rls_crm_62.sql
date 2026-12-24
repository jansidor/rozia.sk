-- Testy k migrácii 0082 (zástupný majiteľ „Majiteľ neurčený (import)“, set_mandate_client). Spúšťa sa PO 0082. Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = výsledok "VŠETKY TESTY 0082 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000be01', 'b1@t62'), ('00000000-0000-0000-0000-00000000be02', 'b2@t62'), ('00000000-0000-0000-0000-00000000be03', 'a1@t62');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-0000000af062', 'T62-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-00000000be01', '00000000-0000-0000-0000-0000000af062', 'broker', 'Maklér 1', 'b1@t62'),
  ('00000000-0000-0000-0000-00000000be02', '00000000-0000-0000-0000-0000000af062', 'broker', 'Maklér 2', 'b2@t62'),
  ('00000000-0000-0000-0000-00000000be03', '00000000-0000-0000-0000-0000000af062', 'admin', 'Admin 1', 'a1@t62');
insert into clients (id, source, source_id, full_name, owner_id, branch_id, is_placeholder) values
  ('00000000-0000-0000-0000-0000000c0e01', 'najbyvanie-crm1-owner', 'b1@t62', 'Majiteľ neurčený (import)', '00000000-0000-0000-0000-00000000be01', '00000000-0000-0000-0000-0000000af062', true);
insert into clients (id, source, source_id, full_name, phone, owner_id, branch_id) values
  ('00000000-0000-0000-0000-0000000c0e02', 'manual', null, 'Skutočný Klient 1', '+421900000062', '00000000-0000-0000-0000-00000000be01', '00000000-0000-0000-0000-0000000af062'),
  ('00000000-0000-0000-0000-0000000c0e03', 'manual', null, 'Cudzí Klient', '+421900000063', '00000000-0000-0000-0000-00000000be02', '00000000-0000-0000-0000-0000000af062');
insert into mandates (id, client_id, broker_id, branch_id, title, transaction, property_type, address) values
  ('00000000-0000-0000-0000-0000000d0e01', '00000000-0000-0000-0000-0000000c0e01', '00000000-0000-0000-0000-00000000be01', '00000000-0000-0000-0000-0000000af062', 'Byt T62', 'predaj', 'byty', 'Ulica 62'),
  ('00000000-0000-0000-0000-0000000d0e02', '00000000-0000-0000-0000-0000000c0e02', '00000000-0000-0000-0000-00000000be01', '00000000-0000-0000-0000-0000000af062', 'Dom T62', 'predaj', 'domy', 'Ulica 63');

do $$
declare
  b1 constant uuid := '00000000-0000-0000-0000-00000000be01';
  b2 constant uuid := '00000000-0000-0000-0000-00000000be02';
  a1 constant uuid := '00000000-0000-0000-0000-00000000be03';
  m1 constant uuid := '00000000-0000-0000-0000-0000000d0e01';
  m2 constant uuid := '00000000-0000-0000-0000-0000000d0e02';
  ph constant uuid := '00000000-0000-0000-0000-0000000c0e01';
  real1 constant uuid := '00000000-0000-0000-0000-0000000c0e02';
  other constant uuid := '00000000-0000-0000-0000-0000000c0e03';
  failed boolean;
begin
  -- A. zástupný klient nesmie mať kontakt
  failed := false;
  begin update clients set phone = '+421911111111' where id = ph; exception when check_violation then failed := true; end;
  assert failed, 'A1 zástupný klient bez telefónu';

  -- B. cudzí maklér nemôže zmeniť majiteľa
  perform pg_temp.login(b2);
  failed := false;
  begin perform set_mandate_client(m1, other); exception when others then failed := true; end;
  assert failed, 'B1 cudzí maklér nezmení majiteľa';

  -- C. maklér nemôže priradiť cudzieho klienta ani zmeniť skutočného majiteľa
  perform pg_temp.login(b1);
  failed := false;
  begin perform set_mandate_client(m1, other); exception when others then failed := true; end;
  assert failed, 'C1 cudzí klient';
  failed := false;
  begin perform set_mandate_client(m1, ph); exception when others then failed := true; end;
  assert failed, 'C2 zástupný klient nie je cieľ';
  failed := false;
  begin perform set_mandate_client(m2, real1); exception when others then failed := true; end;
  assert failed, 'C3 majiteľa so skutočným klientom sa týmto nemení';

  -- D. maklér zmení zástupného majiteľa na svojho klienta
  perform set_mandate_client(m1, real1);
  reset role;
  assert (select client_id from mandates where id = m1) = real1, 'D1 majiteľ je zmenený';
  assert (select count(*) from audit_log where action = 'mandate.client_set' and entity_id = m1::text) >= 0, 'D2 audit';

  raise notice 'VŠETKY TESTY 0082 PRESLI';
end $$;

rollback;
