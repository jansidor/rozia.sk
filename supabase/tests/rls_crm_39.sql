-- Testy k migrácii 0051 (import klientov). Spúšťa sa PO 0051. Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = výsledok "VŠETKY TESTY 0051 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000005b01', 'b1@t39'), ('00000000-0000-0000-0000-000000005b02', 'b2@t39');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000005f022', 'T39-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000005b01', '00000000-0000-0000-0000-00000005f022', 'broker', 'Maklér 1', 'b1@t39'),
  ('00000000-0000-0000-0000-000000005b02', '00000000-0000-0000-0000-00000005f022', 'broker', 'Maklér 2', 'b2@t39');

do $$
declare
  b1 constant uuid := '00000000-0000-0000-0000-000000005b01';
  b2 constant uuid := '00000000-0000-0000-0000-000000005b02';
  br constant uuid := '00000000-0000-0000-0000-00000005f022';
  p jsonb; res jsonb; n int; failed boolean;
begin
  insert into clients (owner_id, branch_id, full_name, phone, email, source) values
    (b1, br, 'T39 Môj', '+421 901 111 222', 'moj@t39.sk', 'manual'),
    (b2, br, 'T39 Cudzí', '0902 333 444', 'Cudzi@T39.sk', 'manual');

  perform pg_temp.login(b1);
  -- A. náhľad: nový, môj (telefón v inom tvare), cudzí (e-mail veľkými), duplicita v súbore, neúplný
  p := preview_client_import('[
    {"full_name":"Nový","phone":"0905 555 666","email":""},
    {"full_name":"Môj dupl","phone":"00421901111222","email":""},
    {"full_name":"Cudzí dupl","phone":"","email":"cudzi@t39.sk"},
    {"full_name":"Nový znova","phone":"0905555666","email":""},
    {"full_name":"","phone":"0906 000 111","email":""}]'::jsonb);
  assert p -> 0 ->> 'status' = 'new', 'A1';
  assert p -> 1 ->> 'status' = 'own' and p -> 1 ->> 'client_id' is not null, 'A2';
  assert p -> 2 ->> 'status' = 'other', 'A3';
  assert (p -> 2 ->> 'client_id') is null, 'A4 cudzí klient bez id';
  assert p::text not like '%Cudzí%' and p::text not like '%T39 Cud%', 'A5 bez údajov cudzieho';
  assert p -> 3 ->> 'status' = 'file', 'A6';
  assert p -> 4 ->> 'status' = 'invalid', 'A7';

  -- B. import vloží len nových a opakovaný import nič nepridá
  res := import_clients('[{"full_name":"Nový","phone":"0905 555 666"},{"full_name":"Cudzí dupl","email":"cudzi@t39.sk"}]'::jsonb);
  assert (res ->> 'imported')::int = 1 and (res ->> 'other')::int = 1, format('B1 %s', res);
  select count(*) into n from clients where full_name = 'Nový' and owner_id = b1 and source = 'csv-import';
  assert n = 1, 'B2';
  res := import_clients('[{"full_name":"Nový","phone":"0905 555 666"}]'::jsonb);
  assert (res ->> 'imported')::int = 0 and (res ->> 'own')::int = 1, 'B3';

  -- C. práva
  perform pg_temp.login(b1, 'anon');
  failed := false; begin perform preview_client_import('[]'::jsonb); exception when others then failed := true; end;
  assert failed, 'C1 anon nesmie';
  perform pg_temp.login(b1);
  failed := false; begin perform classify_client_rows('[{"full_name":"x","phone":"0901000000"}]'::jsonb); exception when others then failed := true; end;
  assert failed, 'C2 interná funkcia nie je volateľná';
  failed := false; begin perform import_clients('[]'::jsonb); exception when others then failed := true; end;
  assert failed, 'C3 prázdny súbor';
end $$;

select 'VŠETKY TESTY 0051 PRESLI' as vysledok;
rollback;
