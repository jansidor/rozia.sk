-- Testy k migrácii 0015 (údaje z LV k náboru, záznam o vygenerovaní zmluvy). Spúšťa sa PO 0015.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0015 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000000da1', 'a1@t13'), ('00000000-0000-0000-0000-000000000db1', 'b1@t13'),
  ('00000000-0000-0000-0000-000000000db2', 'b2@t13'), ('00000000-0000-0000-0000-000000000df1', 'f1@t13');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-0000000dd001', 'T13-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000000da1', '00000000-0000-0000-0000-0000000dd001', 'admin', 'Admin T13', 'a1@t13'),
  ('00000000-0000-0000-0000-000000000db1', '00000000-0000-0000-0000-0000000dd001', 'broker', 'Maklér 1', 'b1@t13'),
  ('00000000-0000-0000-0000-000000000db2', '00000000-0000-0000-0000-0000000dd001', 'broker', 'Maklér 2', 'b2@t13'),
  ('00000000-0000-0000-0000-000000000df1', null, 'finance', 'Financie T13', 'f1@t13');

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000000da1';
  b1 constant uuid := '00000000-0000-0000-0000-000000000db1';
  b2 constant uuid := '00000000-0000-0000-0000-000000000db2';
  f1 constant uuid := '00000000-0000-0000-0000-000000000df1';
  lv constant jsonb := '{"lvNo":"2471","district":"Ružomberok","municipality":"LIPTOVSKÁ TEPLÁ","cadastralArea":"Liptovská Teplá","parcels":[],"buildings":[],"units":[]}';
  m1 uuid; failed boolean; n int; msg text; code constant text := 'zmluva-o-sprostredkovani-predaja-mimo-priestorov-exkluzivna';
begin
  perform pg_temp.login(b1);
  m1 := create_mandate_manual('byty', 'predaj', 'Klient E', null, null, 'Klačno 2');

  -- A. uloženie LV
  perform save_mandate_lv(m1, lv);
  perform save_mandate_lv(m1, lv || '{"lvNo":"2472"}');
  select count(*) into n from mandate_lv where mandate_id = m1 and data->>'lvNo' = '2472';
  assert n = 1, 'A1 maklér uloží a prepíše LV svojho náboru';
  failed := false; begin perform save_mandate_lv(m1, lv || '{"owners":[{"name":"X"}]}'); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Neplatné údaje z LV', 'A2 vlastníci sa neuložia';
  failed := false; begin perform save_mandate_lv(m1, '[]'); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Neplatné údaje z LV', 'A3 len objekt';
  failed := false; begin perform save_mandate_lv(m1, jsonb_build_object('x', repeat('a', 20000))); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Neplatné údaje z LV', 'A4 limit veľkosti';
  failed := false; begin insert into mandate_lv (mandate_id, data) values (m1, '{}'); exception when others then failed := true; end;
  assert failed, 'A5 priamy zápis do mandate_lv nie je povolený';

  -- B. záznam o zmluve
  perform log_contract_generated(m1, code);
  failed := false; begin perform log_contract_generated(m1, 'kupna-zmluva'); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Šablóna neexistuje', 'B1 len zmluvy o sprostredkovaní';

  -- C. cudzí maklér a financie
  perform pg_temp.login(b2);
  select count(*) into n from mandate_lv where mandate_id = m1;
  assert n = 0, 'C1 cudzí maklér LV nevidí';
  failed := false; begin perform save_mandate_lv(m1, lv); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg in ('Nábor neexistuje', 'Nábor nie je váš'), format('C2 cudzí maklér neuloží LV: %s', msg);
  failed := false; begin perform log_contract_generated(m1, code); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg in ('Nábor neexistuje', 'Nábor nie je váš'), format('C3 cudzí maklér negeneruje zmluvu: %s', msg);
  perform pg_temp.login(f1);
  select count(*) into n from mandate_lv where mandate_id = m1;
  assert n = 0, 'C4 financie LV nevidia';
  failed := false; begin perform log_contract_generated(m1, code); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Nedostatočné oprávnenie', 'C5 financie negenerujú zmluvu';

  -- D. admin a audit
  perform pg_temp.login(a1);
  select count(*) into n from mandate_lv where mandate_id = m1;
  assert n = 1, 'D1 admin vidí LV';
  perform save_mandate_lv(m1, lv);
  perform pg_temp.logout();
  select count(*) into n from audit_log where entity_id = m1::text and action = 'mandate.lv_saved';
  assert n = 3, format('D2 uloženia LV sú v audite (%s)', n);
  select count(*) into n from audit_log where entity_id = m1::text and action = 'document.generated' and detail->>'template' = code;
  assert n = 1, 'D3 vygenerovanie zmluvy je v audite';

  -- E. neaktívny a anonymizovaný nábor
  update mandates set status = 'nedohodnuty', archived_at = now(), archive_reason = 'test' where id = m1;
  perform pg_temp.login(b1);
  failed := false; begin perform save_mandate_lv(m1, lv); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Nábor nie je aktívny', 'E1 archivovaný nábor LV nemení';
  perform pg_temp.logout();
  update mandates set anonymized_at = now() where id = m1;
  select count(*) into n from mandate_lv where mandate_id = m1;
  assert n = 0, 'E2 anonymizácia zmaže LV';
  perform pg_temp.login(b1);
  failed := false; begin perform log_contract_generated(m1, code); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Nábor je anonymizovaný', 'E3 z anonymizovaného náboru sa zmluva negeneruje';
  perform pg_temp.logout();
  raise notice 'VŠETKY TESTY 0015 PRESLI';
end $$;

rollback;
