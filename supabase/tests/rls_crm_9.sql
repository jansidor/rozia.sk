-- Testy k migrácii 0011 (rodiny šablón, fáza pravidiel, firemné údaje klienta, dávka importu). Spúšťa sa PO 0011.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0011 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-0000000009a1', 'a1@t9'), ('00000000-0000-0000-0000-0000000009b1', 'b1@t9'),
  ('00000000-0000-0000-0000-0000000009b2', 'b2@t9');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000009c001', 'T9-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-0000000009a1', '00000000-0000-0000-0000-00000009c001', 'admin', 'Admin T9', 'a1@t9'),
  ('00000000-0000-0000-0000-0000000009b1', '00000000-0000-0000-0000-00000009c001', 'broker', 'Maklér 1', 'b1@t9'),
  ('00000000-0000-0000-0000-0000000009b2', '00000000-0000-0000-0000-00000009c001', 'broker', 'Maklér 2', 'b2@t9');
insert into clients (id, owner_id, branch_id, full_name) values
  ('00000000-0000-0000-0000-00000009d001', '00000000-0000-0000-0000-0000000009b1', '00000000-0000-0000-0000-00000009c001', 'Klient T9');
insert into mandates (id, client_id, broker_id, branch_id, title, property_type, transaction) values
  ('00000000-0000-0000-0000-00000009e001', '00000000-0000-0000-0000-00000009d001', '00000000-0000-0000-0000-0000000009b1', '00000000-0000-0000-0000-00000009c001', 'Byt predaj', 'Byt', 'predaj'),
  ('00000000-0000-0000-0000-00000009e002', '00000000-0000-0000-0000-00000009d001', '00000000-0000-0000-0000-0000000009b1', '00000000-0000-0000-0000-00000009c001', 'Byt prenájom', 'Byt', 'prenajom');

-- Rodina: dva varianty zmluvy (jeden má dve verzie) + samostatná šablóna; pravidlá podľa rodiny, kódu a fázy
insert into document_templates (code, version, title, format, storage_path, checksum_sha256, family, variant_label) values
  ('t9-zmluva-priestor', 1, 'Zmluva T9 v priestoroch (stará)', 'docx', 's/a1.docx', 'h1', 't9-zmluva', 'v priestoroch'),
  ('t9-zmluva-priestor', 2, 'Zmluva T9 v priestoroch', 'docx', 's/a2.docx', 'h2', 't9-zmluva', 'v priestoroch'),
  ('t9-zmluva-mimo', 1, 'Zmluva T9 mimo priestorov', 'docx', 's/b1.docx', 'h3', 't9-zmluva', 'mimo priestorov'),
  ('t9-samostatna', 1, 'Samostatná T9', 'docx', 's/c1.docx', 'h4', null, null),
  ('t9-rezervacia', 1, 'Rezervácia T9', 'docx', 's/d1.docx', 'h5', null, null);
insert into document_rules (template_code, requirement, when_cond, position, stage) values
  ('t9-zmluva',      'povinna',    '{"transaction":"predaj"}', 0,  'nabor'),
  ('t9-samostatna',  'odporucana', '{"transaction":"predaj"}', 5,  'nabor'),
  ('t9-samostatna',  'povinna',    '{"transaction":"predaj"}', 9,  'nabor'),
  ('t9-chyba',       'odporucana', '{"transaction":"predaj"}', 6,  'nabor'),
  ('t9-rezervacia',  'odporucana', '{"transaction":"predaj"}', 7,  'rezervacia'),
  ('t9-zmluva',      'povinna',    '{"transaction":"prenajom"}', 0, 'nabor');

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-0000000009a1';
  b1 constant uuid := '00000000-0000-0000-0000-0000000009b1';
  b2 constant uuid := '00000000-0000-0000-0000-0000000009b2';
  c1 constant uuid := '00000000-0000-0000-0000-00000009d001';
  m1 constant uuid := '00000000-0000-0000-0000-00000009e001';
  m2 constant uuid := '00000000-0000-0000-0000-00000009e002';
  br constant uuid := '00000000-0000-0000-0000-00000009c001';
  batch constant uuid := '00000000-0000-0000-0000-00000000ba7c';
  failed boolean; n int; txt text; ver int;
