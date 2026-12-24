-- Testy k migrácii 0077 (udalosti v Kalendári). Spúšťa sa PO 0077. Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = výsledok "VŠETKY TESTY 0077 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000cc01', 'b1@t58'), ('00000000-0000-0000-0000-00000000cc02', 'b2@t58'),
  ('00000000-0000-0000-0000-00000000cc03', 'a1@t58'), ('00000000-0000-0000-0000-00000000cc04', 'f1@t58');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-0000000cf058', 'T58-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email, active) values
  ('00000000-0000-0000-0000-00000000cc01', '00000000-0000-0000-0000-0000000cf058', 'broker', 'Maklér 1', 'b1@t58', true),
  ('00000000-0000-0000-0000-00000000cc02', '00000000-0000-0000-0000-0000000cf058', 'broker', 'Maklér 2', 'b2@t58', true),
  ('00000000-0000-0000-0000-00000000cc03', '00000000-0000-0000-0000-0000000cf058', 'admin', 'Admin 1', 'a1@t58', true),
  ('00000000-0000-0000-0000-00000000cc04', '00000000-0000-0000-0000-0000000cf058', 'finance', 'Financie', 'f1@t58', true);

do $$
declare
  b1 constant uuid := '00000000-0000-0000-0000-00000000cc01';
  b2 constant uuid := '00000000-0000-0000-0000-00000000cc02';
  a1 constant uuid := '00000000-0000-0000-0000-00000000cc03';
  f1 constant uuid := '00000000-0000-0000-0000-00000000cc04';
  n int; failed boolean; e_priv uuid; e_work uuid;
begin
  perform pg_temp.login(b1);
  e_priv := save_crm_event(null, 'Lekár', 'private', '2027-01-05', '2027-01-05', '09:00', '10:00', 'poznámka');
  e_work := save_crm_event(null, 'Školenie', 'work', '2027-01-06', '2027-01-07');
  assert e_priv is not null and e_work is not null, 'A1 udalosti sa uložia';

  failed := false;
  begin perform save_crm_event(null, '  ', 'work', '2027-01-05', '2027-01-05'); exception when others then failed := true; end;
  assert failed, 'A2 prázdny názov nejde';
  failed := false;
  begin perform save_crm_event(null, 'X', 'zly', '2027-01-05', '2027-01-05'); exception when others then failed := true; end;
  assert failed, 'A3 neplatný druh nejde';
  failed := false;
  begin perform save_crm_event(null, 'X', 'work', '2027-01-07', '2027-01-05'); exception when others then failed := true; end;
  assert failed, 'A4 koniec pred začiatkom nejde';
  failed := false;
  begin perform save_crm_event(null, 'X', 'work', '2027-01-05', '2027-01-05', null, '10:00'); exception when others then failed := true; end;
  assert failed, 'A5 koniec bez začiatku nejde';
  failed := false;
  begin perform save_crm_event(null, 'RČ 900101/1234', 'work', '2027-01-05', '2027-01-05'); exception when others then failed := true; end;
  assert failed, 'A6 rodné číslo nejde';
  failed := false;
  begin perform 1 from crm_events; exception when others then failed := true; end;
  assert failed, 'A7 priame čítanie tabuľky nejde';
  failed := false;
  begin insert into crm_events (owner_id, title, start_date, end_date) values (b1, 'obchádzam', '2027-01-05', '2027-01-05'); exception when others then failed := true; end;
  assert failed, 'A8 priamy insert nejde';

  select count(*) into n from crm_events_between('2027-01-01', '2027-02-01'); assert n = 2, 'B1 majiteľ vidí obe';

  perform pg_temp.login(b2);
  select count(*) into n from crm_events_between('2027-01-01', '2027-02-01'); assert n = 1, 'B2 kolega vidí len nesúkromnú';
  select count(*) into n from crm_events_between('2027-01-01', '2027-02-01') where title = 'Lekár'; assert n = 0, 'B3 súkromnú nevidí';
  select count(*) into n from crm_events_between('2027-01-07', '2027-01-08'); assert n = 1, 'B4 viacdňová udalosť zasiahne do rozsahu';
  select count(*) into n from crm_events_between('2027-01-08', '2027-01-09'); assert n = 0, 'B5 mimo rozsahu nič';
  failed := false;
  begin perform save_crm_event(e_work, 'Prepísané', 'work', '2027-01-06', '2027-01-07'); exception when others then failed := true; end;
  assert failed, 'C1 cudziu udalosť nejde upraviť';
  failed := false;
  begin perform delete_crm_event(e_work); exception when others then failed := true; end;
  assert failed, 'C2 cudziu udalosť nejde zmazať';

  perform pg_temp.login(a1);
  select count(*) into n from crm_events_between('2027-01-01', '2027-02-01'); assert n = 1, 'D1 ani admin nevidí súkromnú';

  perform pg_temp.login(f1);
  failed := false;
  begin perform crm_events_between('2027-01-01', '2027-02-01'); exception when others then failed := true; end;
  assert failed, 'E1 financie kalendár nemajú';

  perform pg_temp.login(b1);
  perform save_crm_event(e_work, 'Školenie 2', 'vacation', '2027-01-06', '2027-01-07');
  select count(*) into n from crm_events_between('2027-01-01', '2027-02-01') where title = 'Školenie 2' and category = 'vacation'; assert n = 1, 'F1 úprava funguje';
  perform delete_crm_event(e_work);
  select count(*) into n from crm_events_between('2027-01-01', '2027-02-01'); assert n = 1, 'F2 zmazanie funguje';

  raise notice 'VŠETKY TESTY 0077 PRESLI';
end $$;
rollback;
