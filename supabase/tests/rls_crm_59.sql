-- Testy k migrácii 0078 (udalosti Kalendára v odbere .ics a v zápise do Google). Spúšťa sa PO 0078. Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = výsledok "VŠETKY TESTY 0078 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000dd01', 'b1@t59'), ('00000000-0000-0000-0000-00000000dd02', 'b2@t59');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-0000000df059', 'T59-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email, active) values
  ('00000000-0000-0000-0000-00000000dd01', '00000000-0000-0000-0000-0000000df059', 'broker', 'Maklér 1', 'b1@t59', true),
  ('00000000-0000-0000-0000-00000000dd02', '00000000-0000-0000-0000-0000000df059', 'broker', 'Maklér 2', 'b2@t59', true);

do $$
declare
  b1 constant uuid := '00000000-0000-0000-0000-00000000dd01';
  b2 constant uuid := '00000000-0000-0000-0000-00000000dd02';
  tok text; n int; failed boolean;
begin
  perform pg_temp.login(b1);
  perform save_crm_event(null, 'Moja súkromná', 'private', current_date + 1, current_date + 1, '09:00', null, 'tajná poznámka');
  perform save_crm_event(null, 'Moja pracovná', 'work', current_date + 2, current_date + 3);
  tok := enable_calendar_feed();
  perform pg_temp.login(b2);
  perform save_crm_event(null, 'Cudzia pracovná', 'work', current_date + 2, current_date + 2);

  failed := false;
  begin perform calendar_feed_events(tok); exception when others then failed := true; end;
  assert failed, 'A1 prihlásený nevolá funkciu odberu';
  failed := false;
  begin perform calendar_sync_events(b1); exception when others then failed := true; end;
  assert failed, 'A2 prihlásený nevolá funkciu zápisu do Google';

  perform pg_temp.login(b1, 'service_role');
  select count(*) into n from calendar_feed_events(tok); assert n = 2, 'B1 odber nesie len moje udalosti (aj súkromnú), nie cudziu';
  select count(*) into n from calendar_feed_events(tok) where title = 'Cudzia pracovná'; assert n = 0, 'B2 cudzia udalosť nie je v odbere';
  select count(*) into n from calendar_feed_events(repeat('0', 48)); assert n = 0, 'B3 neplatný kód nič nevráti';
  select count(*) into n from calendar_sync_events(b1); assert n = 2, 'C1 zápis do Google nesie len udalosti makléra';
  select count(*) into n from calendar_sync_events(b2); assert n = 1, 'C2 druhý maklér má len svoju';

  insert into google_calendar_links (staff_id, enc_token) values (b1, repeat('x', 30));
  insert into google_calendar_events (staff_id, source_kind, source_id, google_event_id, content_hash) values (b1, 'event', gen_random_uuid(), 'g1', 'h');
  begin insert into google_calendar_events (staff_id, source_kind, source_id, google_event_id, content_hash) values (b1, 'zly', gen_random_uuid(), 'g2', 'h'); failed := false; exception when check_violation then failed := true; end;
  assert failed, 'E1 druh zdroja je obmedzený na úlohu, termín a udalosť';

  raise notice 'VŠETKY TESTY 0078 PRESLI';
end $$;
rollback;
