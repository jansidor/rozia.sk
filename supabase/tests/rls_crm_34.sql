-- Testy k migrácii 0046 (čo klient hľadá). Spúšťa sa PO 0046.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0046 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000003a46', 'a1@t34'), ('00000000-0000-0000-0000-000000003b46', 'b1@t34'),
  ('00000000-0000-0000-0000-000000003b47', 'b2@t34'), ('00000000-0000-0000-0000-000000003c46', 'f1@t34');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000003f046', 'T34-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000003a46', '00000000-0000-0000-0000-00000003f046', 'admin', 'Admin T34', 'a1@t34'),
  ('00000000-0000-0000-0000-000000003b46', '00000000-0000-0000-0000-00000003f046', 'broker', 'Maklér 1', 'b1@t34'),
  ('00000000-0000-0000-0000-000000003b47', '00000000-0000-0000-0000-00000003f046', 'broker', 'Maklér 2', 'b2@t34'),
  ('00000000-0000-0000-0000-000000003c46', '00000000-0000-0000-0000-00000003f046', 'finance', 'Financie T34', 'f1@t34');

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000003a46';
  b1 constant uuid := '00000000-0000-0000-0000-000000003b46';
  b2 constant uuid := '00000000-0000-0000-0000-000000003b47';
  f1 constant uuid := '00000000-0000-0000-0000-000000003c46';
  br constant uuid := '00000000-0000-0000-0000-00000003f046';
  c1 uuid; c2 uuid; w1 uuid; n int; r client_wishes; i int;
begin
  insert into clients (owner_id, branch_id, full_name, source) values (b1, br, 'T34 Klient Jedna', 'manual') returning id into c1;
  insert into clients (owner_id, branch_id, full_name, source) values (b2, br, 'T34 Klient Dva', 'manual') returning id into c2;

  -- A. uloženie
  perform pg_temp.login(b1);
  w1 := save_client_wish(c1, 'predaj', 'byty', array['Ružomberok', ' ružomberok ', 'Lisková', ''], 80000, 150000, 50, 2);
  select * into r from client_wishes where id = w1;
  assert r.client_id = c1 and r.created_by = b1 and r.property_type = 'byty' and cardinality(r.localities) = 3, format('A1 uložené: %s', r.localities);
  assert pg_temp.err(format('select save_client_wish(%L, %L, null, array[]::text[], null, null, null, null)', c2, 'predaj')) = 'Klient nie je váš', 'A2 cudzí klient';
  assert pg_temp.err(format('select save_client_wish(%L, %L, null, array[]::text[], null, null, null, null)', c1, 'kupa')) = 'Vyberte predaj alebo prenájom', 'A3 transakcia';
  assert pg_temp.err(format('select save_client_wish(%L, %L, %L, array[]::text[], null, null, null, null)', c1, 'predaj', 'garaz')) = 'Neplatný typ nehnuteľnosti', 'A4 typ';
  assert pg_temp.err(format('select save_client_wish(%L, %L, null, array[]::text[], 200, 100, null, null)', c1, 'predaj')) = 'Minimálna cena je vyššia ako maximálna', 'A5 rozsah ceny';
  assert pg_temp.err(format('select save_client_wish(%L, %L, null, array[%L,%L,%L,%L,%L,%L], null, null, null, null)', c1, 'predaj', 'a','b','c','d','e','f')) = 'Najviac 5 obcí', 'A6 obce';
  assert pg_temp.err(format('select save_client_wish(%L, %L, null, array[]::text[], null, null, -1, null)', c1, 'predaj')) = 'Neplatná hodnota kritéria', 'A7 záporná plocha';
  for i in 1..4 loop perform save_client_wish(c1, 'prenajom', null, array[]::text[], null, null, null, null); end loop;
  assert pg_temp.err(format('select save_client_wish(%L, %L, null, array[]::text[], null, null, null, null)', c1, 'predaj')) = 'Klient môže mať najviac 5 kritérií', 'A8 limit';

  -- B. viditeľnosť
  select count(*) into n from client_wishes; assert n = 5, 'B1 maklér vidí svoje';
  perform pg_temp.login(b2);
  select count(*) into n from client_wishes where client_id = c1; assert n = 0, 'B2 cudzie nevidí';
  perform pg_temp.login(a1);
  select count(*) into n from client_wishes where client_id = c1; assert n = 5, 'B3 admin vidí';
  perform pg_temp.login(f1);
  select count(*) into n from client_wishes; assert n = 0, 'B4 financie nevidia';
  assert pg_temp.err(format('select save_client_wish(%L, %L, null, array[]::text[], null, null, null, null)', c1, 'predaj')) = 'Nedostatočné oprávnenie', 'B5 financie nezapisujú';

  -- C. zmazanie
  perform pg_temp.login(b2);
  assert pg_temp.err(format('select delete_client_wish(%L)', w1)) = 'Klient nie je váš', 'C1 cudzie kritérium';
  perform pg_temp.login(b1);
  perform delete_client_wish(w1);
  select count(*) into n from client_wishes where id = w1; assert n = 0, 'C2 zmazané';

  -- D. priamy zápis a anon
  assert pg_temp.err(format('insert into client_wishes (client_id) values (%L)', c1)) is not null, 'D1 priamy insert';
  perform pg_temp.login(null, 'anon');
  assert pg_temp.err('select count(*) from client_wishes') is not null, 'D2 anon';

  -- E. anonymizácia maže kritériá, audit
  reset role;
  update clients set anonymized_at = now() where id = c1;
  select count(*) into n from client_wishes where client_id = c1; assert n = 0, 'E1 po anonymizácii nič';
  select count(*) into n from audit_log where action in ('client.wish_add', 'client.wish_delete'); assert n >= 6, format('E2 audit: %s', n);
end $$;

select 'VŠETKY TESTY 0046 PRESLI' as vysledok;
rollback;
