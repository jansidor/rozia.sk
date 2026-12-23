-- Testy k migrácii 0070 (Google kalendár). Spúšťa sa PO 0070. Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = výsledok "VŠETKY TESTY 0070 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000ab01', 'b1@t55'), ('00000000-0000-0000-0000-00000000ab02', 'b2@t55');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-0000000af022', 'T55-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-0000000af022', 'broker', 'Maklér 1', 'b1@t55'),
  ('00000000-0000-0000-0000-00000000ab02', '00000000-0000-0000-0000-0000000af022', 'broker', 'Maklér 2', 'b2@t55');

do $$
declare
  b1 constant uuid := '00000000-0000-0000-0000-00000000ab01';
  b2 constant uuid := '00000000-0000-0000-0000-00000000ab02';
  n int; failed boolean; s text;
begin
  -- A. server zapíše prepojenie a väzbu udalosti
  perform pg_temp.login(null, 'service_role');
  insert into google_calendar_links (staff_id, enc_token) values (b1, 'v1.k1.aaaaaaaaaaaa.bbbbbbbbbbbbbbbbbbbb'), (b2, 'v1.k1.cccccccccccc.dddddddddddddddddddd');
  insert into google_calendar_events (staff_id, source_kind, source_id, google_event_id, content_hash)
    values (b1, 'task', gen_random_uuid(), 'g1', 'h1'), (b2, 'task', gen_random_uuid(), 'g2', 'h2');

  -- B. maklér vidí len svoje prepojenie a nikdy nie token
  perform pg_temp.login(b1);
  select count(*) into n from google_calendar_links; assert n = 1, 'B1 len vlastné prepojenie';
  failed := false;
  begin perform enc_token from google_calendar_links; exception when others then failed := true; end;
  assert failed, 'B2 token prihlásený nečíta';
  failed := false;
  begin perform count(*) from google_calendar_events; exception when others then failed := true; end;
  assert failed, 'B3 väzby udalostí prihlásený nečíta';
  failed := false;
  begin insert into google_calendar_links (staff_id, enc_token) values (b1, 'v1.k1.xxxxxxxxxxxx.yyyyyyyyyyyyyyyyyyyy'); exception when others then failed := true; end;
  assert failed, 'B4 priamy zápis zakázaný';
  failed := false;
  begin update google_calendar_links set last_error = 'x'; exception when others then failed := true; end;
  assert failed, 'B5 priama zmena zakázaná';

  -- C. anon nič
  perform pg_temp.login(null, 'anon');
  failed := false;
  begin perform count(*) from google_calendar_links; exception when others then failed := true; end;
  assert failed, 'C1 anon nečíta';
  failed := false;
  begin perform disconnect_google_calendar(); exception when others then failed := true; end;
  assert failed, 'C2 anon neodpojí';

  -- D. odpojenie zmaže len vlastné
  perform pg_temp.login(b1);
  perform disconnect_google_calendar();
  perform pg_temp.login(null, 'service_role');
  select count(*) into n from google_calendar_links where staff_id = b1; assert n = 0, 'D1 prepojenie zmazané';
  select count(*) into n from google_calendar_events where staff_id = b1; assert n = 0, 'D2 väzby zmazané';
  select count(*) into n from google_calendar_links where staff_id = b2; assert n = 1, 'D3 cudzie ostáva';
  select count(*) into n from google_calendar_events where staff_id = b2; assert n = 1, 'D4 cudzie väzby ostávajú';
  reset role;
end $$;

select 'VŠETKY TESTY 0070 PRESLI' as result;
rollback;
