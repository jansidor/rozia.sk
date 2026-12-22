-- Testy k migrácii 0054 (upozornenia do telefónu). Spúšťa sa PO 0054. Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = výsledok "VŠETKY TESTY 0054 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000007b01', 'b1@t41'), ('00000000-0000-0000-0000-000000007b02', 'b2@t41');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000007f022', 'T41-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000007b01', '00000000-0000-0000-0000-00000007f022', 'broker', 'Maklér 1', 'b1@t41'),
  ('00000000-0000-0000-0000-000000007b02', '00000000-0000-0000-0000-00000007f022', 'broker', 'Maklér 2', 'b2@t41');

do $$
declare
  b1 constant uuid := '00000000-0000-0000-0000-000000007b01';
  b2 constant uuid := '00000000-0000-0000-0000-000000007b02';
  e1 constant text := 'https://push.example.test/a1';
  n int; failed boolean; l boolean;
begin
  -- A. maklér uloží predplatné, vidí len svoje
  perform pg_temp.login(b1);
  perform save_push_subscription(e1, 'key1', 'auth1');
  select count(*) into n from push_subscriptions; assert n = 1, 'A1 vlastné predplatné';
  perform pg_temp.login(b2);
  select count(*) into n from push_subscriptions; assert n = 0, 'A2 cudzie predplatné nevidí';

  -- B. cudzie predplatné sa nedá meniť ani mazať
  perform set_push_kinds(e1, false, false);
  perform delete_push_subscription(e1);
  perform pg_temp.login(b1);
  select on_lead into l from push_subscriptions where endpoint = e1; assert l = true, 'B1 cudzí nezmení druhy';
  select count(*) into n from push_subscriptions; assert n = 1, 'B2 cudzí nezmaže';

  -- C. vypnutie druhu a zmazanie vlastného
  perform set_push_kinds(e1, false, true);
  select on_lead into l from push_subscriptions where endpoint = e1; assert l = false, 'C1 druh vypnutý';
  perform delete_push_subscription(e1);
  select count(*) into n from push_subscriptions; assert n = 0, 'C2 zmazané';

  -- D. zariadenie po prihlásení iného používateľa prejde na neho
  perform save_push_subscription(e1, 'key1', 'auth1');
  perform pg_temp.login(b2);
  perform save_push_subscription(e1, 'key2', 'auth2');
  select count(*) into n from push_subscriptions; assert n = 1, 'D1 prešlo na b2';
  perform pg_temp.login(b1);
  select count(*) into n from push_subscriptions; assert n = 0, 'D2 b1 ho už nemá';

  -- E. najviac 5 zariadení, neplatný endpoint
  for i in 1..5 loop perform save_push_subscription('https://push.example.test/x' || i, 'k', 'a'); end loop;
  failed := false;
  begin perform save_push_subscription('https://push.example.test/x6', 'k', 'a'); exception when others then failed := true; end;
  assert failed, 'E1 šieste zariadenie';
  perform save_push_subscription('https://push.example.test/x1', 'k2', 'a2');
  failed := false;
  begin perform save_push_subscription('http://push.example.test/bad', 'k', 'a'); exception when others then failed := true; end;
  assert failed, 'E2 endpoint len https';

  -- F. prihlásený nezapíše priamo ani nevidí tabuľku zhôd; anon nič
  failed := false;
  begin insert into push_subscriptions (staff_id, endpoint, p256dh, auth) values (b1, 'https://x.test/y', 'k', 'a'); exception when others then failed := true; end;
  assert failed, 'F1 priamy zápis zakázaný';
  failed := false;
  begin perform count(*) from wish_match_notified; exception when others then failed := true; end;
  assert failed, 'F2 tabuľka zhôd je len pre server';
  perform pg_temp.login(null, 'anon');
  failed := false;
  begin perform save_push_subscription('https://push.example.test/anon', 'k', 'a'); exception when others then failed := true; end;
  assert failed, 'F3 anon neukladá';
  failed := false;
  begin perform count(*) from push_subscriptions; exception when others then failed := true; end;
  assert failed, 'F4 anon nečíta';

  -- G. server (service_role) čítať smie
  perform pg_temp.login(null, 'service_role');
  select count(*) into n from push_subscriptions; assert n = 6, 'G1 server vidí všetky';
  perform pg_temp.login(null, 'authenticated');
  reset role;
end $$;

select 'VŠETKY TESTY 0054 PRESLI' as result;
rollback;
