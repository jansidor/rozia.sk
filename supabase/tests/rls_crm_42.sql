-- Testy k migrácii 0055 (odber kalendára). Spúšťa sa PO 0055. Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = výsledok "VŠETKY TESTY 0055 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000009b01', 'b1@t43'), ('00000000-0000-0000-0000-000000009b02', 'b2@t43');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000009f022', 'T43-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000009b01', '00000000-0000-0000-0000-00000009f022', 'broker', 'Maklér 1', 'b1@t43'),
  ('00000000-0000-0000-0000-000000009b02', '00000000-0000-0000-0000-00000009f022', 'broker', 'Maklér 2', 'b2@t43');

do $$
declare
  b1 constant uuid := '00000000-0000-0000-0000-000000009b01';
  b2 constant uuid := '00000000-0000-0000-0000-000000009b02';
  br constant uuid := '00000000-0000-0000-0000-00000009f022';
  c1 constant uuid := '00000000-0000-0000-0000-000000009c01';
  m1 constant uuid := '00000000-0000-0000-0000-000000009d01';
  t1 text; t2 text; n int; failed boolean;
begin
  insert into clients (id, owner_id, branch_id, full_name, phone, source) values (c1, b1, br, 'T43 Klient', '0905 000 222', 'manual');
  insert into mandates (id, client_id, broker_id, branch_id, title) values (m1, c1, b1, br, 'T43 nábor');
  insert into mandate_deadlines (mandate_id, kind, due_date) values (m1, 'rezervacia', current_date + 3);
  insert into crm_tasks (owner_id, title, due_date, note) values
    (b1, 'T43 úloha', current_date + 1, 'tajná poznámka'), (b1, 'T43 bez termínu', null, null), (b2, 'T43 cudzia', current_date + 1, null);
  insert into crm_tasks (owner_id, title, due_date, done_at) values (b1, 'T43 hotová', current_date + 1, now());
  insert into crm_tasks (owner_id, title, due_date) values (b1, 'T43 stará', current_date - 100);

  -- A. zapnutie: kód má 48 znakov, opakované zapnutie vráti ten istý, cudzí ho nevidí
  perform pg_temp.login(b1);
  t1 := enable_calendar_feed();
  assert t1 ~ '^[0-9a-f]{48}$', 'A1 tvar kódu';
  assert enable_calendar_feed() = t1, 'A2 rovnaký kód';
  select count(*) into n from calendar_feeds; assert n = 1, 'A3 vlastný riadok';
  perform pg_temp.login(b2);
  select count(*) into n from calendar_feeds; assert n = 0, 'A4 cudzí kód nevidí';

  -- B. priamy zápis a volanie funkcií podľa kódu prihláseným je zakázané
  perform pg_temp.login(b1);
  failed := false;
  begin insert into calendar_feeds (staff_id, token) values (b2, repeat('a', 48)); exception when others then failed := true; end;
  assert failed, 'B1 priamy zápis';
  failed := false;
  begin perform count(*) from calendar_feed_tasks(t1); exception when others then failed := true; end;
  assert failed, 'B2 prihlásený nevolá';
  perform pg_temp.login(null, 'anon');
  failed := false;
  begin perform enable_calendar_feed(); exception when others then failed := true; end;
  assert failed, 'B3 anon nezapne';
  failed := false;
  begin perform count(*) from calendar_feed_deadlines(t1); exception when others then failed := true; end;
  assert failed, 'B4 anon nevolá';

  -- C. server podľa kódu dostane len úlohy majiteľa: nesplnené, s termínom, nie staršie než 60 dní; a termín náboru
  perform pg_temp.login(null, 'service_role');
  select count(*) into n from calendar_feed_tasks(t1); assert n = 1, 'C1 len jedna úloha';
  select count(*) into n from calendar_feed_tasks(t1) where title = 'T43 úloha'; assert n = 1, 'C2 správna úloha';
  select count(*) into n from calendar_feed_deadlines(t1); assert n = 1, 'C3 termín náboru';
  select count(*) into n from calendar_feed_tasks(repeat('0', 48)); assert n = 0, 'C4 neznámy kód';
  select count(*) into n from calendar_feed_tasks('zly'); assert n = 0, 'C5 zlý tvar';

  -- D. výmena: starý kód prestane fungovať, nový funguje
  perform pg_temp.login(b1);
  t2 := rotate_calendar_feed();
  assert t2 <> t1 and t2 ~ '^[0-9a-f]{48}$', 'D1 nový kód';
  perform pg_temp.login(null, 'service_role');
  select count(*) into n from calendar_feed_tasks(t1); assert n = 0, 'D2 starý kód mŕtvy';
  select count(*) into n from calendar_feed_tasks(t2); assert n = 1, 'D3 nový kód žije';

  -- E. nábor, ktorý nie je aktívny, a neaktívny maklér sa do odberu nedostanú
  reset role;
  update mandates set status = 'predany' where id = m1;
  perform pg_temp.login(null, 'service_role');
  select count(*) into n from calendar_feed_deadlines(t2); assert n = 0, 'E1 predaný nábor bez termínov';
  reset role;
  update staff set active = false where id = b1;
  perform pg_temp.login(null, 'service_role');
  select count(*) into n from calendar_feed_tasks(t2); assert n = 0, 'E2 neaktívny maklér';
  reset role;
  update staff set active = true where id = b1;

  -- F. vypnutie: kód prestane fungovať
  perform pg_temp.login(b1);
  perform disable_calendar_feed();
  select count(*) into n from calendar_feeds; assert n = 0, 'F1 zmazané';
  perform pg_temp.login(null, 'service_role');
  select count(*) into n from calendar_feed_tasks(t2); assert n = 0, 'F2 vypnutý kód';
  reset role;
end $$;

select 'VŠETKY TESTY 0055 PRESLI' as result;
rollback;
