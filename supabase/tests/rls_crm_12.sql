-- Testy k migrácii 0014 (7-krokový postup obchodu a checklist dokladov). Spúšťa sa PO 0014.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0014 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;
create function pg_temp.logout() returns void language plpgsql as $$
begin reset role; perform set_config('request.jwt.claims', '', true); end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000ca1', 'a1@t12'), ('00000000-0000-0000-0000-000000000cb1', 'b1@t12'),
  ('00000000-0000-0000-0000-000000000cb2', 'b2@t12'), ('00000000-0000-0000-0000-000000000cf1', 'f1@t12');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-0000000cc001', 'T12-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000000ca1', '00000000-0000-0000-0000-0000000cc001', 'admin', 'Admin T12', 'a1@t12'),
  ('00000000-0000-0000-0000-000000000cb1', '00000000-0000-0000-0000-0000000cc001', 'broker', 'Maklér 1', 'b1@t12'),
  ('00000000-0000-0000-0000-000000000cb2', '00000000-0000-0000-0000-0000000cc001', 'broker', 'Maklér 2', 'b2@t12'),
  ('00000000-0000-0000-0000-000000000cf1', null, 'finance', 'Financie T12', 'f1@t12');

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000000ca1';
  b1 constant uuid := '00000000-0000-0000-0000-000000000cb1';
  b2 constant uuid := '00000000-0000-0000-0000-000000000cb2';
  f1 constant uuid := '00000000-0000-0000-0000-000000000cf1';
  m1 uuid; failed boolean; n int; msg text;
begin
  perform pg_temp.login(b1);
  m1 := create_mandate_manual('byty', 'predaj', 'Klient D', null, null, 'Klačno 1');
  select deal_step into n from mandates where id = m1;
  assert n = 1, 'A1 nový nábor začína krokom 1';

  -- A. krok
  perform set_deal_step(m1, 2);
  select deal_step into n from mandates where id = m1;
  assert n = 2, 'A2 maklér posunie o jeden krok';
  failed := false; begin perform set_deal_step(m1, 5); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Krok sa mení len o jeden', 'A3 maklér nepreskočí kroky';
  failed := false; begin perform set_deal_step(m1, 8); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Neplatný krok obchodu', 'A4 krok mimo 1 až 7';
  perform set_deal_step(m1, 1);
  select deal_step into n from mandates where id = m1;
  assert n = 1, 'A5 maklér sa vráti o krok';
  failed := false; begin update mandates set deal_step = 3 where id = m1; exception when others then failed := true; end;
  assert failed, 'A6 maklér nezmení krok priamo (guard_mandate_columns)';
  perform pg_temp.logout();
  select count(*) into n from audit_log where entity_id = m1::text and action = 'deal.step';
  assert n = 2, 'A7 zmeny kroku sú v audite';
  perform pg_temp.login(b1);

  -- B. checklist
  perform set_deal_check(m1, 1, 'zmluva_sprostredkovanie', true);
  perform set_deal_check(m1, 1, 'zmluva_sprostredkovanie', true);
  select count(*) into n from deal_checks where mandate_id = m1;
  assert n = 1, 'B1 odškrtnutie je idempotentné';
  perform set_deal_check(m1, 1, 'zmluva_sprostredkovanie', false);
  select count(*) into n from deal_checks where mandate_id = m1;
  assert n = 0, 'B2 zrušenie odškrtnutia';
  failed := false; begin perform set_deal_check(m1, 1, 'Zlá položka;', true); exception when others then failed := true; end;
  assert failed, 'B3 neplatný kľúč položky';
  perform set_deal_check(m1, 1, 'lv_overeny', true);
  failed := false; begin insert into deal_checks (mandate_id, item, step) values (m1, 'x', 1); exception when others then failed := true; end;
  assert failed, 'B4 priamy zápis do deal_checks nie je povolený';

  -- C. cudzí maklér a financie
  perform pg_temp.login(b2);
  select count(*) into n from deal_checks where mandate_id = m1;
  assert n = 0, 'C1 cudzí maklér nevidí checklist';
  failed := false; begin perform set_deal_step(m1, 2); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg in ('Nábor neexistuje', 'Nábor nie je váš'), format('C2 cudzí maklér nemení krok: %s', msg);
  failed := false; begin perform set_deal_check(m1, 1, 'lv_overeny', false); exception when others then failed := true; end;
  assert failed, 'C3 cudzí maklér nemení checklist';
  perform pg_temp.login(f1);
  failed := false; begin perform set_deal_step(m1, 2); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Nedostatočné oprávnenie', 'C4 financie nemenia krok';
  select count(*) into n from deal_checks where mandate_id = m1;
  assert n = 0, 'C5 financie checklist nevidia';

  -- D. admin
  perform pg_temp.login(a1);
  perform set_deal_step(m1, 6);
  select deal_step into n from mandates where id = m1;
  assert n = 6, 'D1 admin nastaví ľubovoľný krok';
  select count(*) into n from deal_checks where mandate_id = m1;
  assert n = 1, 'D2 admin vidí checklist';

  -- E. neaktívny nábor
  perform pg_temp.logout();
  update mandates set status = 'nedohodnuty', archived_at = now(), archive_reason = 'test' where id = m1;
  perform pg_temp.login(b1);
  failed := false; begin perform set_deal_step(m1, 5); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Nábor nie je aktívny', 'E1 archivovaný nábor sa neposúva';
  perform pg_temp.logout();
  raise notice 'VŠETKY TESTY 0014 PRESLI';
end $$;

rollback;
