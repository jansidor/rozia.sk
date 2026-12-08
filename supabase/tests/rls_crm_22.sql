-- Testy k migrácii 0024 (kontrola dokladov k náboru). Spúšťa sa PO 0024.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0024 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000003a01', 'a1@t22'), ('00000000-0000-0000-0000-000000003b01', 'b1@t22'),
  ('00000000-0000-0000-0000-000000003b02', 'b2@t22'), ('00000000-0000-0000-0000-000000003f01', 'f1@t22');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000003f022', 'T22-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000003a01', '00000000-0000-0000-0000-00000003f022', 'admin', 'Admin T22', 'a1@t22'),
  ('00000000-0000-0000-0000-000000003b01', '00000000-0000-0000-0000-00000003f022', 'broker', 'Maklér 1', 'b1@t22'),
  ('00000000-0000-0000-0000-000000003b02', '00000000-0000-0000-0000-00000003f022', 'broker', 'Maklér 2', 'b2@t22'),
  ('00000000-0000-0000-0000-000000003f01', '00000000-0000-0000-0000-00000003f022', 'finance', 'Financie T22', 'f1@t22');

-- vlastné pravidlá (ostatné vypnuté, zmena sa vráti rollbackom)
update document_rules set active = false;
insert into document_rules (template_code, requirement, when_cond, position, stage) values
  ('t22-povinny-vsetko', 'povinna', '{}', 1, 'nabor'),
  ('t22-povinny-byt', 'povinna', '{"property_type":"byty"}', 2, 'nabor'),
  ('t22-povinny-dom', 'povinna', '{"property_type":"domy"}', 3, 'nabor'),
  ('t22-odporuceny', 'odporucana', '{}', 9, 'nabor'),
  ('t22-rezervacia', 'povinna', '{}', 5, 'rezervacia');

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000003a01';
  b1 constant uuid := '00000000-0000-0000-0000-000000003b01';
  b2 constant uuid := '00000000-0000-0000-0000-000000003b02';
  f1 constant uuid := '00000000-0000-0000-0000-000000003f01';
  m1 uuid; m2 uuid; m3 uuid; failed boolean; msg text; n int; r record;
