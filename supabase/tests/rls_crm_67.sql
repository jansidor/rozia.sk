-- Testy k migrácii 0090 (údaje a fotky pre Nehnutelnosti.sk). Spúšťa sa PO 0090.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0090 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;
create function pg_temp.fails(p_sql text, p_like text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlerrm not like p_like then raise exception 'iná chyba: %', sqlerrm; end if;
  return true;
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000006a67', 'a@t67'), ('00000000-0000-0000-0000-000000006b67', 'b1@t67'), ('00000000-0000-0000-0000-000000006c67', 'b2@t67'), ('00000000-0000-0000-0000-000000006d67', 'f@t67');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000006f067', 'T67-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000006a67', '00000000-0000-0000-0000-00000006f067', 'admin', 'Admin T67', 'a@t67'),
  ('00000000-0000-0000-0000-000000006b67', '00000000-0000-0000-0000-00000006f067', 'broker', 'Maklér T67', 'b1@t67'),
  ('00000000-0000-0000-0000-000000006c67', '00000000-0000-0000-0000-00000006f067', 'broker', 'Cudzí T67', 'b2@t67'),
  ('00000000-0000-0000-0000-000000006d67', '00000000-0000-0000-0000-00000006f067', 'finance', 'Financie T67', 'f@t67');

do $$
declare
  a constant uuid := '00000000-0000-0000-0000-000000006a67';
  b1 constant uuid := '00000000-0000-0000-0000-000000006b67';
  b2 constant uuid := '00000000-0000-0000-0000-000000006c67';
  f constant uuid := '00000000-0000-0000-0000-000000006d67';
  good constant jsonb := '{"category":13,"building_area":120.5,"building_type":[416,418],"water":[693],"no_energy_cert":true,"price_note":"s províziou","town_id":510998,"street_id":0}';
  l uuid; ph uuid; bad jsonb;
begin
  perform pg_temp.login(a);
  l := import_listing('670001', 'https://www.realitynb.sk/detail/670001/byt/', 'aktivny', '{"title":"Byt T67","transaction":"predaj","property_type":"byty","price":"100000","description":"x","locality":"Ružomberok","area_m2":"50"}');
  perform assign_listing(l, b1);
  assert (select nehnutelnosti from crm_listings where id = l) = '{}', 'A1 predvolene prázdne';
  reset role;
  insert into crm_listing_photos (listing_id, storage_path) values (l, 't67/a.jpg') returning id into ph;

  -- maklér svojho inzerátu uloží, cudzí a financie nie
  perform pg_temp.login(b1);
  perform save_listing_nehnutelnosti(l, good);
  assert (select nehnutelnosti from crm_listings where id = l) = good, 'B1 uložené';
  perform set_listing_photo_flags(ph, true, false);
  assert (select is_ai and not is_visual from crm_listing_photos where id = ph), 'B2 označenie fotky';
  perform pg_temp.login(b2);
  assert pg_temp.fails(format('select save_listing_nehnutelnosti(%L, %L)', l, '{}'), 'Inzerát nie je váš'), 'B3 cudzí maklér';
  assert pg_temp.fails(format('select set_listing_photo_flags(%L, true, true)', ph), 'Inzerát nie je váš'), 'B4 cudzia fotka';
  perform pg_temp.login(f);
  assert pg_temp.fails(format('select save_listing_nehnutelnosti(%L, %L)', l, '{}'), 'Nedostatočné oprávnenie'), 'B5 financie';

  -- tvar údajov
  perform pg_temp.login(b1);
  foreach bad in array array['[]', '"x"', '{"hack":1}', '{"category":"13"}', '{"category":1.5}', '{"category":-1}', '{"water":[]}', '{"water":["693"]}', '{"water":693}',
                             '{"no_energy_cert":1}', '{"price_note":""}', '{"category":null}', '{"building_area":1.234}']::jsonb[] loop
    assert pg_temp.fails(format('select save_listing_nehnutelnosti(%L, %L)', l, bad), 'Skontrolujte údaje inzerátu'), 'C1 ' || bad::text;
  end loop;
  assert pg_temp.fails(format('select save_listing_nehnutelnosti(%L, null)', l), 'Skontrolujte údaje inzerátu'), 'C2 null';
  assert (select nehnutelnosti from crm_listings where id = l) = good, 'C3 nezmenené';
  -- uloženie inzerátu údaje pre portál nemaže
  perform save_listing(l, '{"title":"Byt T67","transaction":"predaj","property_type":"byty","price":"90000","description":"x","locality":"Ružomberok","area_m2":"50"}');
  assert (select nehnutelnosti from crm_listings where id = l) = good, 'C4 save_listing ich zachová';

  -- čas odovzdania zapíše len server a len potvrdenému inzerátu
  assert pg_temp.fails(format('select mark_portal_exported(''nehnutelnosti'', array[%L]::uuid[])', l), 'permission denied%'), 'D1 prihlásený nie';
  assert pg_temp.fails('select neh_data_ok(''{}'')', 'permission denied%'), 'D2 pomocná funkcia nie je verejná';
  perform set_listing_portal(l, 'nehnutelnosti', 'potvrdit');
  perform set_listing_portal(l, 'bazos', 'potvrdit');
  perform pg_temp.login(null, 'service_role');
  perform mark_portal_exported('nehnutelnosti', array[l]);
  reset role;
  assert (select exported_at is not null from crm_listing_portals where listing_id = l and portal = 'nehnutelnosti'), 'D3 zapísané';
  assert (select exported_at is null from crm_listing_portals where listing_id = l and portal = 'bazos'), 'D4 iný portál nie';
  assert exists (select 1 from audit_log where action = 'listing.nehnutelnosti' and entity_id = l::text), 'E1 audit';

  raise notice 'VŠETKY TESTY 0090 PRESLI';
end $$;

rollback;
