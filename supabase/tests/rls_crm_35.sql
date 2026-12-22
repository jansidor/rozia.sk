-- Testy k migrácii 0047 (ciele makléra). Spúšťa sa PO 0047.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0047 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000003a47', 'a1@t35'), ('00000000-0000-0000-0000-000000003b48', 'b1@t35'),
  ('00000000-0000-0000-0000-000000003b49', 'b2@t35'), ('00000000-0000-0000-0000-000000003c47', 'f1@t35');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000003f047', 'T35-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000003a47', '00000000-0000-0000-0000-00000003f047', 'admin', 'Admin T35', 'a1@t35'),
  ('00000000-0000-0000-0000-000000003b48', '00000000-0000-0000-0000-00000003f047', 'broker', 'Maklér 1', 'b1@t35'),
  ('00000000-0000-0000-0000-000000003b49', '00000000-0000-0000-0000-00000003f047', 'broker', 'Maklér 2', 'b2@t35'),
  ('00000000-0000-0000-0000-000000003c47', '00000000-0000-0000-0000-00000003f047', 'finance', 'Financie T35', 'f1@t35');

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000003a47';
  b1 constant uuid := '00000000-0000-0000-0000-000000003b48';
  b2 constant uuid := '00000000-0000-0000-0000-000000003b49';
  f1 constant uuid := '00000000-0000-0000-0000-000000003c47';
  n int; r broker_goals;
begin
  -- A. nastavenie a prepísanie
  perform pg_temp.login(b1);
  perform set_broker_goal('2027-01-01', 12000, 4);
  select * into r from broker_goals where broker_id = b1;
  assert r.target_payout = 12000 and r.target_deals = 4, 'A1 uložené';
  perform set_broker_goal('2027-01-01', 15000, null);
  select count(*) into n from broker_goals where broker_id = b1; assert n = 1, 'A2 jeden riadok na štvrťrok';
  select * into r from broker_goals where broker_id = b1; assert r.target_payout = 15000 and r.target_deals is null, 'A3 prepísané';

  -- B. kontroly
  assert pg_temp.err($q$select set_broker_goal('2027-02-01', 100, 1)$q$) = 'Neplatné obdobie cieľa', 'B1 obdobie mimo štvrťroka';
  assert pg_temp.err($q$select set_broker_goal('2027-01-05', 100, 1)$q$) = 'Neplatné obdobie cieľa', 'B2 nie prvý deň';
  assert pg_temp.err($q$select set_broker_goal('2027-04-01', -5, 1)$q$) = 'Cieľ musí byť kladné číslo', 'B3 záporný cieľ';
  assert pg_temp.err($q$select set_broker_goal('2027-04-01', 100, 0)$q$) = 'Cieľ musí byť kladné číslo', 'B4 nula obchodov';
  assert pg_temp.err(format($q$select set_broker_goal('2027-04-01', 100, 1, %L)$q$, b2)) = 'Cieľ môžete nastaviť len sebe', 'B5 cudzí cieľ';

  -- C. viditeľnosť
  perform pg_temp.login(b2);
  select count(*) into n from broker_goals; assert n = 0, 'C1 cudzie nevidí';
  perform pg_temp.login(a1);
  select count(*) into n from broker_goals; assert n = 1, 'C2 admin vidí';
  perform set_broker_goal('2027-01-01', 9000, 3, b2);
  select count(*) into n from broker_goals; assert n = 2, 'C3 admin nastaví makléra';
  assert pg_temp.err(format($q$select set_broker_goal('2027-01-01', 9000, 3, %L)$q$, f1)) = 'Vyberte makléra', 'C4 financie nie sú maklér';
  perform pg_temp.login(f1);
  select count(*) into n from broker_goals; assert n = 0, 'C5 financie nevidia';
  assert pg_temp.err($q$select set_broker_goal('2027-01-01', 100, 1)$q$) = 'Nedostatočné oprávnenie', 'C6 financie nezapisujú';

  -- D. zrušenie, priamy zápis, anon
  perform pg_temp.login(b1);
  perform set_broker_goal('2027-01-01', null, null);
  select count(*) into n from broker_goals where broker_id = b1; assert n = 0, 'D1 zrušené';
  assert pg_temp.err(format('insert into broker_goals (broker_id, period_start, target_deals) values (%L, %L, 1)', b1, '2027-04-01')) is not null, 'D2 priamy insert';
  perform pg_temp.login(null, 'anon');
  assert pg_temp.err('select count(*) from broker_goals') is not null, 'D3 anon';

  -- E. audit
  reset role;
  select count(*) into n from audit_log where action in ('goal.set', 'goal.clear'); assert n >= 4, format('E1 audit: %s', n);
end $$;

select 'VŠETKY TESTY 0047 PRESLI' as vysledok;
rollback;
