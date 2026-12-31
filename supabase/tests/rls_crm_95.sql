-- Testy k migrácii 0095 (využitie úložiska). Spúšťa sa PO 0095. Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = výsledok "VŠETKY TESTY 0095 PRESLI". Dáta sú vymyslené. V CI nie je schéma storage, test si ju v transakcii nasimuluje.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

create schema if not exists storage;
create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, metadata jsonb);
grant usage on schema storage to anon, authenticated, service_role;
grant select on storage.objects to anon, authenticated, service_role;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000be01', 'b1@t95'), ('00000000-0000-0000-0000-00000000be03', 'a1@t95');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-0000000af095', 'T95-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-00000000be01', '00000000-0000-0000-0000-0000000af095', 'broker', 'Maklér 1', 'b1@t95'),
  ('00000000-0000-0000-0000-00000000be03', '00000000-0000-0000-0000-0000000af095', 'admin', 'Admin 1', 'a1@t95');

do $$
declare
  b1 constant uuid := '00000000-0000-0000-0000-00000000be01';
  a1 constant uuid := '00000000-0000-0000-0000-00000000be03';
  n int; u bigint; l bigint; failed boolean;
begin
  delete from storage.objects;
  insert into storage.objects (bucket_id, name, metadata) values ('x', 'a', '{"size": 300000000}'), ('x', 'b', '{"size": 100}');

  -- A. admin vidí súčet a limit, maklér nie
  perform pg_temp.login(a1);
  select used_bytes, limit_bytes into u, l from storage_usage(); assert u = 300000100 and l = 1073741824, 'A1 admin vidí súčet';
  perform pg_temp.login(b1);
  failed := false;
  begin perform * from storage_usage(); exception when others then failed := true; end;
  assert failed, 'A2 maklér využitie nevidí';
  perform pg_temp.login(null, 'anon');
  failed := false;
  begin perform * from storage_usage(); exception when others then failed := true; end;
  assert failed, 'A3 anon nevidí';

  -- B. pod 70 % sa nič nepošle
  perform pg_temp.login(null, 'service_role');
  select check_storage_usage() into n; assert n = 28, 'B1 28 %';
  select count(*) into n from notifications where title like 'Úložisko Rozie%'; assert n = 0, 'B2 bez upozornenia';

  -- C. nad 70 % dostane admin jedno upozornenie, opakovanie do 7 dní ďalšie nepošle
  reset role;
  update storage.objects set metadata = '{"size": 800000000}' where name = 'a';
  perform pg_temp.login(null, 'service_role');
  select check_storage_usage() into n; assert n = 75, 'C1 75 %';
  perform check_storage_usage();
  select count(*) into n from notifications where staff_id = a1 and kind = 'problem' and title like 'Úložisko Rozie%'; assert n = 1, 'C2 jedno upozornenie';
  select count(*) into n from notifications where staff_id = b1 and title like 'Úložisko Rozie%'; assert n = 0, 'C3 maklér upozornenie nedostane';

  -- D. funkciu údržby nevolá nikto okrem servisnej roly
  perform pg_temp.login(a1);
  failed := false;
  begin perform check_storage_usage(); exception when others then failed := true; end;
  assert failed, 'D1 ani admin nevolá údržbu';
  reset role;
end $$;

select 'VŠETKY TESTY 0095 PRESLI' as result;
rollback;
