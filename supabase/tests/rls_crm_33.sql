-- Testy k migrácii 0045 (Úlohy). Spúšťa sa PO 0045.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0045 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000003a45', 'a1@t33'), ('00000000-0000-0000-0000-000000003b45', 'b1@t33'),
  ('00000000-0000-0000-0000-000000003b46', 'b2@t33'), ('00000000-0000-0000-0000-000000003c45', 'f1@t33');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000003f045', 'T33-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000003a45', '00000000-0000-0000-0000-00000003f045', 'admin', 'Admin T33', 'a1@t33'),
  ('00000000-0000-0000-0000-000000003b45', '00000000-0000-0000-0000-00000003f045', 'broker', 'Maklér 1', 'b1@t33'),
  ('00000000-0000-0000-0000-000000003b46', '00000000-0000-0000-0000-00000003f045', 'broker', 'Maklér 2', 'b2@t33'),
  ('00000000-0000-0000-0000-000000003c45', '00000000-0000-0000-0000-00000003f045', 'finance', 'Financie T33', 'f1@t33');

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000003a45';
  b1 constant uuid := '00000000-0000-0000-0000-000000003b45';
  b2 constant uuid := '00000000-0000-0000-0000-000000003b46';
  f1 constant uuid := '00000000-0000-0000-0000-000000003c45';
  br constant uuid := '00000000-0000-0000-0000-00000003f045';
  c1 uuid; c2 uuid; t1 uuid; t2 uuid; t3 uuid; n int; r crm_tasks;
begin
  insert into clients (owner_id, branch_id, full_name, source) values (b1, br, 'T33 Klient Jedna', 'manual') returning id into c1;
  insert into clients (owner_id, branch_id, full_name, source) values (b2, br, 'T33 Klient Dva', 'manual') returning id into c2;

  -- A. pridanie
  perform pg_temp.login(b1);
  t1 := add_crm_task('Zavolať klientovi', current_date + 1, 'poznámka', c1, null, null);
  select * into r from crm_tasks where id = t1;
  assert r.owner_id = b1 and r.created_by = b1 and r.done_at is null, 'A1 úloha patrí makléra';
  assert pg_temp.err(format('select add_crm_task(%L)', '   ')) = 'Napíšte úlohu', 'A2 prázdna';
  assert pg_temp.err(format('select add_crm_task(%L, null, null, %L)', 'Cudzí', c2)) = 'Klient nie je váš', 'A3 cudzí klient';
  assert pg_temp.err(format('select add_crm_task(%L, null, null, null, null, %L)', 'Pre kolegu', b2)) = 'Úlohu môžete pridať len sebe', 'A4 maklér nezadáva iným';
  assert pg_temp.err(format('select add_crm_task(%L)', 'RČ 850101/1234')) = 'Do úlohy nezadávajte rodné číslo ani číslo dokladu', 'A5 rodné číslo';
  assert pg_temp.err(format('select add_crm_task(%L)', repeat('x', 201))) = 'Úloha je príliš dlhá', 'A6 dĺžka';

  -- B. admin zadá makléra, viditeľnosť
  perform pg_temp.login(a1);
  t2 := add_crm_task('Pripraviť obhliadku', null, null, null, null, b2);
  select * into r from crm_tasks where id = t2;
  assert r.owner_id = b2 and r.created_by = a1, 'B1 admin zadal makléra';
  select count(*) into n from crm_tasks where title in ('Zavolať klientovi', 'Pripraviť obhliadku'); assert n = 2, 'B2 admin vidí všetky';
  perform pg_temp.login(b1);
  select count(*) into n from crm_tasks where title in ('Zavolať klientovi', 'Pripraviť obhliadku'); assert n = 1, 'B3 maklér vidí len svoje';
  perform pg_temp.login(f1);
  select count(*) into n from crm_tasks; assert n = 0, 'B4 financie nevidia';
  assert pg_temp.err(format('select add_crm_task(%L)', 'X')) = 'Nedostatočné oprávnenie', 'B5 financie nepridávajú';

  -- C. splnenie, zmazanie
  perform pg_temp.login(b2);
  assert pg_temp.err(format('select set_crm_task_done(%L, true)', t1)) = 'Úloha nie je vaša', 'C1 cudzia úloha';
  assert pg_temp.err(format('select delete_crm_task(%L)', t1)) = 'Úloha nie je vaša', 'C2 cudzia úloha';
  perform set_crm_task_done(t2, true);
  select * into r from crm_tasks where id = t2; assert r.done_at is not null, 'C3 splnená';
  perform set_crm_task_done(t2, false);
  select * into r from crm_tasks where id = t2; assert r.done_at is null, 'C4 znovu otvorená';
  perform pg_temp.login(a1);
  perform delete_crm_task(t1);
  select count(*) into n from crm_tasks where id = t1; assert n = 0, 'C5 admin zmazal';

  -- D. priamy zápis je zakázaný
  perform pg_temp.login(b2);
  assert pg_temp.err(format('insert into crm_tasks (owner_id, title) values (%L, %L)', b2, 'priamo')) is not null, 'D1 priamy insert';
  assert pg_temp.err(format('update crm_tasks set title = %L where id = %L', 'x', t2)) is not null, 'D2 priamy update';
  perform pg_temp.login(null, 'anon');
  assert pg_temp.err('select count(*) from crm_tasks') is not null, 'D3 anon';

  -- E. audit
  perform pg_temp.login(a1);
  select count(*) into n from audit_log where action in ('task.add', 'task.done', 'task.reopen', 'task.delete');
  assert n >= 5, format('E1 audit: %s', n);
end $$;

select 'VŠETKY TESTY 0045 PRESLI' as vysledok;
rollback;
