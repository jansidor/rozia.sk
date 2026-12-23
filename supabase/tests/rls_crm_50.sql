-- Testy k migrácii 0064 (narodeniny). Spúšťa sa PO 0064. Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = výsledok "VŠETKY TESTY 0064 PRESLI". Dáta sú vymyslené, dátumy sa počítajú od dnešného dňa.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000064a1', 'a1@t64'), ('00000000-0000-0000-0000-0000000064b1', 'b1@t64'),
  ('00000000-0000-0000-0000-0000000064b2', 'b2@t64'), ('00000000-0000-0000-0000-0000000064f1', 'f1@t64');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000064c001', 'T64-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-0000000064a1', '00000000-0000-0000-0000-00000064c001', 'admin', 'Admin T64', 'a1@t64'),
  ('00000000-0000-0000-0000-0000000064b1', '00000000-0000-0000-0000-00000064c001', 'broker', 'Maklér Jeden', 'b1@t64'),
  ('00000000-0000-0000-0000-0000000064b2', '00000000-0000-0000-0000-00000064c001', 'broker', 'Maklér Dva', 'b2@t64'),
  ('00000000-0000-0000-0000-0000000064f1', null, 'finance', 'Financie T64', 'f1@t64');
-- Kolega Dva má narodeniny o 3 dni, admin o 20 dní
insert into staff_profiles (staff_id, birth_date) values
  ('00000000-0000-0000-0000-0000000064b2', ((now() at time zone 'Europe/Bratislava')::date + 3) - interval '35 years'),
  ('00000000-0000-0000-0000-0000000064a1', ((now() at time zone 'Europe/Bratislava')::date + 20) - interval '50 years');
insert into clients (id, owner_id, branch_id, full_name, birth_date) values
  ('00000000-0000-0000-0000-00000064d001', '00000000-0000-0000-0000-0000000064b1', '00000000-0000-0000-0000-00000064c001', 'Klient Jeden', ((now() at time zone 'Europe/Bratislava')::date + 1) - interval '40 years'),
  ('00000000-0000-0000-0000-00000064d002', '00000000-0000-0000-0000-0000000064b2', '00000000-0000-0000-0000-00000064c001', 'Klient Dva', (now() at time zone 'Europe/Bratislava')::date - interval '30 years'),
  ('00000000-0000-0000-0000-00000064d003', '00000000-0000-0000-0000-0000000064b1', '00000000-0000-0000-0000-00000064c001', 'Klient Včera', ((now() at time zone 'Europe/Bratislava')::date - 1) - interval '30 years');

do $$
declare
  a constant uuid := '00000000-0000-0000-0000-0000000064a1';
  b1 constant uuid := '00000000-0000-0000-0000-0000000064b1';
  b2 constant uuid := '00000000-0000-0000-0000-0000000064b2';
  f constant uuid := '00000000-0000-0000-0000-0000000064f1';
  c1 constant uuid := '00000000-0000-0000-0000-00000064d001';
  c2 constant uuid := '00000000-0000-0000-0000-00000064d002';
  n int; txt text; failed boolean; d date;
begin
  -- A. kto čo vidí
  perform pg_temp.login(b1);
  select string_agg(who, ',' order by on_date, who) into txt from upcoming_birthdays(7);
  assert txt = 'Klient Jeden,Maklér Dva', format('A1 maklér 1 vidí svojho klienta a kolegu, nie cudzieho klienta ani vzdialené narodeniny: %s', txt);
  select count(*) into n from upcoming_birthdays(7) where who = 'Klient Včera'; assert n = 0, 'A2 včerajšie narodeniny nie sú v zozname';
  select count(*) into n from upcoming_birthdays(30) where who = 'Admin T64'; assert n = 1, 'A3 po rozšírení na 30 dní je vidno aj admina';
  select count(*) into n from upcoming_birthdays(7) where who = 'Maklér Jeden'; assert n = 0, 'A4 vlastné narodeniny sa nezobrazujú';
  select kind, on_date into txt, d from upcoming_birthdays(7) where who = 'Klient Jeden'; assert txt = 'klient' and d = (now() at time zone 'Europe/Bratislava')::date + 1, 'A5 druh a dátum';
  perform pg_temp.login(b2);
  select count(*) into n from upcoming_birthdays(7) where who = 'Klient Dva'; assert n = 1, 'A6 dnešné narodeniny klienta 2 vidí jeho maklér';
  select count(*) into n from upcoming_birthdays(7) where who = 'Klient Jeden'; assert n = 0, 'A7 klienta kolegu nevidí';
  perform pg_temp.login(a);
  select count(*) into n from upcoming_birthdays(7) where kind = 'klient'; assert n = 2, 'A8 admin vidí klientov všetkých makléra';
  perform pg_temp.login(f);
  failed := false; begin perform upcoming_birthdays(7); exception when others then failed := true; end;
  assert failed, 'A9 Financie funkciu nevolajú';

  -- B. uloženie dátumu klienta
  perform pg_temp.login(b1);
  perform set_client_birth(c1, date '1980-05-05');
  select birth_date into d from clients where id = c1; assert d = date '1980-05-05', 'B1 maklér uloží dátum svojho klienta';
  failed := false; begin perform set_client_birth(c2, date '1980-05-05'); exception when others then failed := true; end;
  assert failed, 'B2 cudzieho klienta maklér nemení';
  failed := false; begin perform set_client_birth(c1, current_date + 1); exception when others then failed := true; end;
  assert failed, 'B3 dátum v budúcnosti';
  failed := false; begin perform set_client_birth(c1, date '1800-01-01'); exception when others then failed := true; end;
  assert failed, 'B4 príliš starý dátum';
  perform set_client_birth(c1, null);
  select birth_date into d from clients where id = c1; assert d is null, 'B5 dátum sa dá zmazať';
  perform pg_temp.login(a);
  perform set_client_birth(c2, date '1990-01-01');
  reset role; perform set_config('request.jwt.claims', '', true);
  select count(*) into n from audit_log where action = 'client.birth'; assert n = 3, 'B6 audit zmien';
  select count(*) into n from audit_log where action = 'client.birth' and detail::text like '%19%'; assert n = 0, 'B7 audit neobsahuje samotný dátum';
end $$;

select 'VŠETKY TESTY 0064 PRESLI' as vysledok;
rollback;
