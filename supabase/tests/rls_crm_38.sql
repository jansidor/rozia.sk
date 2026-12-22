-- Testy k migrácii 0050 (odoslané výbery ponúk). Spúšťa sa PO 0050.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0050 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000003a50', 'a1@t35'), ('00000000-0000-0000-0000-000000003b50', 'b1@t35'),
  ('00000000-0000-0000-0000-000000003b51', 'b2@t35'), ('00000000-0000-0000-0000-000000003c50', 'f1@t35');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000003f050', 'T35-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000003a50', '00000000-0000-0000-0000-00000003f050', 'admin', 'Admin T35', 'a1@t35'),
  ('00000000-0000-0000-0000-000000003b50', '00000000-0000-0000-0000-00000003f050', 'broker', 'Maklér 1', 'b1@t35'),
  ('00000000-0000-0000-0000-000000003b51', '00000000-0000-0000-0000-00000003f050', 'broker', 'Maklér 2', 'b2@t35'),
  ('00000000-0000-0000-0000-000000003c50', '00000000-0000-0000-0000-00000003f050', 'finance', 'Financie T35', 'f1@t35');

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000003a50';
  b1 constant uuid := '00000000-0000-0000-0000-000000003b50';
  b2 constant uuid := '00000000-0000-0000-0000-000000003b51';
  f1 constant uuid := '00000000-0000-0000-0000-000000003c50';
  br constant uuid := '00000000-0000-0000-0000-00000003f050';
  c1 uuid; c2 uuid; l1 uuid; l2 uuid; l3 uuid; n int;
begin
  insert into clients (owner_id, branch_id, full_name, source) values (b1, br, 'T35 Klient Jedna', 'manual') returning id into c1;
  insert into clients (owner_id, branch_id, full_name, source) values (b2, br, 'T35 Klient Dva', 'manual') returning id into c2;
  insert into crm_listings (title, status) values ('T35 aktívna 1', 'aktivny') returning id into l1;
  insert into crm_listings (title, status) values ('T35 aktívna 2', 'aktivny') returning id into l2;
  insert into crm_listings (title, status) values ('T35 rozpracovaná', 'rozpracovany') returning id into l3;

  -- A. zápis
  perform pg_temp.login(b1);
  n := record_offer_sends(c1, array[l1, l2], 'email');
  assert n = 2, format('A1 zapísané: %s', n);
  assert pg_temp.err(format('select record_offer_sends(%L, array[%L]::uuid[], %L)', c1, l1, 'email')) = 'Výber ste klientovi práve poslali, skúste o chvíľu', 'A2 limit 10 minút';
  n := record_offer_sends(c1, array[l1, l2], 'rucne');
  assert n = 0, 'A3 duplicita sa nezapíše';
  assert pg_temp.err(format('select record_offer_sends(%L, array[%L]::uuid[], %L)', c2, l1, 'rucne')) = 'Klient nie je váš', 'A4 cudzí klient';
  assert pg_temp.err(format('select record_offer_sends(%L, array[%L]::uuid[], %L)', c1, l3, 'rucne')) = 'Ponuka nie je aktívna', 'A5 neaktívna ponuka';
  assert pg_temp.err(format('select record_offer_sends(%L, array[]::uuid[], %L)', c1, 'rucne')) = 'Vyberte aspoň jednu ponuku', 'A6 prázdny výber';
  assert pg_temp.err(format('select record_offer_sends(%L, array[%L]::uuid[], %L)', c1, l1, 'sms')) = 'Neplatný spôsob odoslania', 'A7 kanál';

  -- B. vrátenie
  perform pg_temp.login(b2);
  perform revert_offer_sends(c1, array[l1]);
  perform pg_temp.login(b1);
  select count(*) into n from client_offer_sends where client_id = c1; assert n = 2, 'B1 cudzí nič nevráti';
  perform revert_offer_sends(c1, array[l1]);
  select count(*) into n from client_offer_sends where client_id = c1; assert n = 1, 'B2 vlastný zápis sa vráti';

  -- C. viditeľnosť
  perform pg_temp.login(b2);
  select count(*) into n from client_offer_sends; assert n = 0, 'C1 cudzie nevidí';
  perform pg_temp.login(a1);
  select count(*) into n from client_offer_sends where client_id = c1; assert n = 1, 'C2 admin vidí';
  perform pg_temp.login(f1);
  select count(*) into n from client_offer_sends; assert n = 0, 'C3 financie nevidia';
  assert pg_temp.err(format('select record_offer_sends(%L, array[%L]::uuid[], %L)', c1, l1, 'rucne')) = 'Nedostatočné oprávnenie', 'C4 financie nezapisujú';

  -- D. priamy zápis a anon
  perform pg_temp.login(b1);
  assert pg_temp.err(format('insert into client_offer_sends (client_id, listing_id) values (%L, %L)', c1, l1)) is not null, 'D1 priamy insert';
  perform pg_temp.login(null, 'anon');
  assert pg_temp.err('select count(*) from client_offer_sends') is not null, 'D2 anon';

  -- E. audit
  reset role;
  select count(*) into n from audit_log where action = 'client.offers_sent'; assert n >= 2, format('E1 audit: %s', n);
end $$;

select 'VŠETKY TESTY 0050 PRESLI' as vysledok;
rollback;
