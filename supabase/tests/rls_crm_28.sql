-- Testy k migrácii 0033 (vlastníci z LV uložení k náboru). Spúšťa sa PO 0033.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0033 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;
create function pg_temp.logout() returns void language plpgsql as $$
begin reset role; perform set_config('request.jwt.claims', '', true); end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000005a01', 'a@t28'), ('00000000-0000-0000-0000-000000005b01', 'b1@t28'),
  ('00000000-0000-0000-0000-000000005b02', 'b2@t28'), ('00000000-0000-0000-0000-000000005c01', 'l1@t28');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000005f022', 'T28-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000005a01', '00000000-0000-0000-0000-00000005f022', 'admin', 'Admin T28', 'a@t28'),
  ('00000000-0000-0000-0000-000000005b01', '00000000-0000-0000-0000-00000005f022', 'broker', 'Maklér 1', 'b1@t28'),
  ('00000000-0000-0000-0000-000000005b02', '00000000-0000-0000-0000-00000005f022', 'broker', 'Maklér 2', 'b2@t28'),
  ('00000000-0000-0000-0000-000000005c01', null, 'lawyer', 'Právnik 1', 'l1@t28');

do $$
declare
  a constant uuid := '00000000-0000-0000-0000-000000005a01';
  b1 constant uuid := '00000000-0000-0000-0000-000000005b01';
  b2 constant uuid := '00000000-0000-0000-0000-000000005b02';
  l1 constant uuid := '00000000-0000-0000-0000-000000005c01';
  br constant uuid := '00000000-0000-0000-0000-00000005f022';
  c1 uuid; m1 uuid; n int; failed boolean; bd date; ad text; det jsonb;
  good constant jsonb := '[{"name":"Vzorová Eva","address":"Hlavná 1, 034 01 Ružomberok","birthDate":"1970-01-01","share":"1/2","isClient":true},
                           {"name":"Vzorový Jozef","address":"Hlavná 1, 034 01 Ružomberok","birthDate":"1968-02-02","share":"1/2","isClient":false}]';
