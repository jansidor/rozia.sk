-- Testy k migrácii 0013 (päť typov nehnuteľnosti, pracovné listy). Spúšťa sa PO 0013.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0013 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000000ba1', 'a1@t11'), ('00000000-0000-0000-0000-000000000bb1', 'b1@t11'),
  ('00000000-0000-0000-0000-000000000bb2', 'b2@t11'), ('00000000-0000-0000-0000-000000000bf1', 'f1@t11');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-0000000bc001', 'T11-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000000ba1', '00000000-0000-0000-0000-0000000bc001', 'admin', 'Admin T11', 'a1@t11'),
  ('00000000-0000-0000-0000-000000000bb1', '00000000-0000-0000-0000-0000000bc001', 'broker', 'Maklér 1', 'b1@t11'),
  ('00000000-0000-0000-0000-000000000bb2', '00000000-0000-0000-0000-0000000bc001', 'broker', 'Maklér 2', 'b2@t11'),
  ('00000000-0000-0000-0000-000000000bf1', null, 'finance', 'Financie T11', 'f1@t11');
insert into document_templates (code, version, title, format, storage_path, checksum_sha256) values
  ('t11-pl-komercny', 1, 'PL komerčný T11', 'docx', 's/t11a.docx', 'y1'),
  ('t11-pl-stavba', 1, 'PL stavba T11', 'docx', 's/t11b.docx', 'y2');
insert into document_rules (template_code, requirement, when_cond, position, stage) values
  ('t11-pl-komercny', 'odporucana', '{"property_type":["komercnypriestor","komercnepriestory"]}', 20, 'nabor'),
  ('t11-pl-stavba',   'odporucana', '{"property_type":["stavba","stavby"]}', 20, 'nabor');

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000000ba1';
  b1 constant uuid := '00000000-0000-0000-0000-000000000bb1';
  b2 constant uuid := '00000000-0000-0000-0000-000000000bb2';
  f1 constant uuid := '00000000-0000-0000-0000-000000000bf1';
  m1 uuid; m2 uuid; m3 uuid; failed boolean; n int; txt text; msg text;
begin
  -- A. päť typov
  perform pg_temp.login(b1);
  m1 := create_mandate_manual('komercnepriestory', 'prenajom', 'Klient K', null, null, 'Námestie 2');
  select property_type || '|' || title into txt from mandates where id = m1;
  assert txt = 'komercnepriestory|Komerčný priestor, Námestie 2', format('A1 komerčný priestor: %s', txt);
  select count(*) into n from suggest_documents(m1) where template_code = 't11-pl-komercny';
  assert n = 1, 'A2 komerčný priestor dostane pracovný list priestoru (pravidlo z knižnice)';
  m2 := create_mandate_manual('Stavba', 'predaj', 'Klient S');
  select property_type || '|' || title into txt from mandates where id = m2;
  assert txt = 'stavby|Stavba', format('A3 stavba: %s', txt);
  select count(*) into n from suggest_documents(m2) where template_code = 't11-pl-stavba';
  assert n = 1, 'A4 stavba dostane pracovný list stavby';
  m3 := create_mandate_manual('chata', 'predaj', 'Klient C');
  select property_type into txt from mandates where id = m3;
  assert txt = 'domy', 'A5 chata patrí pod dom';
  failed := false; begin perform create_mandate_manual('garaz', 'predaj', 'X'); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Vyberte typ nehnuteľnosti', 'A6 neznámy typ sa odmietne';
  perform set_mandate_type(m2, 'Komerčný priestor', 'predaj');
  select property_type into txt from mandates where id = m2;
  assert txt = 'komercnepriestory', 'A7 zmena typu na komerčný priestor (aj s diakritikou)';

  -- B. pracovné listy
  perform save_worksheet(m1, 'komercnepriestory', '{"mesto":"Ružomberok","druh":"kancelária"}');
  perform save_worksheet(m1, 'komercnepriestory', '{"mesto":"Ružomberok","druh":"sklad"}');
  select data ->> 'druh' into txt from mandate_worksheets where mandate_id = m1 and kind = 'komercnepriestory';
  assert txt = 'sklad', 'B1 opakované uloženie prepíše list (jeden riadok na nábor a druh)';
  select count(*) into n from mandate_worksheets where mandate_id = m1;
  assert n = 1, 'B2 maklér vidí svoj list';
  failed := false; begin insert into mandate_worksheets (mandate_id, kind) values (m2, 'stavby'); exception when others then failed := true; end;
  assert failed, 'B3 priamy zápis do tabuľky nie je dovolený (len cez save_worksheet)';
  failed := false; begin update mandate_worksheets set data = '{}' where mandate_id = m1; get diagnostics n = row_count; if n = 0 then failed := true; end if; exception when others then failed := true; end;
  assert failed, 'B4 priama úprava listu nie je dovolená';
  failed := false; begin perform save_worksheet(m1, 'garaze', '{}'); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Vyberte typ nehnuteľnosti', 'B5 neznámy druh listu sa odmietne';
  failed := false; begin perform save_worksheet(m1, 'byty', '[1,2]'); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Pracovný list je príliš veľký', 'B6 dáta musia byť objekt';
  failed := false; begin perform save_worksheet(m1, 'byty', jsonb_build_object('popis', repeat('x', 40000))); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Pracovný list je príliš veľký', 'B7 príliš veľký list sa odmietne';

  perform pg_temp.login(b2);
  select count(*) into n from mandate_worksheets where mandate_id = m1;
  assert n = 0, 'B8 cudzí maklér list nevidí';
  failed := false; begin perform save_worksheet(m1, 'komercnepriestory', '{}'); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Nábor nie je váš', 'B9 cudzí maklér list neuloží';

  perform pg_temp.login(f1);
  select count(*) into n from mandate_worksheets;
  assert n = 0, 'B10 Financie pracovné listy nevidia';
  failed := false; begin perform save_worksheet(m1, 'komercnepriestory', '{}'); exception when others then failed := true; end;
  assert failed, 'B11 Financie list neuložia';

  perform pg_temp.login(null, 'anon');
  failed := false; begin perform save_worksheet(m1, 'komercnepriestory', '{}'); exception when others then failed := true; end;
  assert failed, 'B12 anon nevolá save_worksheet';

  perform pg_temp.login(a1);
  select count(*) into n from mandate_worksheets where mandate_id = m1;
  assert n = 1, 'B13 admin list vidí';
  perform save_worksheet(m1, 'komercnepriestory', '{"mesto":"Ružomberok"}');

  -- C. neaktívny nábor a anonymizácia
  perform pg_temp.login(b1);
  perform close_mandate_unagreed(m1, 'test');
  failed := false; begin perform save_worksheet(m1, 'komercnepriestory', '{}'); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Nábor nie je aktívny', 'C1 do neaktívneho náboru sa list neuloží';
  perform pg_temp.logout();
  update mandates set anonymized_at = now() where id = m1;
  select count(*) into n from mandate_worksheets where mandate_id = m1;
  assert n = 0, 'C2 anonymizácia náboru zmaže pracovné listy';
  select count(*) into n from audit_log where action = 'worksheet.saved' and entity_id = m1::text;
  assert n = 3, format('C3 uloženia sú v audite (%s)', n);

  raise notice 'VŠETKY TESTY 0013 PRESLI';
end $$;

rollback;

select 'VŠETKY TESTY 0013 PRESLI' as vysledok;
