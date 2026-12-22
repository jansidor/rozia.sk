-- Testy k migrácii 0048 (čas úlohy). Spúšťa sa PO 0048.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0048 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return null; exception when others then return sqlerrm; end $$;

insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000003b4a', 'b1@t36');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000003f048', 'T36-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000003b4a', '00000000-0000-0000-0000-00000003f048', 'broker', 'Maklér 1', 'b1@t36');

do $$
declare
  b1 constant uuid := '00000000-0000-0000-0000-000000003b4a';
  id1 uuid; id2 uuid; r crm_tasks; n int;
begin
  perform pg_temp.login(b1);
  id1 := add_crm_task('Obhliadka Ružomberok', '2027-01-10', null, null, null, null, '14:30');
  select * into r from crm_tasks where id = id1;
  assert r.due_time = '14:30'::time and r.due_date = '2027-01-10', 'A1 čas uložený';
  id2 := add_crm_task('Bez času', '2027-01-11');
  select * into r from crm_tasks where id = id2;
  assert r.due_time is null, 'A2 pôvodné volanie bez času funguje';
  assert pg_temp.err($q$select add_crm_task('Čas bez dátumu', null, null, null, null, null, '10:00')$q$) = 'Čas úlohy vyžaduje dátum', 'A3 čas bez dátumu';
  select count(*) into n from pg_proc where proname = 'add_crm_task'; assert n = 1, format('A4 jedna verzia funkcie: %s', n);
  assert pg_temp.err(format('insert into crm_tasks (owner_id, title, due_time) values (%L, %L, %L)', b1, 'x', '10:00')) is not null, 'A5 priamy zápis';
end $$;

select 'VŠETKY TESTY 0048 PRESLI' as vysledok;
rollback;
