-- Testy k migrácii 0042 (Inzeráty). Spúšťa sa PO 0042.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0042 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;
create function pg_temp.logout() returns void language plpgsql as $$
begin reset role; perform set_config('request.jwt.claims', '', true); end $$;
-- Spustí príkaz a vráti hlásenie chyby (null = prešiel).
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return null; exception when others then return sqlerrm; end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000003a31', 'a1@t31'), ('00000000-0000-0000-0000-000000003b31', 'b1@t31'),
  ('00000000-0000-0000-0000-000000003b32', 'b2@t31'), ('00000000-0000-0000-0000-000000003f31', 'f1@t31');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000003f031', 'T31-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000003a31', '00000000-0000-0000-0000-00000003f031', 'admin', 'Admin T31', 'a1@t31'),
  ('00000000-0000-0000-0000-000000003b31', '00000000-0000-0000-0000-00000003f031', 'broker', 'Maklér 1', 'b1@t31'),
  ('00000000-0000-0000-0000-000000003b32', '00000000-0000-0000-0000-00000003f031', 'broker', 'Maklér 2', 'b2@t31'),
  ('00000000-0000-0000-0000-000000003f31', '00000000-0000-0000-0000-00000003f031', 'finance', 'Financie T31', 'f1@t31');

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000003a31';
  b1 constant uuid := '00000000-0000-0000-0000-000000003b31';
  b2 constant uuid := '00000000-0000-0000-0000-000000003b32';
  f1 constant uuid := '00000000-0000-0000-0000-000000003f31';
  ph text := '/11111111-1111-4111-8111-111111111111.jpg';
  full_data constant jsonb := '{"title":"3-izbový byt","description":"Popis bytu","transaction":"predaj","property_type":"byty","locality":"Ružomberok","price":"120000","area_m2":"68.5","rooms":"2.5"}';
  m1 uuid; l1 uuid; l2 uuid; p1 uuid; n int; msg text; r record;
