-- Testy k migrácii 0043 (denná kontrola ponuky z webu). Spúšťa sa PO 0043.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0043 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;
create function pg_temp.logout() returns void language plpgsql as $$
begin reset role; perform set_config('request.jwt.claims', '', true); end $$;
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return null; exception when others then return sqlerrm; end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000003a41', 'a1@t32'), ('00000000-0000-0000-0000-000000003b41', 'b1@t32'), ('00000000-0000-0000-0000-000000003b42', 'b2@t32');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000003f041', 'T32-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000003a41', '00000000-0000-0000-0000-00000003f041', 'admin', 'Admin T32', 'a1@t32'),
  ('00000000-0000-0000-0000-000000003b41', '00000000-0000-0000-0000-00000003f041', 'broker', 'Maklér 1', 'b1@t32'),
  ('00000000-0000-0000-0000-000000003b42', '00000000-0000-0000-0000-00000003f041', 'broker', 'Maklér 2', 'b2@t32');

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000003a41';
  b1 constant uuid := '00000000-0000-0000-0000-000000003b41';
  b2 constant uuid := '00000000-0000-0000-0000-000000003b42';
  d constant jsonb := '{"title":"Dom T32","description":"Popis","transaction":"predaj","property_type":"domy","price":"200000"}';
  url constant text := 'https://www.realitynb.sk/detail/999501/dom/';
  same constant jsonb := '[{"id":"999501","status":"aktivny","price":200000,"on_request":false}]';
  l1 uuid; n int; r record;
begin
  -- Ostatné načítané ponuky (staging) test neovplyvnia: v transakcii ich odložíme.
  delete from crm_listings where source = 'realitynb';

  -- A. oprávnenia
  perform pg_temp.login(a1);
  assert pg_temp.err(format('select sync_web_listings(%L, false)', same)) is not null, 'A1 kontrolu nespustí ani admin';
  assert pg_temp.err(format('select insert_web_listing(%L, %L, %L, %L)', '999501', url, 'aktivny', d)) is not null, 'A2 načítanie bez kontroly roly nie je volateľné';
  assert pg_temp.err(format('select apply_listing_data(%L, %L)', a1, d)) is not null, 'A3 interný zápis nie je volateľný';

  -- B. nová ponuka dennou úlohou
  perform pg_temp.login(null, 'service_role');
  l1 := insert_web_listing('999501', url, 'aktivny', d);
  assert insert_web_listing('999501', url, 'aktivny', d) is null, 'B1 druhý raz nie';
  perform add_web_listing_photo(l1, l1 || '/11111111-1111-4111-8111-111111111111.jpg', 1);
  assert pg_temp.err(format('select add_web_listing_photo(%L, %L, 2)', l1, 'ine/x.jpg')) = 'Neplatný súbor', 'B2 cesta';
  assert (sync_web_listings(same, true, 1) ->> 'changed')::int = 0, 'B3 bez zmeny';
  select count(*) into n from notifications where staff_id = a1 and kind = 'inzerat'; assert n = 1, 'B4 admin vie o novej ponuke';

  -- C. zmena ceny sa len označí
  perform pg_temp.login(a1);
  perform assign_listing(l1, b1);
  perform pg_temp.login(null, 'service_role');
  assert pg_temp.err(format('select add_web_listing_photo(%L, %L, 2)', l1, l1 || '/21111111-1111-4111-8111-111111111111.jpg')) = 'Inzerát neexistuje', 'C1 prevzatému inzerátu sa fotky nepridávajú';
  assert (sync_web_listings('[{"id":"999501","status":"aktivny","price":190000,"on_request":false}]', true) ->> 'changed')::int = 1, 'C2 zmena';
  assert (sync_web_listings('[{"id":"999501","status":"aktivny","price":190000,"on_request":false}]', true) ->> 'changed')::int = 0, 'C3 tá istá zmena len raz';
  select * into r from crm_listings where id = l1;
  assert r.price = 200000 and r.web_price = 190000 and r.web_changed_at is not null, 'C4 cena v Rozii ostala, zmena je označená';
  select count(*) into n from notifications where staff_id = b1 and kind = 'inzerat'; assert n = 1, 'C5 maklér dostal jedno upozornenie';

  -- D. riešenie zmeny
  perform pg_temp.login(b2);
  assert pg_temp.err(format('select resolve_web_change(%L, true)', l1)) = 'Inzerát nie je váš', 'D1 cudzí maklér';
  perform pg_temp.login(b1);
  perform resolve_web_change(l1, true);
  select * into r from crm_listings where id = l1;
  assert r.price = 190000 and r.web_changed_at is null, 'D2 prevzaté';
  perform pg_temp.login(null, 'service_role');
  perform sync_web_listings('[{"id":"999501","status":"rezervovany","price":180000,"on_request":false}]', true);
  perform pg_temp.login(b1);
  perform resolve_web_change(l1, false);
  perform pg_temp.login(null, 'service_role');
  perform sync_web_listings('[{"id":"999501","status":"rezervovany","price":180000,"on_request":false}]', true);
  select * into r from crm_listings where id = l1;
  assert r.price = 190000 and r.status = 'aktivny' and r.web_changed_at is null, 'D3 ponechané sa neoznačí znova';

  -- E. neznáma cena, neúplný zoznam, zmiznutá ponuka
  assert (sync_web_listings('[{"id":"999501","status":"rezervovany"}]', true) ->> 'changed')::int = 0, 'E1 neznáma cena nie je zmena';
  assert (sync_web_listings('[]', false) ->> 'checked')::int = 0, 'E2 neúplný zoznam nič neoznačí';
  assert (sync_web_listings('[]', true) ->> 'changed')::int = 1, 'E3 ponuka z webu zmizla';
  perform pg_temp.login(b1);
  perform set_listing_portal(l1, 'bazos', 'zapisat', 'https://reality.bazos.sk/inzerat/1/a.php');
  perform resolve_web_change(l1, true);
  select * into r from crm_listings where id = l1;
  assert r.status = 'stiahnuty' and r.price = 190000, 'E4 prevzaté stiahnutie cenu nemení';
  perform pg_temp.login(null, 'service_role');
  assert (sync_web_listings('[{"id":"999501","status":"predany"}]', true) ->> 'changed')::int = 0, 'E5 skončená ponuka sa už nehlási';

  -- F. prvá kontrola staršieho inzerátu: cenu len zapamätá, predaný označí
  perform pg_temp.logout();
  update crm_listings set status = 'aktivny', price = 210000, web_status = null, web_price = null, web_price_on_request = null, web_checked_at = null, web_changed_at = null where id = l1;
  perform pg_temp.login(null, 'service_role');
  assert (sync_web_listings(same, true) ->> 'changed')::int = 0, 'F1 prvá kontrola';
  update crm_listings set web_checked_at = null where id = l1;
  assert (sync_web_listings('[{"id":"999501","status":"predany"}]', true) ->> 'changed')::int = 1, 'F2 predaný sa označí aj pri prvej';
  -- G. maklér upraví inzerát sám, označenie pri ďalšej kontrole zmizne
  perform pg_temp.login(b1);
  perform set_listing_status(l1, 'predany');
  perform pg_temp.login(null, 'service_role');
  perform sync_web_listings('[{"id":"999501","status":"predany"}]', true);
  assert (select web_changed_at is null from crm_listings where id = l1), 'G1 vyriešené úpravou';
  perform pg_temp.logout();

  raise notice 'VŠETKY TESTY 0043 PRESLI';
end $$;

rollback;
