-- Testy k migrácii 0087 (legacy_deals: história obchodov zo starého CRM len na zobrazenie). Spúšťa sa PO 0087. Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = výsledok "VŠETKY TESTY 0087 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000b6601', 'b1@t66'), ('00000000-0000-0000-0000-0000000b6602', 'b2@t66'), ('00000000-0000-0000-0000-0000000b6603', 'a1@t66'), ('00000000-0000-0000-0000-0000000b6604', 'f1@t66');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-0000000af066', 'T66-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-0000000b6601', '00000000-0000-0000-0000-0000000af066', 'broker', 'Maklér 1', 'b1@t66'),
  ('00000000-0000-0000-0000-0000000b6602', '00000000-0000-0000-0000-0000000af066', 'broker', 'Maklér 2', 'b2@t66'),
  ('00000000-0000-0000-0000-0000000b6603', '00000000-0000-0000-0000-0000000af066', 'admin', 'Admin 1', 'a1@t66'),
  ('00000000-0000-0000-0000-0000000b6604', '00000000-0000-0000-0000-0000000af066', 'finance', 'Financie 1', 'f1@t66');
insert into legacy_deals (source, source_id, broker_id, kind, title, amount, sale_count, closed_at) values
  ('t66', '1', '00000000-0000-0000-0000-0000000b6601', 'provizia', 'Byt T66', 1000, 1, '2026-12-15'),
  ('t66', '2', '00000000-0000-0000-0000-0000000b6602', 'mentorstvo', 'Dom T66', 300, 0, '2026-12-15');

do $$
declare
  b1 constant uuid := '00000000-0000-0000-0000-0000000b6601';
  a1 constant uuid := '00000000-0000-0000-0000-0000000b6603';
  f1 constant uuid := '00000000-0000-0000-0000-0000000b6604';
  n int; failed boolean;
begin
  -- A. maklér vidí len svoje riadky
  perform pg_temp.login(b1);
  select count(*) into n from legacy_deals where source = 't66';
  if n <> 1 then raise exception 'A1: maklér mal vidieť 1 riadok, vidí %', n; end if;
  -- B. admin vidí všetky
  perform pg_temp.login(a1);
  select count(*) into n from legacy_deals where source = 't66';
  if n <> 2 then raise exception 'B1: admin mal vidieť 2 riadky, vidí %', n; end if;
  -- C. financie nevidia nič (rovnako ako denník pohybov)
  perform pg_temp.login(f1);
  select count(*) into n from legacy_deals where source = 't66';
  if n <> 0 then raise exception 'C1: financie nemali vidieť nič, vidia %', n; end if;
  -- D. nikto cez aplikáciu nezapisuje, ani maklér, ani admin
  perform pg_temp.login(b1);
  failed := false;
  begin insert into legacy_deals (source, source_id, broker_id, kind, amount, closed_at) values ('t66', '9', b1, 'provizia', 1, '2026-01-01'); exception when others then failed := true; end;
  if not failed then raise exception 'D1: maklér nesmel vložiť riadok'; end if;
  perform pg_temp.login(a1);
  failed := false;
  begin update legacy_deals set amount = 1 where source = 't66'; exception when others then failed := true; end;
  if not failed then raise exception 'D2: admin nesmel meniť riadok'; end if;
  failed := false;
  begin delete from legacy_deals where source = 't66'; exception when others then failed := true; end;
  if not failed then raise exception 'D3: admin nesmel mazať riadok'; end if;
  -- E. anon nevidí nič
  perform pg_temp.login(null, 'anon');
  failed := false;
  begin perform 1 from legacy_deals limit 1; exception when others then failed := true; end;
  if not failed then raise exception 'E1: anon nesmel čítať'; end if;
  -- F. duplicita (source, source_id) sa odmietne
  reset role;
  failed := false;
  begin insert into legacy_deals (source, source_id, broker_id, kind, amount, closed_at) values ('t66', '1', b1, 'provizia', 1, '2026-01-01'); exception when unique_violation then failed := true; end;
  if not failed then raise exception 'F1: duplicitný riadok mal byť odmietnutý'; end if;
  raise notice 'VŠETKY TESTY 0087 PRESLI';
end $$;

rollback;
