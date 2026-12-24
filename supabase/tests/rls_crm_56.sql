-- Testy k migrácii 0072 (Nahlásiť problém). Spúšťa sa PO 0072. Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = výsledok "VŠETKY TESTY 0072 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000ac01', 'b1@t56'), ('00000000-0000-0000-0000-00000000ac02', 'b2@t56'), ('00000000-0000-0000-0000-00000000ac03', 'a1@t56');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-0000000af056', 'T56-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-00000000ac01', '00000000-0000-0000-0000-0000000af056', 'broker', 'Maklér 1', 'b1@t56'),
  ('00000000-0000-0000-0000-00000000ac02', '00000000-0000-0000-0000-0000000af056', 'broker', 'Maklér 2', 'b2@t56'),
  ('00000000-0000-0000-0000-00000000ac03', '00000000-0000-0000-0000-0000000af056', 'admin', 'Admin 1', 'a1@t56');

do $$
declare
  b1 constant uuid := '00000000-0000-0000-0000-00000000ac01';
  b2 constant uuid := '00000000-0000-0000-0000-00000000ac02';
  a1 constant uuid := '00000000-0000-0000-0000-00000000ac03';
  n int; failed boolean; rid uuid;
begin
  -- A. maklér nahlási; admin dostane upozornenie, maklér nie
  perform pg_temp.login(b1);
  rid := report_issue('/crm/klienti/', 'Nejde uložiť poznámku');
  assert rid is not null, 'A1 hlásenie sa uloží';
  perform pg_temp.login(null, 'service_role');
  select count(*) into n from notifications where staff_id = a1 and kind = 'problem'; assert n = 1, 'A2 admin dostane upozornenie';
  select count(*) into n from notifications where staff_id = b1 and kind = 'problem'; assert n = 0, 'A3 odosielateľ nie';

  -- B. viditeľnosť: maklér len svoje, admin všetky
  perform pg_temp.login(b2);
  select count(*) into n from issue_reports; assert n = 0, 'B1 cudzie hlásenie maklér nevidí';
  perform pg_temp.login(b1);
  select count(*) into n from issue_reports; assert n = 1, 'B2 svoje vidí';
  perform pg_temp.login(a1);
  select count(*) into n from issue_reports; assert n = 1, 'B3 admin vidí všetky';

  -- C. priamy zápis zakázaný, zlé vstupy odmietnuté
  perform pg_temp.login(b1);
  failed := false;
  begin insert into issue_reports (staff_id, page, message) values (b1, '/crm/', 'priamy zápis'); exception when others then failed := true; end;
  assert failed, 'C1 priamy zápis zakázaný';
  failed := false;
  begin perform report_issue('/crm/', 'ab'); exception when others then failed := true; end;
  assert failed, 'C2 príliš krátke';
  failed := false;
  begin perform report_issue('/crm/', repeat('x', 2001)); exception when others then failed := true; end;
  assert failed, 'C3 príliš dlhé';
  rid := report_issue('https://evil.sk/?x=1', 'Stránka sa zmení na úvod');
  perform pg_temp.login(a1);
  select count(*) into n from issue_reports where page = '/crm/'; assert n = 1, 'C4 neplatná stránka sa nahradí úvodom';

  -- D. limit 10 za hodinu
  perform pg_temp.login(b2);
  for i in 1..10 loop perform report_issue('/crm/', 'Hlásenie číslo ' || i); end loop;
  failed := false;
  begin perform report_issue('/crm/', 'Jedenáste hlásenie'); exception when others then failed := true; end;
  assert failed, 'D1 limit 10 za hodinu';

  -- E. vyriešiť smie len admin
  perform pg_temp.login(b1);
  failed := false;
  begin perform resolve_issue(rid, true); exception when others then failed := true; end;
  assert failed, 'E1 maklér nevyrieši';
  perform pg_temp.login(a1);
  perform resolve_issue(rid, true);
  select count(*) into n from issue_reports where id = rid and status = 'vyriesene' and resolved_by = a1; assert n = 1, 'E2 admin vyrieši';

  -- F. anon nič
  perform pg_temp.login(null, 'anon');
  failed := false;
  begin perform count(*) from issue_reports; exception when others then failed := true; end;
  assert failed, 'F1 anon nečíta';
  failed := false;
  begin perform report_issue('/crm/', 'Anonymné hlásenie'); exception when others then failed := true; end;
  assert failed, 'F2 anon nehlási';
  reset role;
end $$;

select 'VŠETKY TESTY 0072 PRESLI' as result;
rollback;
