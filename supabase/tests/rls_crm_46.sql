-- Testy k migrácii 0060 (Dokumentácia v štyroch blokoch, súbory do 20 MB, podklady k odmene). Spúšťa sa PO 0060.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = "VŠETKY TESTY 0060 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000006a01', 'a@t45'), ('00000000-0000-0000-0000-000000006b01', 'b1@t45'),
  ('00000000-0000-0000-0000-000000006b02', 'b2@t45'), ('00000000-0000-0000-0000-000000006c01', 'l1@t45');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000006f022', 'T45-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000006a01', '00000000-0000-0000-0000-00000006f022', 'admin', 'Admin T45', 'a@t45'),
  ('00000000-0000-0000-0000-000000006b01', '00000000-0000-0000-0000-00000006f022', 'broker', 'Maklér 1', 'b1@t45'),
  ('00000000-0000-0000-0000-000000006b02', '00000000-0000-0000-0000-00000006f022', 'broker', 'Maklér 2', 'b2@t45'),
  ('00000000-0000-0000-0000-000000006c01', null, 'lawyer', 'Právnik 1', 'l1@t45');

do $$
declare
  a constant uuid := '00000000-0000-0000-0000-000000006a01';
  b1 constant uuid := '00000000-0000-0000-0000-000000006b01';
  b2 constant uuid := '00000000-0000-0000-0000-000000006b02';
  l1 constant uuid := '00000000-0000-0000-0000-000000006c01';
  br constant uuid := '00000000-0000-0000-0000-00000006f022';
  c1 uuid; m1 uuid; r1 uuid; f_base uuid; f_rew uuid; f_deal uuid; n int; failed boolean;
  pdf constant text := 'application/pdf';
begin
  insert into clients (owner_id, branch_id, full_name, source) values (b1, br, 'T45 Klient', 'manual') returning id into c1;
  insert into mandates (client_id, broker_id, branch_id, title) values (c1, b1, br, 'T45 Byt') returning id into m1;

  perform set_config('request.jwt.claims', '', true);
  perform pg_temp.login(b1);
  -- A. súbor do 20 MB a nové druhy
  f_base := register_mandate_file(m1, 'lv', m1 || '/' || gen_random_uuid() || '.pdf', 'lv.pdf', pdf, 15000000);
  assert f_base is not null, 'A1 maklér nahrá 15 MB';
  failed := false; begin perform register_mandate_file(m1, 'lv', m1 || '/' || gen_random_uuid() || '.pdf', 'x.pdf', pdf, 20971521); exception when others then failed := true; end;
  assert failed, 'A2 nad 20 MB nie';
  f_deal := register_mandate_file(m1, 'obchod', m1 || '/' || gen_random_uuid() || '.pdf', 'obchod.pdf', pdf, 1000);
  f_rew := register_mandate_file(m1, 'odmena', m1 || '/' || gen_random_uuid() || '.pdf', 'odmena.pdf', pdf, 1000);
  assert f_deal is not null and f_rew is not null, 'A3 maklér nahrá podklad k obchodu a k odmene';
  failed := false; begin perform register_mandate_file(m1, 'neexistuje', m1 || '/' || gen_random_uuid() || '.pdf', 'x.pdf', pdf, 100); exception when others then failed := true; end;
  assert failed, 'A4 neznámy druh nie';
  perform pg_temp.login(b2);
  failed := false; begin perform register_mandate_file(m1, 'odmena', m1 || '/' || gen_random_uuid() || '.pdf', 'x.pdf', pdf, 100); exception when others then failed := true; end;
  assert failed, 'A5 cudzí maklér nenahrá podklad k odmene';
  select count(*) into n from mandate_files; assert n = 0, 'A6 cudzí maklér nevidí súbory';

  -- B. podklady k odmene nevidí právnik; ostatné ako doteraz
  perform pg_temp.login(b1);
  select count(*) into n from mandate_files; assert n = 3, 'B1 maklér vidí všetky tri súbory';
  r1 := send_to_legal(m1, 'kupna', null);
  perform pg_temp.login(l1);
  select count(*) into n from mandate_files; assert n = 2, 'B2 právnik vidí podklady, nie podklad k odmene';
  select count(*) into n from mandate_files where kind = 'odmena'; assert n = 0, 'B3 právnik nevidí odmenu v zozname';
  failed := false; begin perform open_mandate_file(f_rew); exception when others then failed := true; end;
  assert failed, 'B4 právnik neotvorí podklad k odmene';
  perform open_mandate_file(f_base);
  perform pg_temp.login(a);
  select count(*) into n from mandate_files; assert n = 3, 'B5 admin vidí všetko';
  perform open_mandate_file(f_rew);

  -- C. žiadosť právnikovi len s podkladom z bloku 1
  perform pg_temp.login(b1);
  perform delete_mandate_file(f_base);
  perform legal_step(r1, 'cancel');
  failed := false; begin perform send_to_legal(m1, 'najomna', null); exception when others then failed := true; end;
  assert failed, 'C1 podklad k odmene ani k obchodu nestačí na odoslanie právnikovi';
end $$;

select 'VŠETKY TESTY 0060 PRESLI' as vysledok;
rollback;
