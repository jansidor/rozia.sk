-- Testy k migrácii 0049 (termíny náboru). Spúšťa sa PO 0049.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0049 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000003a49', 'a1@t37'), ('00000000-0000-0000-0000-000000003b4b', 'b1@t37'),
  ('00000000-0000-0000-0000-000000003b4c', 'b2@t37'), ('00000000-0000-0000-0000-000000003c49', 'f1@t37');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000003f049', 'T37-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000003a49', '00000000-0000-0000-0000-00000003f049', 'admin', 'Admin T37', 'a1@t37'),
  ('00000000-0000-0000-0000-000000003b4b', '00000000-0000-0000-0000-00000003f049', 'broker', 'Maklér 1', 'b1@t37'),
  ('00000000-0000-0000-0000-000000003b4c', '00000000-0000-0000-0000-00000003f049', 'broker', 'Maklér 2', 'b2@t37'),
  ('00000000-0000-0000-0000-000000003c49', '00000000-0000-0000-0000-00000003f049', 'finance', 'Financie T37', 'f1@t37');

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000003a49';
  b1 constant uuid := '00000000-0000-0000-0000-000000003b4b';
  b2 constant uuid := '00000000-0000-0000-0000-000000003b4c';
  f1 constant uuid := '00000000-0000-0000-0000-000000003c49';
  br constant uuid := '00000000-0000-0000-0000-00000003f049';
  c1 uuid; m1 uuid; m2 uuid; n int; d1 uuid; d2 date := current_date + 20;
begin
  insert into clients (owner_id, branch_id, full_name, source) values (b1, br, 'T37 Klient', 'manual') returning id into c1;
  insert into mandates (client_id, broker_id, branch_id, title) values (c1, b1, br, 'T37 nábor 1') returning id into m1;
  insert into mandates (client_id, broker_id, branch_id, title) values (c1, b2, br, 'T37 nábor 2') returning id into m2;

  -- A. nastavenie a prepísanie
  perform pg_temp.login(b1);
  perform set_mandate_deadline(m1, 'rezervacia', d2, null);
  perform set_mandate_deadline(m1, 'rezervacia', d2 + 5, null);
  select count(*) into n from mandate_deadlines where mandate_id = m1 and kind = 'rezervacia'; assert n = 1, 'A1 jeden termín rezervácie';
  select count(*) into n from mandate_deadlines where mandate_id = m1 and kind = 'rezervacia' and due_date = d2 + 5; assert n = 1, 'A2 prepísané';
  perform set_mandate_deadline(m1, 'ine', d2, 'Obhliadka znalca');
  perform set_mandate_deadline(m1, 'ine', d2 + 1, 'Podpis u notára');
  select count(*) into n from mandate_deadlines where mandate_id = m1 and kind = 'ine'; assert n = 2, 'A3 viac termínov druhu ine';

  -- B. kontroly
  assert pg_temp.err(format('select set_mandate_deadline(%L, %L, current_date, null)', m1, 'zle')) = 'Neplatný druh termínu', 'B1 druh';
  assert pg_temp.err(format('select set_mandate_deadline(%L, %L, current_date, %L)', m1, 'ine', 'RČ 850101/1234')) = 'Neplatný popis termínu', 'B2 rodné číslo v popise';
  assert pg_temp.err(format('select set_mandate_deadline(%L, %L, %L::date, null)', m1, 'kupna', '2999-01-01')) = 'Neplatný dátum termínu', 'B3 dátum';
  assert pg_temp.err(format('select set_mandate_deadline(%L, %L, null, null)', m1, 'ine')) = 'Zadajte dátum termínu', 'B4 ine bez dátumu';
  assert pg_temp.err(format('select set_mandate_deadline(%L, %L, current_date, null)', m2, 'kupna')) = 'Nábor nie je váš', 'B5 cudzí nábor';

  -- C. viditeľnosť
  perform pg_temp.login(b2);
  select count(*) into n from mandate_deadlines where mandate_id = m1; assert n = 0, 'C1 cudzie nevidí';
  perform pg_temp.login(a1);
  select count(*) into n from mandate_deadlines where mandate_id = m1; assert n = 3, 'C2 admin vidí';
  perform pg_temp.login(f1);
  assert pg_temp.err(format('select set_mandate_deadline(%L, %L, current_date, null)', m1, 'kupna')) = 'Nedostatočné oprávnenie', 'C3 financie nezapisujú';

  -- D. zrušenie a zmazanie
  perform pg_temp.login(b1);
  perform set_mandate_deadline(m1, 'rezervacia', null, null);
  select count(*) into n from mandate_deadlines where mandate_id = m1 and kind = 'rezervacia'; assert n = 0, 'D1 zrušené';
  select id into d1 from mandate_deadlines where mandate_id = m1 and label = 'Obhliadka znalca';
  perform pg_temp.login(b2);
  assert pg_temp.err(format('select delete_mandate_deadline(%L)', d1)) is not null, 'D2 cudzie sa nemaže';
  perform pg_temp.login(b1);
  perform delete_mandate_deadline(d1);
  select count(*) into n from mandate_deadlines where mandate_id = m1 and kind = 'ine'; assert n = 1, 'D3 zmazané';

  -- E. priamy zápis, anon, audit
  assert pg_temp.err(format('insert into mandate_deadlines (mandate_id, kind, due_date) values (%L, %L, current_date)', m1, 'kupna')) is not null, 'E1 priamy insert';
  perform pg_temp.login(null, 'anon');
  assert pg_temp.err('select count(*) from mandate_deadlines') is not null, 'E2 anon';
  reset role;
  select count(*) into n from audit_log where action in ('deadline.set', 'deadline.clear', 'deadline.delete'); assert n >= 6, format('E3 audit: %s', n);
end $$;

select 'VŠETKY TESTY 0049 PRESLI' as vysledok;
rollback;