begin
  perform pg_temp.login(b1);
  m1 := create_mandate_manual('byty', 'predaj', 'Klient D1', null, null, 'Hrabovo 1');
  m2 := create_mandate_manual('domy', 'predaj', 'Klient D2', null, null, 'Černová 2');
  perform pg_temp.login(b2);
  m3 := create_mandate_manual('byty', 'predaj', 'Klient D3', null, null, 'Bystrá 3');

  -- A. stav dokladov podľa pravidiel (len fáza nábor, podľa typu)
  perform pg_temp.login(b1);
  select count(*) into n from mandate_documents_state(m1);
  assert n = 3, format('A1 byt: 2 povinné + 1 odporúčaný, nie rezervácia, nie dom: %s', n);
  select count(*) into n from mandate_documents_state(m2) where template_code = 't22-povinny-dom';
  assert n = 1, 'A2 dom má svoj doklad';
  select template_code into msg from mandate_documents_state(m1) limit 1;
  assert msg = 't22-povinny-vsetko', 'A3 povinné prvé';
  failed := false; begin perform mandate_documents_state(m3); exception when others then failed := true; end;
  assert failed, 'A4 cudzí nábor nevidno';
  perform pg_temp.login(f1);
  failed := false; begin perform mandate_documents_state(m1); exception when others then failed := true; end;
  assert failed, 'A5 Financie nie';

  -- B. maklér označuje doklady
  perform pg_temp.login(b1);
  perform set_mandate_document(m1, 't22-povinny-vsetko', 'prijaty');
  select status into msg from mandate_documents_state(m1) where template_code = 't22-povinny-vsetko';
  assert msg = 'prijaty', 'B1 prijatý';
  failed := false; begin perform set_mandate_document(m1, 't22-povinny-dom', 'prijaty'); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Tento doklad sa k náboru nevyžaduje', format('B2 doklad mimo pravidiel: %s', msg);
  failed := false; begin perform set_mandate_document(m1, 't22-povinny-byt', 'nepotrebny'); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Napíšte, prečo doklad nie je potrebný', 'B3 nepotrebný bez dôvodu';
  perform set_mandate_document(m1, 't22-povinny-byt', 'nepotrebny', 'Klient dodá až pri kúpnej zmluve');
  failed := false; begin perform set_mandate_document(m1, 't22-odporuceny', 'prijaty', 'RČ 850101/1234'); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg like 'Do poznámky nezadávajte%', format('B4 rodné číslo v poznámke: %s', msg);
  failed := false; begin perform set_mandate_document(m1, 't22-odporuceny', 'prijaty', 'OP 123456789'); exception when others then failed := true; end;
  assert failed, 'B5 dlhý rad číslic';
  perform set_mandate_document(m1, 't22-odporuceny', 'prijaty', 'Podpísané 5. 12., obhliadka 14:30');
  failed := false; begin perform set_mandate_document(m1, 't22-odporuceny', 'zly'); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Neplatný stav dokladu', 'B6 neplatný stav';
  perform pg_temp.login(b2);
  failed := false; begin perform set_mandate_document(m1, 't22-povinny-vsetko', 'chyba'); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Nábor nie je váš', 'B7 cudzí nábor';
  perform pg_temp.login(f1);
  failed := false; begin perform set_mandate_document(m1, 't22-povinny-vsetko', 'prijaty'); exception when others then failed := true; end;
  assert failed, 'B8 Financie nezapisujú';

  -- C. kontrola len admin; maklér už skontrolovaný doklad nezmení
  perform pg_temp.login(b1);
  failed := false; begin perform check_mandate_document(m1, 't22-povinny-vsetko', true); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Nedostatočné oprávnenie', 'C1 maklér nekontroluje';
  perform pg_temp.login(a1);
  failed := false; begin perform check_mandate_document(m1, 't22-povinny-byt', true); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Skontrolovať sa dá len prijatý doklad', 'C2 nepotrebný sa nekontroluje';
  perform check_mandate_document(m1, 't22-povinny-vsetko', true);
  select * into r from mandate_documents where mandate_id = m1 and template_code = 't22-povinny-vsetko';
  assert r.status = 'skontrolovany' and r.checked_by = a1 and r.checked_at is not null, 'C3 skontrolovaný';
  perform pg_temp.login(b1);
  failed := false; begin perform set_mandate_document(m1, 't22-povinny-vsetko', 'chyba'); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Doklad už skontroloval admin', 'C4 maklér neruší skontrolovaný';
  perform pg_temp.login(a1);
  perform check_mandate_document(m1, 't22-povinny-vsetko', false);
  select status into msg from mandate_documents where mandate_id = m1 and template_code = 't22-povinny-vsetko';
  assert msg = 'prijaty', 'C5 kontrola zrušená';
  perform set_mandate_document(m1, 't22-povinny-vsetko', 'prijaty');   -- admin smie aj za makléra
  failed := false; begin perform check_mandate_document(m1, 't22-odporuceny-neexistuje', true); exception when others then failed := true; end;
  assert failed, 'C6 neexistujúci doklad';

  -- D. čítanie
  perform pg_temp.login(b2);
  select count(*) into n from mandate_documents;
  assert n = 0, 'D1 maklér 2 nevidí doklady makléra 1';
  perform pg_temp.login(f1);
  select count(*) into n from mandate_documents;
  assert n = 0, 'D2 Financie nič';
  perform pg_temp.login(b1);
  failed := false; begin insert into mandate_documents (mandate_id, template_code, status) values (m1, 'x', 'prijaty'); exception when others then failed := true; end;
  assert failed, 'D3 priamy zápis nie';

  -- E. prehľad: len povinné, vlastné nábory (maklér) / všetky (admin)
  perform pg_temp.login(b1);
  select * into r from documents_overview() where mandate_id = m1;
  assert r.required = 2 and r.done = 2 and r.checked = 0 and cardinality(r.missing) = 0, format('E1 m1 povinné splnené: %s/%s', r.done, r.required);
  select * into r from documents_overview() where mandate_id = m2;
  assert r.required = 2 and r.done = 0 and r.missing = array['t22-povinny-dom', 't22-povinny-vsetko'], format('E2 m2 chýbajú dva: %s', r.missing);
  select count(*) into n from documents_overview() where mandate_id = m3;
  assert n = 0, 'E3 cudzí nábor v prehľade nie je';
  perform pg_temp.login(a1);
  select count(*) into n from documents_overview() where mandate_id in (m1, m2, m3);
  assert n = 3, 'E4 admin vidí všetky';
  perform check_mandate_document(m1, 't22-povinny-vsetko', true);
  select * into r from documents_overview() where mandate_id = m1;
  assert r.checked = 1, 'E5 počet skontrolovaných';
  perform pg_temp.login(f1);
  failed := false; begin perform documents_overview(); exception when others then failed := true; end;
  assert failed, 'E6 Financie nie';
  perform pg_temp.login(f1, 'anon');
  failed := false; begin perform documents_overview(); exception when others then failed := true; end;
  assert failed, 'E7 anon nie';

  -- F. vrátenie na „chýba“ a audit
  perform pg_temp.login(b1);
  perform set_mandate_document(m1, 't22-povinny-byt', 'chyba');
  select count(*) into n from mandate_documents where mandate_id = m1 and template_code = 't22-povinny-byt';
  assert n = 0, 'F1 chýba = bez riadku';
  perform pg_temp.logout();
  select count(*) into n from audit_log where action in ('document.set', 'document.checked') and entity_id = m1::text;
  assert n >= 6, format('F2 audit zapísaný: %s', n);

  perform pg_temp.logout();
  raise notice 'VŠETKY TESTY 0024 PRESLI';
end $$;

rollback;