begin
  -- A. vytvorenie z náboru
  perform pg_temp.login(b1);
  m1 := create_mandate_manual('byty', 'predaj', 'Klient T31', null, null, 'Hrabovo 1');
  l1 := create_listing_from_mandate(m1);
  assert create_listing_from_mandate(m1) = l1, 'A1 druhé volanie vráti ten istý inzerát';
  select * into r from crm_listings where id = l1;
  assert r.status = 'rozpracovany' and r.broker_id = b1 and r.property_type = 'byty' and r.street = 'Hrabovo 1', 'A2 prevzaté údaje';
  perform pg_temp.login(b2);
  assert pg_temp.err(format('select create_listing_from_mandate(%L)', m1)) = 'Nábor nie je váš', 'A3 cudzí nábor';

  -- B. viditeľnosť
  select count(*) into n from crm_listings where id = l1;
  assert n = 0, 'B1 cudzí rozpracovaný nevidno';
  perform pg_temp.login(f1);
  assert pg_temp.err(format('select set_listing_status(%L, %L)', l1, 'aktivny')) = 'Nedostatočné oprávnenie', 'B2 Financie nemenia';
  perform pg_temp.login(b1);
  assert pg_temp.err(format('update crm_listings set title = %L where id = %L', 'x', l1)) is not null, 'B3 priamy zápis nie';
  assert pg_temp.err(format('select editable_listing(%L)', l1)) is not null, 'B4 pomocná funkcia nie je volateľná';

  -- C. úprava
  perform save_listing(l1, full_data);
  select * into r from crm_listings where id = l1;
  assert r.price = 120000 and r.rooms = 2.5 and r.locality = 'Ružomberok', 'C1 uložené';
  assert pg_temp.err(format('select save_listing(%L, %L)', l1, full_data || '{"price":"-5"}')) = 'Skontrolujte údaje inzerátu', 'C2 záporná cena';
  assert pg_temp.err(format('select save_listing(%L, %L)', l1, full_data || '{"rooms":"abc"}')) = 'Skontrolujte údaje inzerátu', 'C3 nečíselné izby';
  assert pg_temp.err(format('select save_listing(%L, %L)', l1, full_data - 'title')) = 'Skontrolujte údaje inzerátu', 'C4 bez názvu';

  -- D. portály a fotky
  assert pg_temp.err(format('select set_listing_portal(%L, %L, %L)', l1, 'bazos', 'potvrdit')) = 'Zverejniť sa dá len aktívny inzerát', 'D1 rozpracovaný';
  perform set_listing_status(l1, 'aktivny');
  assert pg_temp.err(format('select set_listing_portal(%L, %L, %L)', l1, 'bazos', 'potvrdit')) = 'Inzerát nie je kompletný', 'D2 bez fotky';
  assert pg_temp.err(format('select add_listing_photo(%L, %L)', l1, m1 || ph)) = 'Neplatný súbor', 'D3 cesta iného záznamu';
  p1 := add_listing_photo(l1, l1 || ph);
  perform add_listing_photo(l1, l1 || '/22222222-2222-4222-8222-222222222222.jpg');
  perform change_listing_photo((select id from crm_listing_photos where listing_id = l1 and id <> p1), 'hlavna');
  assert (select id from crm_listing_photos where listing_id = l1 order by position limit 1) <> p1, 'D4 hlavná fotka';
  perform set_listing_portal(l1, 'bazos', 'potvrdit');
  assert (select state = 'caka' and confirmed_by = b1 from crm_listing_portals where listing_id = l1), 'D5 čaká';
  assert pg_temp.err(format('select set_listing_portal(%L, %L, %L, %L)', l1, 'bazos', 'zapisat', 'https://zly.sk/bazos.sk/1')) = 'Vložte odkaz na inzerát na tomto portáli', 'D6 cudzí odkaz';
  assert pg_temp.err(format('select set_listing_portal(%L, %L, %L, %L)', l1, 'bazos', 'zapisat', 'https://zlybazos.sk/1')) = 'Vložte odkaz na inzerát na tomto portáli', 'D7 podobná doména';
  perform set_listing_portal(l1, 'bazos', 'zapisat', 'https://reality.bazos.sk/inzerat/123/byt.php', 57);
  perform set_listing_portal(l1, 'bazos', 'zapisat', 'https://reality.bazos.sk/inzerat/123/byt.php');
  assert (select state = 'zverejneny' and views = 57 from crm_listing_portals where listing_id = l1), 'D8 zobrazenia ostanú, ak sa nezadajú';
  assert pg_temp.err(format('select set_listing_portal(%L, %L, %L)', l1, 'bazos', 'potvrdit')) = 'Inzerát už na portáli je', 'D9 dvakrát nie';
  assert pg_temp.err(format('select set_listing_portal(%L, %L, %L)', l1, 'iny', 'potvrdit')) = 'Neznámy portál', 'D10 neznámy portál';
  perform set_listing_portal(l1, 'nehnutelnosti', 'potvrdit');

  -- E. iný maklér vidí aktívny, ale nemení ho
  perform pg_temp.login(b2);
  select count(*) into n from crm_listings where id = l1; assert n = 1, 'E1 aktívny vidno';
  select count(*) into n from crm_listing_photos where listing_id = l1; assert n = 2, 'E2 fotky vidno';
  assert pg_temp.err(format('select set_listing_status(%L, %L)', l1, 'predany')) = 'Inzerát nie je váš', 'E3 nemení';
  assert pg_temp.err(format('select can_add_listing_photo(%L)', l1)) = 'Inzerát nie je váš', 'E4 nepridá fotku';
  assert pg_temp.err(format('select change_listing_photo(%L, %L)', p1, 'zmazat')) = 'Inzerát nie je váš', 'E5 nezmaže fotku';
  perform pg_temp.login(f1);
  select count(*) into n from crm_listings; assert n = 0, 'E6 Financie nič';
  select count(*) into n from crm_listing_portals; assert n = 0, 'E7 Financie portály nie';
  perform pg_temp.login(f1, 'anon');
  assert pg_temp.err('select * from crm_listings') is not null, 'E8 anon nič';
  assert pg_temp.err(format('select save_listing(%L, %L)', l1, full_data)) is not null, 'E9 anon funkcia nie';

  -- F. načítanie z webu
  perform pg_temp.login(b1);
  assert pg_temp.err(format('select import_listing(%L, %L, %L, %L)', '428', 'https://www.realitynb.sk/detail/428/dom/', 'aktivny', full_data)) = 'Nedostatočné oprávnenie', 'F1 len admin';
  perform pg_temp.login(a1);
  l2 := import_listing('999428', 'https://www.realitynb.sk/detail/999428/dom/', 'aktivny', full_data);
  assert l2 is not null, 'F2 načítaný';
  assert import_listing('999428', 'https://www.realitynb.sk/detail/999428/dom/', 'aktivny', full_data) is null, 'F3 druhý raz sa neprepíše';
  assert pg_temp.err(format('select import_listing(%L, %L, %L, %L)', '5', 'https://zly.sk/detail/5/', 'aktivny', full_data)) = 'Skontrolujte údaje inzerátu', 'F4 cudzia adresa';
  assert pg_temp.err(format('select assign_listing(%L, %L)', l2, f1)) = 'Vyberte makléra', 'F5 Financie nie sú maklér';
  assert pg_temp.err(format('select assign_listing(%L, %L)', l1, b2)) = 'Makléra určuje nábor', 'F6 inzerát z náboru';
  perform assign_listing(l2, b2);
  perform pg_temp.login(b2);
  perform set_listing_status(l2, 'rezervovany');

  -- G. zmazaná fotka ide do fronty (súbor aj náhľad)
  perform pg_temp.login(b1);
  perform change_listing_photo(p1, 'zmazat');
  perform pg_temp.logout();
  select count(*) into n from file_purge_queue where bucket = 'crm-listing-photos' and path like l1 || '/11111111%';
  assert n = 2, format('G1 fronta: %s', n);

  -- H. nábor riadi inzerát
  update mandates set broker_id = b2 where id = m1;
  assert (select broker_id from crm_listings where id = l1) = b2, 'H1 odovzdanie';
  perform pg_temp.login(b2);
  perform close_mandate_unagreed(m1, 'Klient si to rozmyslel');
  assert (select status from crm_listings where id = l1) = 'stiahnuty', 'H2 nedohodnutý nábor stiahne inzerát';
  select count(*) into n from crm_listing_portals where listing_id = l1 and state = 'caka';
  assert n = 0, 'H3 čakajúce zverejnenie sa zruší';
  assert (select state from crm_listing_portals where listing_id = l1 and portal = 'bazos') = 'zverejneny', 'H4 zverejnený ostáva, treba ho stiahnuť na portáli';
  perform pg_temp.logout();
  update mandates set anonymized_at = now() where id = m1;
  select * into r from crm_listings where id = l1;
  assert r.street is null and r.description is null and r.title = 'Anonymizovaný inzerát', 'H5 anonymizácia';
  select count(*) into n from crm_listing_photos where listing_id = l1; assert n = 0, 'H6 fotky zmazané';

  raise notice 'VŠETKY TESTY 0042 PRESLI';
end $$;

rollback;