begin
  -- F. rodiny šablón v návrhu dokumentov
  perform pg_temp.login(b1);
  select count(*) into n from suggest_documents(m1) where template_code in ('t9-zmluva-priestor', 't9-zmluva-mimo');
  assert n = 2, format('F1 pravidlo na rodinu ukáže oba varianty, vrátilo %s', n);
  select title, template_version into txt, ver from suggest_documents(m1) where template_code = 't9-zmluva-priestor';
  assert txt = 'Zmluva T9 v priestoroch' and ver = 2, 'F2 variant sa ukáže v najnovšej verzii';
  select count(*) into n from suggest_documents(m1) where template_code in ('t9-zmluva-priestor', 't9-zmluva-mimo') and requirement = 'povinna' and not template_missing;
  assert n = 2, 'F3 varianty rodiny sú povinné a šablóna existuje';
  select count(*) into n from suggest_documents(m1) where template_code = 't9-samostatna';
  assert n = 1, 'F4 šablóna dvoch pravidiel sa ukáže raz';
  select requirement into txt from suggest_documents(m1) where template_code = 't9-samostatna';
  assert txt = 'povinna', 'F5 pri dvoch pravidlách vyhrá povinná';
  select count(*) into n from suggest_documents(m1) where template_code = 't9-chyba' and template_missing;
  assert n = 1, 'F6 pravidlo bez šablóny ukáže chýbajúcu šablónu (ako doteraz)';
  select count(*) into n from suggest_documents(m1) where template_code = 't9-rezervacia';
  assert n = 0, 'F7 pravidlo inej fázy sa v návrhu pri nábore neukáže';
  select count(*) into n from suggest_documents(m2) where template_code in ('t9-zmluva-priestor', 't9-zmluva-mimo');
  assert n = 2, 'F8 rodina platí aj pri prenájme (podľa pravidla)';
  select count(*) into n from suggest_documents(m2) where template_code in ('t9-samostatna', 't9-chyba');
  assert n = 0, 'F9 predajné pravidlá sa pri prenájme neukážu';
  perform pg_temp.login(b2);
  failed := false;
  begin perform * from suggest_documents(m1); exception when others then failed := true; end;
  assert failed, 'F10 cudzí maklér nevidí návrh dokumentov';
  perform pg_temp.login(null, 'anon');
  failed := false;
  begin perform * from suggest_documents(m1); exception when others then failed := true; end;
  assert failed, 'F11 anon nevolá návrh dokumentov';

  -- G. fáza pravidla je obmedzená
  perform pg_temp.login(a1);
  failed := false;
  begin insert into document_rules (template_code, requirement, stage) values ('x', 'povinna', 'inde'); exception when others then failed := true; end;
  assert failed, 'G1 neznáma fáza sa odmietne';
  insert into document_rules (template_code, requirement) values ('t9-default-faza', 'odporucana');
  select stage into txt from document_rules where template_code = 't9-default-faza';
  assert txt = 'nabor', 'G2 predvolená fáza je nabor';

  -- H. klient: firemné údaje a dávka importu (stĺpce sú voliteľné a predvolene prázdne)
  select count(*) into n from clients where id = c1 and not is_company and company_name is null and ico is null and dic is null and ic_dph is null and import_batch_id is null;
  assert n = 1, 'H1 existujúci klient má firemné údaje a dávku prázdne';
  insert into clients (full_name, source, source_id, is_company, company_name, ico, dic, ic_dph, import_batch_id)
  values ('Firma T9', 'najbyvanie-import', 't9-1', true, 'Firma T9 s.r.o.', '12345678', '2020202020', 'SK2020202020', batch);
  insert into clients (full_name, source, source_id, import_batch_id) values ('Fyzická T9', 'najbyvanie-import', 't9-2', batch);
  select count(*) into n from clients where import_batch_id = batch; assert n = 2, 'H2 dávku importu možno vyhľadať';
  failed := false;
  begin insert into clients (full_name, source, source_id) values ('Duplikát', 'najbyvanie-import', 't9-1'); exception when unique_violation then failed := true; end;
  assert failed, 'H3 opakovaný import toho istého id sa odmietne (idempotencia podľa source a source_id)';
  -- rollback dávky: zmaže len klientov dávky bez náboru
  delete from clients where import_batch_id = batch;
  select count(*) into n from clients where import_batch_id = batch; assert n = 0, 'H4 dávku možno vrátiť';
  select count(*) into n from clients where id = c1; assert n = 1, 'H5 ostatní klienti ostali';

  perform pg_temp.logout();
  raise notice 'VŠETKY TESTY 0011 PRESLI';
end $$;

rollback;

select 'VŠETKY TESTY 0011 PRESLI' as vysledok;