begin
  insert into clients (owner_id, branch_id, full_name, source) values (b1, br, 'Vzorová Eva', 'manual') returning id into c1;
  insert into mandates (client_id, broker_id, branch_id, title) values (c1, b1, br, 'T28 Byt A') returning id into m1;

  -- A. zápis len cez funkciu, len vlastný nábor, len so súhlasom
  perform pg_temp.login(b1);
  begin insert into mandate_owners (mandate_id, position, full_name) values (m1, 1, 'X'); failed := false;
  exception when insufficient_privilege then failed := true; end;
  assert failed, 'A1 priamy insert musí zlyhať';

  failed := false;
  begin perform save_mandate_owners(m1, good::jsonb, false); exception when others then failed := true; end;
  assert failed, 'A2 bez súhlasu klienta zápis zlyhá';
  failed := false;
  begin perform save_mandate_owners(m1, good::jsonb, null); exception when others then failed := true; end;
  assert failed, 'A3 s neurčeným súhlasom zápis zlyhá';

  perform pg_temp.login(b2);
  failed := false;
  begin perform save_mandate_owners(m1, good::jsonb, true); exception when others then failed := true; end;
  assert failed, 'A4 cudzí maklér nemôže zapisovať';

  -- B. poistky na obsah
  perform pg_temp.login(b1);
  failed := false;
  begin perform save_mandate_owners(m1, '[{"name":"Vzorová Eva","address":"Hlavná 1","rodneCislo":"7001011234"}]'::jsonb, true); exception when others then failed := true; end;
  assert failed, 'B1 neznáme pole (rodné číslo) sa odmietne';
  failed := false;
  begin perform save_mandate_owners(m1, '[{"name":"Vzorová Eva 700101/1234","address":"Hlavná 1"}]'::jsonb, true); exception when others then failed := true; end;
  assert failed, 'B2 rodné číslo v mene sa odmietne';
  failed := false;
  begin perform save_mandate_owners(m1, '[{"name":"Vzorová Eva","address":"Hlavná 1, r.č. 7001011234"}]'::jsonb, true); exception when others then failed := true; end;
  assert failed, 'B3 rodné číslo v adrese sa odmietne';
  failed := false;
  begin perform save_mandate_owners(m1, '[{"name":"A","isClient":true},{"name":"B","isClient":true}]'::jsonb, true); exception when others then failed := true; end;
  assert failed, 'B4 dvaja klienti sa odmietnu';
  failed := false;
  begin perform save_mandate_owners(m1, '[{"name":"A","birthDate":"1970-13-45"}]'::jsonb, true); exception when others then failed := true; end;
  assert failed, 'B5 neplatný dátum narodenia sa odmietne';
  failed := false;
  begin perform save_mandate_owners(m1, '[]'::jsonb, true); exception when others then failed := true; end;
  assert failed, 'B6 prázdny zoznam sa odmietne';
  select count(*) into n from mandate_owners where mandate_id = m1;
  assert n = 0, 'B7 po odmietnutých pokusoch sa nič nezapísalo';

  -- C. úspešný zápis, klient dostane adresu a dátum narodenia, audit bez osobných údajov
  n := save_mandate_owners(m1, good::jsonb, true);
  assert n = 2, 'C1 zapísaní dvaja vlastníci';
  perform pg_temp.logout();
  select birth_date, address into bd, ad from clients where id = c1;
  assert bd = date '1970-01-01' and ad = 'Hlavná 1, 034 01 Ružomberok', 'C2 klient dostal dátum narodenia a adresu';
  select detail into det from audit_log where action = 'mandate.owners_saved' and entity_id = m1::text order by id desc limit 1;
  assert det = '{"count": 2}'::jsonb, 'C3 audit nesie len počet';
  -- opätovný zápis nahradí zoznam a neprepíše údaj klienta zadaný ručne
  update clients set address = 'Ručne 5, Ružomberok', birth_date = date '1971-03-03' where id = c1;
  perform pg_temp.login(b1);
  n := save_mandate_owners(m1, '[{"name":"Vzorová Eva","address":"Iná 9","birthDate":"1970-01-01","isClient":true}]'::jsonb, true);
  assert n = 1, 'C4 zoznam sa nahradí';
  perform pg_temp.logout();
  select birth_date, address into bd, ad from clients where id = c1;
  assert bd = date '1971-03-03' and ad = 'Ručne 5, Ružomberok', 'C5 ručne zadané údaje klienta sa neprepíšu';

  -- D. čítanie
  perform pg_temp.login(b1);
  select count(*) into n from mandate_owners where mandate_id = m1;
  assert n = 1, 'D1 maklér vidí vlastníkov svojho náboru';
  perform pg_temp.login(b2);
  select count(*) into n from mandate_owners;
  assert n = 0, 'D2 cudzí maklér nevidí nič';
  perform pg_temp.login(l1);
  select count(*) into n from mandate_owners;
  assert n = 0, 'D3 právnik nevidí nič';
  perform pg_temp.login(a);
  select count(*) into n from mandate_owners where mandate_id = m1;
  assert n = 1, 'D4 admin vidí';
  perform pg_temp.login('00000000-0000-0000-0000-000000000000', 'anon');
  failed := false;
  begin perform count(*) from mandate_owners; exception when insufficient_privilege then failed := true; end;
  assert failed, 'D5 anon nemá prístup';
  failed := false;
  begin perform save_mandate_owners(m1, good::jsonb, true); exception when insufficient_privilege then failed := true; end;
  assert failed, 'D6 anon nesmie volať funkciu';

  -- E. anonymizácia náboru zmaže vlastníkov
  perform pg_temp.logout();
  update mandates set anonymized_at = now() where id = m1;
  select count(*) into n from mandate_owners where mandate_id = m1;
  assert n = 0, 'E1 anonymizácia zmaže vlastníkov';

  raise notice 'VŠETKY TESTY 0033 PRESLI';
end $$;
rollback;
