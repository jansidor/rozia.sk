-- Testy k migrácii 0061 (úprava, zmazanie a anonymizácia klienta). Spúšťa sa PO 0061.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0061 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return null; exception when others then return sqlerrm; end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000004a61', 'a1@t45'), ('00000000-0000-0000-0000-000000004b61', 'b1@t45'),
  ('00000000-0000-0000-0000-000000004b62', 'b2@t45');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000004f061', 'T45-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000004a61', '00000000-0000-0000-0000-00000004f061', 'admin', 'Admin T45', 'a1@t45'),
  ('00000000-0000-0000-0000-000000004b61', '00000000-0000-0000-0000-00000004f061', 'broker', 'Maklér 1', 'b1@t45'),
  ('00000000-0000-0000-0000-000000004b62', '00000000-0000-0000-0000-00000004f061', 'broker', 'Maklér 2', 'b2@t45');

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000004a61';
  b1 constant uuid := '00000000-0000-0000-0000-000000004b61';
  b2 constant uuid := '00000000-0000-0000-0000-000000004b62';
  br constant uuid := '00000000-0000-0000-0000-00000004f061';
  c1 uuid; c2 uuid; c3 uuid; c4 uuid; r clients; e text; n int;
begin
  insert into clients (owner_id, branch_id, full_name, phone, email, source) values (b1, br, 'T45 Jedna', '+421 900 111 222', 'jedna@t45.test', 'manual') returning id into c1;
  insert into clients (owner_id, branch_id, full_name, phone, email, source) values (b2, br, 'T45 Dva', '+421 900 333 444', 'dva@t45.test', 'manual') returning id into c2;
  insert into clients (owner_id, branch_id, full_name, email, source) values (b1, br, 'T45 Tri', 'tri@t45.test', 'manual') returning id into c3;
  insert into clients (owner_id, branch_id, full_name, email, source) values (b1, br, 'T45 Styri', 'styri@t45.test', 'manual') returning id into c4;
  insert into mandates (client_id, broker_id, branch_id, title, transaction, property_type) values (c3, b1, br, 'T45 nábor', 'predaj', 'byty');

  -- A. úprava
  perform pg_temp.login(b1);
  perform update_client(c1, ' T45 Jedna Nová ', '0900 111 222', 'jedna@t45.test', 'Ulica 1', false, 'ignorovaná firma');
  select * into r from clients where id = c1;
  assert r.full_name = 'T45 Jedna Nová' and r.address = 'Ulica 1' and r.company_name is null, 'A1 uložené';
  perform pg_temp.login(a1);
  assert (select count(*) from audit_log where action = 'client.updated' and entity_id = c1::text and detail ->> 'fields' not like '%Ulica%') = 1, 'A2 audit bez údajov';
  perform pg_temp.login(b1);
  e := pg_temp.err(format('select update_client(%L, ''x'', ''0900 333 444'', null, null, false, null)', c1));
  assert e = 'Tento telefón alebo e-mail už v kancelárii eviduje iný klient', format('A3 duplicita telefónu: %s', e);
  e := pg_temp.err(format('select update_client(%L, ''x'', null, ''DVA@t45.test'', null, false, null)', c1));
  assert e = 'Tento telefón alebo e-mail už v kancelárii eviduje iný klient', format('A4 duplicita e-mailu: %s', e);
  e := pg_temp.err(format('select update_client(%L, '' '', ''0900 111 222'', null, null, false, null)', c1));
  assert e = 'Zadajte meno klienta', format('A5: %s', e);
  e := pg_temp.err(format('select update_client(%L, ''x'', null, null, null, false, null)', c1));
  assert e = 'Zadajte telefón alebo e-mail klienta', format('A6: %s', e);
  e := pg_temp.err(format('select update_client(%L, ''Cudzí'', ''0900 333 444'', null, null, false, null)', c2));
  assert e = 'Klient neexistuje', format('A7 cudzí klient: %s', e);
  perform pg_temp.login(a1);
  perform update_client(c2, 'T45 Dva admin', '0900 333 444', 'dva@t45.test', null, true, 'Firma s.r.o.');
  assert (select company_name from clients where id = c2) = 'Firma s.r.o.', 'A8 admin upraví cudzieho';

  -- C. zmazanie
  perform pg_temp.login(b1);
  e := pg_temp.err(format('select delete_client(%L)', c2));
  assert e = 'Klient neexistuje', format('C1 cudzí: %s', e);
  e := pg_temp.err(format('select delete_client(%L)', c3));
  assert e like 'Klienta nemožno zmazať%', format('C2 s náborom: %s', e);
  e := pg_temp.err(format('select anonymize_client(%L)', c3));
  assert e like 'Klienta nemožno anonymizovať%', format('C3 anonymizácia s náborom: %s', e);
  perform delete_client(c4);
  perform pg_temp.login(a1);
  assert not exists (select 1 from clients where id = c4), 'C4 zmazaný';
  assert (select count(*) from audit_log where action = 'client.deleted' and entity_id = c4::text) = 1, 'C5 audit';

  -- D. anonymizácia klienta len s ocenením
  perform pg_temp.login(a1);
  perform update_client(c1, 'T45 Jedna Nová', '0900 111 222', 'jedna@t45.test', 'Ulica 1', false, null);
  insert into valuations (client_id, payload) values (c1, '{"adresa":"x"}');
  perform pg_temp.login(b1);
  e := pg_temp.err(format('select delete_client(%L)', c1));
  assert e like 'Klienta nemožno zmazať%', format('D1 s ocenením: %s', e);
  perform anonymize_client(c1);
  perform pg_temp.login(a1);
  select * into r from clients where id = c1;
  assert r.full_name = 'Anonymizovaný klient' and r.phone is null and r.email is null and r.anonymized_at is not null, 'D2 anonymizovaný';
  assert (select payload from valuations where client_id = c1) = '{}'::jsonb, 'D3 ocenenie vyčistené';
  e := pg_temp.err(format('select update_client(%L, ''x'', ''0900 111 222'', null, null, false, null)', c1));
  assert e = 'Klient je anonymizovaný', format('D4: %s', e);
  e := pg_temp.err(format('select client_links(%L)', c2));
  assert e is null, 'D5 admin vidí väzby';
end $$;

reset role;
select 'VŠETKY TESTY 0061 PRESLI' as vysledok;
rollback;
