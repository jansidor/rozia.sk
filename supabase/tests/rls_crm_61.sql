-- Testy k migrácii 0080 (záznam pádov). Spúšťa sa PO 0080. Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = výsledok "VŠETKY TESTY 0080 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000bd01', 'b1@t61'), ('00000000-0000-0000-0000-00000000bd03', 'a1@t61');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-0000000af061', 'T61-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-00000000bd01', '00000000-0000-0000-0000-0000000af061', 'broker', 'Maklér 1', 'b1@t61'),
  ('00000000-0000-0000-0000-00000000bd03', '00000000-0000-0000-0000-0000000af061', 'admin', 'Admin 1', 'a1@t61');

do $$
declare
  b1 constant uuid := '00000000-0000-0000-0000-00000000bd01';
  a1 constant uuid := '00000000-0000-0000-0000-00000000bd03';
  n int; occ int; failed boolean; eid uuid;
begin
  -- A. server zapíše cez servisnú rolu, rovnaká chyba sa zlúči, nová pošle adminovi jedno upozornenie
  perform pg_temp.login(null, 'service_role');
  perform log_error_system('server', '/crm/klienti/[id]', 'render: Boom', 'abc123');
  perform log_error_system('server', '/crm/klienti/[id]', 'render: Boom', 'abc123');
  select count(*), max(occurrences) into n, occ from error_logs where route = '/crm/klienti/[id]'; assert n = 1 and occ = 2, 'A1 rovnaké chyby sa zlúčia';
  select count(*) into n from notifications where staff_id = a1 and kind = 'problem' and title like 'Pád Rozie%'; assert n = 1, 'A2 jedno upozornenie adminovi';

  -- B. zlá cesta sa zmení na koreň
  perform log_error_system('server', 'https://evil.sk/?x=1', 'x', null);
  select count(*) into n from error_logs where route = '/' and message = 'x'; assert n = 1, 'B1 zlá cesta dá koreň';

  -- C. maklér zapíše z prehliadača, ale nič nečíta a nevolá serverovú funkciu
  perform pg_temp.login(b1);
  perform log_error('/crm/ulohy/', 'TypeError: x', null);
  select count(*) into n from error_logs; assert n = 0, 'C1 maklér pády nečíta';
  failed := false;
  begin perform log_error_system('server', '/crm/', 'x', null); exception when others then failed := true; end;
  assert failed, 'C2 maklér nevolá serverovú funkciu';
  failed := false;
  begin insert into error_logs (fingerprint, kind, route, message) values ('x', 'server', '/', 'x'); exception when others then failed := true; end;
  assert failed, 'C3 priamy zápis zakázaný';
  failed := false;
  begin perform resolve_error(gen_random_uuid(), true); exception when others then failed := true; end;
  assert failed, 'C4 maklér nevyrieši';

  -- D. admin číta a rieši; opakovaný výskyt vyriešenú chybu otvorí znova
  perform pg_temp.login(a1);
  select count(*) into n from error_logs; assert n = 3, 'D1 admin vidí všetky';
  select id into eid from error_logs where route = '/crm/ulohy/';
  perform resolve_error(eid, true);
  select count(*) into n from error_logs where id = eid and status = 'vyriesene'; assert n = 1, 'D2 vyriešené';
  perform pg_temp.login(null, 'service_role');
  perform log_error_system('prehliadac', '/crm/ulohy/', 'TypeError: x', null);
  select count(*) into n from error_logs where id = eid and status = 'novy'; assert n = 1, 'D3 nový výskyt otvorí znova';

  -- E. anon nič
  perform pg_temp.login(null, 'anon');
  failed := false;
  begin perform count(*) from error_logs; exception when others then failed := true; end;
  assert failed, 'E1 anon nečíta';
  reset role;
end $$;

select 'VŠETKY TESTY 0080 PRESLI' as result;
rollback;
