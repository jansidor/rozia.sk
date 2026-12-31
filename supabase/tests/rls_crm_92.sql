-- Testy k migrácii 0092 (druh Obhliadka a väzba udalosti na klienta a nábor). Spúšťa sa PO 0092. Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = výsledok "VŠETKY TESTY 0092 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000092a1', 'b1@t92'), ('00000000-0000-0000-0000-0000000092a2', 'b2@t92'), ('00000000-0000-0000-0000-0000000092a3', 'a1@t92');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000092f092', 'T92-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email, active) values
  ('00000000-0000-0000-0000-0000000092a1', '00000000-0000-0000-0000-00000092f092', 'broker', 'Maklér 1', 'b1@t92', true),
  ('00000000-0000-0000-0000-0000000092a2', '00000000-0000-0000-0000-00000092f092', 'broker', 'Maklér 2', 'b2@t92', true),
  ('00000000-0000-0000-0000-0000000092a3', '00000000-0000-0000-0000-00000092f092', 'admin', 'Admin 1', 'a1@t92', true);

do $$
declare
  b1 constant uuid := '00000000-0000-0000-0000-0000000092a1';
  b2 constant uuid := '00000000-0000-0000-0000-0000000092a2';
  a1 constant uuid := '00000000-0000-0000-0000-0000000092a3';
  br constant uuid := '00000000-0000-0000-0000-00000092f092';
  c1 uuid; c2 uuid; c3 uuid; m1 uuid; m2 uuid; ev uuid; plain uuid; n int; failed boolean; r record;
begin
  insert into clients (owner_id, branch_id, full_name, source) values (b1, br, 'T92 Klient 1', 'manual') returning id into c1;
  insert into clients (owner_id, branch_id, full_name, source) values (b2, br, 'T92 Klient 2', 'manual') returning id into c2;
  insert into mandates (client_id, broker_id, branch_id, title) values (c1, b1, br, 'T92 Byt 1') returning id into m1;
  insert into mandates (client_id, broker_id, branch_id, title) values (c2, b2, br, 'T92 Byt 2') returning id into m2;

  perform pg_temp.login(b1);
  ev := save_crm_event(null, 'Obhliadka', 'viewing', '2027-02-10', '2027-02-10', '10:00', '11:00', null, c1, m1);
  plain := save_crm_event(null, 'Školenie', 'work', '2027-02-10', '2027-02-10');
  assert ev is not null and plain is not null, 'A1 obhliadka aj bežná udalosť sa uložia';

  failed := false;
  begin perform save_crm_event(null, 'Obhliadka', 'viewing', '2027-02-10', '2027-02-10', null, null, null, c2, null); exception when others then failed := true; end;
  assert failed, 'A2 cudzieho klienta maklér nepridá';
  failed := false;
  begin perform save_crm_event(null, 'Obhliadka', 'viewing', '2027-02-10', '2027-02-10', null, null, null, null, m2); exception when others then failed := true; end;
  assert failed, 'A3 cudzí nábor maklér nepridá';
  failed := false;
  begin perform save_crm_event(null, 'X', 'zly', '2027-02-10', '2027-02-10'); exception when others then failed := true; end;
  assert failed, 'A4 neplatný druh stále nejde';

  select * into r from crm_events_between('2027-02-01', '2027-03-01') where id = ev;
  assert r.mine and r.category = 'viewing' and r.client_id = c1 and r.client_name = 'T92 Klient 1' and r.mandate_id = m1 and r.mandate_title = 'T92 Byt 1', 'B1 majiteľ vidí väzbu';
  select * into r from crm_events_between('2027-02-01', '2027-03-01') where id = plain;
  assert r.client_id is null and r.mandate_id is null, 'B2 bežná udalosť bez väzby';

  -- úprava bez väzby ju nezruší
  perform save_crm_event(ev, 'Obhliadka 2', 'viewing', '2027-02-10', '2027-02-10', '10:00', '11:00', null);
  select * into r from crm_events_between('2027-02-01', '2027-03-01') where id = ev;
  assert r.title = 'Obhliadka 2' and r.client_id = c1 and r.mandate_id = m1, 'B3 úprava zachová väzbu';

  perform pg_temp.login(b2);
  select * into r from crm_events_between('2027-02-01', '2027-03-01') where id = ev;
  assert r.id is not null and not r.mine and r.title = 'Obhliadka 2', 'C1 kolega vidí názov a čas';
  assert r.client_id is null and r.client_name is null and r.mandate_id is null and r.mandate_title is null and r.note is null, 'C2 kolega nevidí väzbu na klienta ani nábor';

  perform pg_temp.login(a1);
  select * into r from crm_events_between('2027-02-01', '2027-03-01') where id = ev;
  assert r.client_id is null and r.client_name is null, 'C3 ani admin nevidí väzbu cudzej udalosti';
  ev := save_crm_event(null, 'Obhliadka admin', 'viewing', '2027-02-11', '2027-02-11', null, null, null, c2, m2);
  assert ev is not null, 'C4 admin môže pridať väzbu na ktoréhokoľvek klienta';

  -- .ics a Google: funkcie pre servisný kľúč vracajú len názov a čas, nie väzbu
  reset role;
  assert (select count(*) from pg_proc p where p.proname = 'calendar_feed_events' and pg_get_function_result(p.oid) like '%client%') = 0, 'D1 odber .ics nevracia klienta';
  assert (select count(*) from pg_proc p where p.proname = 'calendar_sync_events' and pg_get_function_result(p.oid) like '%client%') = 0, 'D2 Google zápis nevracia klienta';

  -- zmazaný klient neruší udalosť
  insert into clients (owner_id, branch_id, full_name, source) values (b1, br, 'T92 Klient 3', 'manual') returning id into c3;
  perform pg_temp.login(b1);
  ev := save_crm_event(null, 'Obhliadka 3', 'viewing', '2027-02-12', '2027-02-12', null, null, null, c3, null);
  reset role;
  delete from clients where id = c3;
  perform pg_temp.login(b1);
  select count(*) into n from crm_events_between('2027-02-01', '2027-03-01') where title = 'Obhliadka 3' and client_id is null; assert n = 1, 'E1 po zmazaní klienta udalosť ostane bez väzby';

  raise notice 'VŠETKY TESTY 0092 PRESLI';
end $$;
rollback;
