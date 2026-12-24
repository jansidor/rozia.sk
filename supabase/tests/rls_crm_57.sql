-- Testy k migrácii 0076 (oznamy, spoločný chat, súkromné správy). Spúšťa sa PO 0076. Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = výsledok "VŠETKY TESTY 0076 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000bc01', 'b1@t57'), ('00000000-0000-0000-0000-00000000bc02', 'b2@t57'),
  ('00000000-0000-0000-0000-00000000bc03', 'b3@t57'), ('00000000-0000-0000-0000-00000000bc04', 'a1@t57'), ('00000000-0000-0000-0000-00000000bc05', 'x1@t57');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-0000000bf057', 'T57-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email, active) values
  ('00000000-0000-0000-0000-00000000bc01', '00000000-0000-0000-0000-0000000bf057', 'broker', 'Maklér 1', 'b1@t57', true),
  ('00000000-0000-0000-0000-00000000bc02', '00000000-0000-0000-0000-0000000bf057', 'broker', 'Maklér 2', 'b2@t57', true),
  ('00000000-0000-0000-0000-00000000bc03', '00000000-0000-0000-0000-0000000bf057', 'broker', 'Maklér 3', 'b3@t57', true),
  ('00000000-0000-0000-0000-00000000bc04', '00000000-0000-0000-0000-0000000bf057', 'admin', 'Admin 1', 'a1@t57', true),
  ('00000000-0000-0000-0000-00000000bc05', '00000000-0000-0000-0000-0000000bf057', 'broker', 'Neaktívny', 'x1@t57', false);

do $$
declare
  b1 constant uuid := '00000000-0000-0000-0000-00000000bc01';
  b2 constant uuid := '00000000-0000-0000-0000-00000000bc02';
  b3 constant uuid := '00000000-0000-0000-0000-00000000bc03';
  a1 constant uuid := '00000000-0000-0000-0000-00000000bc04';
  x1 constant uuid := '00000000-0000-0000-0000-00000000bc05';
  n int; failed boolean; ann uuid; ann2 uuid; m1 uuid; d1 uuid; i int; u record;
