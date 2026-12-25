-- Testy k migrácii 0085 (prepojenie inzerátu s náborom). Spúšťa sa PO 0085.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0085 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000006a64', 'a1@t64'), ('00000000-0000-0000-0000-000000006b64', 'b1@t64');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000006f064', 'T64-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000006a64', '00000000-0000-0000-0000-00000006f064', 'admin', 'Admin T64', 'a1@t64'),
  ('00000000-0000-0000-0000-000000006b64', '00000000-0000-0000-0000-00000006f064', 'broker', 'Maklér T64', 'b1@t64');

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000006a64';
  b1 constant uuid := '00000000-0000-0000-0000-000000006b64';
  data constant jsonb := '{"title":"Byt T64","transaction":"predaj","property_type":"byty","price":"100000"}';
  m1 uuid; m2 uuid; l1 uuid; l2 uuid;
begin
  perform pg_temp.login(b1);
  m1 := create_mandate_manual('byty', 'predaj', 'Klient T64', null, null, 'Ulica 1');
  m2 := create_mandate_manual('byty', 'predaj', 'Klient T64b', null, null, 'Ulica 2');
  perform pg_temp.login(a1);
  l1 := import_listing('640001', 'https://www.realitynb.sk/detail/640001/byt/', 'aktivny', data);
  l2 := import_listing('640002', 'https://www.realitynb.sk/detail/640002/byt/', 'aktivny', data);

  perform pg_temp.login(b1);
  assert pg_temp.err(format('select link_listing_to_mandate(%L, %L)', l1, m1)) is not null, 'A1 maklér nesmie';
  perform pg_temp.login(a1);
  assert pg_temp.err(format('select link_listing_to_mandate(%L, %L)', l1, gen_random_uuid())) = 'Nábor neexistuje', 'A2 neexistuje';
  perform link_listing_to_mandate(l1, m1);
  assert (select mandate_id from crm_listings where id = l1) = m1, 'B1 prepojené';
  assert (select broker_id from crm_listings where id = l1) = b1, 'B2 maklér z náboru';
  assert pg_temp.err(format('select link_listing_to_mandate(%L, %L)', l1, m2)) = 'Inzerát už má nábor', 'B3 druhýkrát nie';
  assert pg_temp.err(format('select link_listing_to_mandate(%L, %L)', l2, m1)) = 'Nábor už má inzerát', 'B4 nábor už obsadený';
  perform pg_temp.login(a1, 'anon');
  assert pg_temp.err(format('select link_listing_to_mandate(%L, %L)', l2, m2)) is not null, 'C1 anon nie';

  raise notice 'VŠETKY TESTY 0085 PRESLI';
end $$;

rollback;
