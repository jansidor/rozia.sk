-- Testy k migrácii 0086 (cena inzerátu a náboru). Spúšťa sa PO 0086.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0086 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000006a65', 'a1@t65'), ('00000000-0000-0000-0000-000000006b65', 'b1@t65');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000006f065', 'T65-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000006a65', '00000000-0000-0000-0000-00000006f065', 'admin', 'Admin T65', 'a1@t65'),
  ('00000000-0000-0000-0000-000000006b65', '00000000-0000-0000-0000-00000006f065', 'broker', 'Maklér T65', 'b1@t65');

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000006a65';
  b1 constant uuid := '00000000-0000-0000-0000-000000006b65';
  data constant jsonb := '{"title":"Byt T65","transaction":"predaj","property_type":"byty","price":"100000"}';
  m1 uuid; m2 uuid; l1 uuid; l2 uuid; l3 uuid;
begin
  perform pg_temp.login(b1);
  m1 := create_mandate_manual('byty', 'predaj', 'Klient T65', null, null, 'Ulica 1');
  m2 := create_mandate_manual('byty', 'predaj', 'Klient T65b', null, null, 'Ulica 2');
  update mandates set asking_price = 100000 where id in (m1, m2);
  perform pg_temp.login(a1);
  l1 := import_listing('650001', 'https://www.realitynb.sk/detail/650001/byt/', 'aktivny', data);
  l2 := import_listing('650002', 'https://www.realitynb.sk/detail/650002/byt/', 'aktivny', data);
  l3 := import_listing('650003', 'https://www.realitynb.sk/detail/650003/byt/', 'aktivny', data);
  perform link_listing_to_mandate(l1, m1);
  perform link_listing_to_mandate(l2, m2);

  -- inzerát -> nábor
  perform pg_temp.login(b1);
  perform save_listing(l1, data || '{"price":"110000"}');
  assert (select asking_price from mandates where id = m1) = 110000, 'A1 cena náboru z inzerátu';
  -- nábor -> inzerát
  update mandates set asking_price = 120000 where id = m1;
  assert (select price from crm_listings where id = l1) = 120000, 'A2 cena inzerátu z náboru';
  -- cena dohodou nemaže cenu náboru
  perform save_listing(l1, (data - 'price') || '{"price_on_request":true}');
  assert (select asking_price from mandates where id = m1) = 120000, 'A3 cena dohodou nemení nábor';
  -- prázdna cena náboru nemení inzerát
  update mandates set asking_price = null where id = m1;
  assert (select price_on_request from crm_listings where id = l1), 'A4 inzerát ostáva';
  -- inzerát bez náboru mení len seba
  perform pg_temp.login(a1);
  perform save_listing(l3, data || '{"price":"90000"}');
  perform pg_temp.login(b1);
  assert (select price from crm_listings where id = l3) = 90000, 'B1 bez náboru';

  -- uzavretý nábor sa neprepisuje, inzerát sa zmení
  perform pg_temp.login(a1);
  update mandates set status = 'nedohodnuty' where id = m2;
  perform pg_temp.login(b1);
  perform save_listing(l2, data || '{"price":"95000"}');
  assert (select asking_price from mandates where id = m2) = 100000, 'C1 zámok náboru';
  assert (select price from crm_listings where id = l2) = 95000, 'C2 inzerát zmenený';

  raise notice 'VŠETKY TESTY 0086 PRESLI';
end $$;

rollback;