begin
  -- A. oznamy: píše len admin, čítajú všetci, admin vidí, kto čo prečítal
  perform pg_temp.login(b1);
  failed := false;
  begin perform post_announcement('Test', 'Text', false); exception when others then failed := true; end;
  assert failed, 'A1 maklér nepíše oznam';
  perform pg_temp.login(a1);
  ann := post_announcement('Vianočný oznam', 'Zajtra zatvorené.', true);
  assert ann is not null, 'A2 admin napíše oznam';
  failed := false;
  begin perform post_announcement('', 'Text', false); exception when others then failed := true; end;
  assert failed, 'A3 prázdny nadpis nejde';
  perform pg_temp.login(b1);
  select count(*) into n from announcements; assert n = 1, 'A4 maklér oznam číta';
  select announce into n from chat_unread(); assert n = 1, 'A5 maklér ho má neprečítaný';
  failed := false;
  begin insert into announcements (title, body) values ('x', 'y'); exception when others then failed := true; end;
  assert failed, 'A6 priamy insert nejde';
  failed := false;
  begin perform * from announcement_readers(array[ann]); exception when others then failed := true; end;
  assert failed, 'A7 maklér nevidí, kto čítal';
  perform mark_announcements_read(array[ann]);
  select announce into n from chat_unread(); assert n = 0, 'A8 po prečítaní 0';
  perform mark_announcements_read(array[ann]);
  perform pg_temp.login(b2);
  select count(*) into n from announcement_reads; assert n = 0, 'A9 cudzie prečítania nevidí';
  perform pg_temp.login(a1);
  select count(*) into n from announcement_readers(array[ann]) where read_at is not null; assert n = 2, 'A10 admin vidí prečítali: autor a b1';
  select count(*) into n from announcement_readers(array[ann]) where read_at is null; assert n = 2, 'A11 neprečítali b2 a b3';
  select count(*) into n from announcement_readers(array[ann]) where staff_id = x1; assert n = 0, 'A12 neaktívny sa nepočíta';
  perform pg_temp.login(b2);
  failed := false;
  begin perform delete_announcement(ann); exception when others then failed := true; end;
  assert failed, 'A13 maklér nemaže oznam';
  perform pg_temp.login(a1);
  perform delete_announcement(ann);
  perform pg_temp.login(b2);
  select count(*) into n from announcements; assert n = 0, 'A14 zmazaný oznam nikto nevidí';

  -- B. spoločný chat
  m1 := send_chat_message('Ahoj všetci');
  assert m1 is not null, 'B1 správa sa pošle';
  failed := false;
  begin perform send_chat_message('   '); exception when others then failed := true; end;
  assert failed, 'B2 prázdna správa nejde';
  failed := false;
  begin insert into chat_messages (author_id, body) values (b2, 'obchádzam funkciu'); exception when others then failed := true; end;
  assert failed, 'B3 priamy insert nejde';
  perform pg_temp.login(b1);
  select count(*) into n from chat_messages; assert n = 1, 'B4 kolega číta';
  select chat into n from chat_unread(); assert n = 1, 'B5 je nová správa';
  perform mark_chat_read();
  select chat into n from chat_unread(); assert n = 0, 'B6 po prečítaní 0';
  failed := false;
  begin perform delete_chat_message(m1); exception when others then failed := true; end;
  assert failed, 'B7 cudziu správu maklér nezmaže';
  perform pg_temp.login(a1);
  perform delete_chat_message(m1);
  select count(*) into n from chat_messages; assert n = 0, 'B8 admin zmaže (moderácia)';
  perform pg_temp.login(null, 'anon');
  failed := false;
  begin perform count(*) from chat_messages; exception when others then failed := true; end;
  assert failed, 'B9 anon nečíta chat';
  perform pg_temp.login(x1);
  failed := false;
  begin perform send_chat_message('som neaktívny'); exception when others then failed := true; end;
  assert failed, 'B10 neaktívny nepíše';
  select count(*) into n from chat_messages; assert n = 0, 'B11 neaktívny nečíta';
  perform pg_temp.login(b3);
  for i in 1..20 loop perform send_chat_message('Správa ' || i); end loop;
  failed := false;
  begin perform send_chat_message('Jedenásta za minútu'); exception when others then failed := true; end;
  assert failed, 'B12 limit 20 za minútu';

  -- C. súkromné správy: čítajú len dvaja, ani admin
  perform pg_temp.login(b1);
  d1 := send_direct_message(b2, 'Tajná správa pre Maklér 2');
  assert d1 is not null, 'C1 správa sa pošle';
  failed := false;
  begin perform send_direct_message(b1, 'sebe'); exception when others then failed := true; end;
  assert failed, 'C2 sebe nejde';
  failed := false;
  begin perform send_direct_message(x1, 'neaktívnemu'); exception when others then failed := true; end;
  assert failed, 'C3 neaktívnemu nejde';
  failed := false;
  begin perform send_direct_message(null, 'nikomu'); exception when others then failed := true; end;
  assert failed, 'C4 nikomu nejde';
  select count(*) into n from direct_messages; assert n = 1, 'C5 odosielateľ číta';
  perform pg_temp.login(b2);
  select count(*) into n from direct_messages; assert n = 1, 'C6 príjemca číta';
  select dm into n from chat_unread(); assert n = 1, 'C7 príjemca má 1 neprečítanú';
  select unread into n from chat_people() where id = b1; assert n = 1, 'C8 neprečítané v zozname kolegov';
  perform pg_temp.login(b3);
  select count(*) into n from direct_messages; assert n = 0, 'C9 tretí maklér nečíta';
  perform pg_temp.login(a1);
  select count(*) into n from direct_messages; assert n = 0, 'C10 ani admin nečíta';
  failed := false;
  begin update direct_messages set body = 'zmena' where id = d1; exception when others then failed := true; end;
  assert failed, 'C11 admin nemení';
  failed := false;
  begin perform delete_direct_message(d1); exception when others then failed := true; end;
  assert failed, 'C12 admin nemaže cudziu správu';
  perform pg_temp.login(b3);
  perform mark_direct_read(b1);
  perform pg_temp.login(b2);
  select count(*) into n from direct_messages where read_at is null; assert n = 1, 'C13 cudzie označenie ako prečítané nič nezmení';
  perform mark_direct_read(b1);
  select dm into n from chat_unread(); assert n = 0, 'C14 po prečítaní 0';
  failed := false;
  begin update direct_messages set body = 'zmena' where id = d1; exception when others then failed := true; end;
  assert failed, 'C15 príjemca nemení priamo';
  failed := false;
  begin perform delete_direct_message(d1); exception when others then failed := true; end;
  assert failed, 'C16 príjemca nemaže cudziu správu';
  perform pg_temp.login(b1);
  perform delete_direct_message(d1);
  perform pg_temp.login(b2);
  select count(*) into n from direct_messages; assert n = 0, 'C17 zmazaná zmizne aj príjemcovi';
  perform pg_temp.login(null, 'anon');
  failed := false;
  begin perform count(*) from direct_messages; exception when others then failed := true; end;
  assert failed, 'C18 anon nečíta';
  reset role;
  assert not has_table_privilege('service_role', 'direct_messages', 'select'), 'C19 ani servisný kľúč aplikácie nečíta súkromné správy';
  assert not has_function_privilege('anon', 'send_direct_message(uuid, text)', 'execute'), 'C20 anon nevolá funkciu';
  assert not has_function_privilege('authenticated', 'chat_actor()', 'execute'), 'C21 pomocná funkcia nie je verejná';

  -- D. zoznam kolegov nenesie osobné údaje a neobsahuje mňa ani neaktívnych
  perform pg_temp.login(b3);
  select count(*) into n from chat_people(); assert n = 3, 'D1 traja aktívni kolegovia';
  select count(*) into n from chat_people() where id in (b3, x1); assert n = 0, 'D2 bez mňa a bez neaktívnych';

  -- E. upozornenia: druhy sa dajú vypnúť
  reset role;
  insert into push_subscriptions (staff_id, endpoint, p256dh, auth) values (b1, 'https://push.example/t57', 'AAAA', 'BBBB');
  perform pg_temp.login(b1);
  perform set_push_kinds('https://push.example/t57', true, true, true, false, false, true);
  reset role;
  select count(*) into n from push_subscriptions where endpoint = 'https://push.example/t57' and not on_dm and not on_announce and on_chat; assert n = 1, 'E1 druhy sa nastavia';
  select count(*) into n from push_subscriptions where endpoint = 'https://push.example/t57' and on_morning; assert n = 1, 'E2 ostatné druhy ostali';
end $$;

select 'VŠETKY TESTY 0076 PRESLI' as result;
rollback;
