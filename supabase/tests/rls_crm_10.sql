-- Testy k migrácii 0012 (nový nábor bez ocenenia, zmena typu, dokumenty podľa typu). Spúšťa sa PO 0012.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0012 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000000aa1', 'a1@t10'), ('00000000-0000-0000-0000-000000000ab1', 'b1@t10'),
  ('00000000-0000-0000-0000-000000000ab2', 'b2@t10'), ('00000000-0000-0000-0000-000000000af1', 'f1@t10');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-0000000ac001', 'T10-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000000aa1', '00000000-0000-0000-0000-0000000ac001', 'admin', 'Admin T10', 'a1@t10'),
  ('00000000-0000-0000-0000-000000000ab1', '00000000-0000-0000-0000-0000000ac001', 'broker', 'Maklér 1', 'b1@t10'),
  ('00000000-0000-0000-0000-000000000ab2', '00000000-0000-0000-0000-0000000ac001', 'broker', 'Maklér 2', 'b2@t10'),
  ('00000000-0000-0000-0000-000000000af1', null, 'finance', 'Financie T10', 'f1@t10');

insert into document_templates (code, version, title, format, storage_path, checksum_sha256, family, variant_label) values
  ('t10-pl-byt', 1, 'Pracovný list byt T10', 'docx', 's/t10a.docx', 'x1', null, null),
  ('t10-pl-dom', 1, 'Pracovný list dom T10', 'docx', 's/t10b.docx', 'x2', null, null),
  ('t10-pl-pozemok', 1, 'Pracovný list pozemok T10', 'docx', 's/t10c.docx', 'x3', null, null),
  ('t10-prenajom', 1, 'Prenájom T10', 'docx', 's/t10d.docx', 'x4', null, null);
insert into document_rules (template_code, requirement, when_cond, position, stage) values
  ('t10-pl-byt',     'odporucana', '{"property_type":"byty"}', 20, 'nabor'),
  ('t10-pl-dom',     'odporucana', '{"property_type":["domy","chaty"]}', 20, 'nabor'),
  ('t10-pl-pozemok', 'odporucana', '{"property_type":"pozemky"}', 20, 'nabor'),
  ('t10-prenajom',   'odporucana', '{"transaction":"prenajom"}', 21, 'nabor');

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000000aa1';
  b1 constant uuid := '00000000-0000-0000-0000-000000000ab1';
  b2 constant uuid := '00000000-0000-0000-0000-000000000ab2';
  f1 constant uuid := '00000000-0000-0000-0000-000000000af1';
  br constant uuid := '00000000-0000-0000-0000-0000000ac001';
  m1 uuid; m2 uuid; m3 uuid; m4 uuid; c uuid; failed boolean; n int; txt text; msg text;
begin
  -- A. maklér vytvorí nábor bytu
  perform pg_temp.login(b1);
  m1 := create_mandate_manual('byty', 'predaj', 'Klient T10', '0905 123 456', 'Klient@T10.sk', 'Hlavná 1, Ružomberok');
  select count(*) into n from mandates where id = m1 and broker_id = b1 and property_type = 'byty' and transaction = 'predaj'
    and title = 'Byt, Hlavná 1, Ružomberok' and branch_id = br and valuation_id is null and status = 'aktivny';
  assert n = 1, 'A1 nábor bytu vznikol s typom, transakciou, názvom a pobočkou makléra';
  select count(*) into n from mandates m join clients k on k.id = m.client_id
   where m.id = m1 and k.owner_id = b1 and k.source = 'manual' and k.email = 'klient@t10.sk' and k.full_name = 'Klient T10';
  assert n = 1, 'A2 klient vznikol, patrí maklérovi, e-mail malými písmenami';
  select count(*) into n from suggest_documents(m1) where template_code = 't10-pl-byt';
  assert n = 1, 'A3 nábor bytu dostane pracovný list bytu';
  select count(*) into n from suggest_documents(m1) where template_code in ('t10-pl-dom', 't10-pl-pozemok', 't10-prenajom');
  assert n = 0, 'A4 nábor bytu nedostane dokumenty domu, pozemku ani prenájmu';

  -- B. rovnaký telefón = rovnaký klient (bez duplikátu), slovné tvary typu
  m2 := create_mandate_manual('Dom', 'predaj', 'Iné meno', '+421 905 123 456', null, null);
  select count(*) into n from mandates a join mandates b on a.client_id = b.client_id where a.id = m1 and b.id = m2;
  assert n = 1, 'B1 klient s rovnakým telefónom sa použije znova';
  select property_type, title into txt, msg from mandates where id = m2;
  assert txt = 'domy' and msg = 'Dom', 'B2 typ „Dom“ sa uloží ako domy, názov bez adresy je „Dom“';
  select count(*) into n from suggest_documents(m2) where template_code = 't10-pl-dom';
  assert n = 1, 'B3 nábor domu dostane pracovný list domu';
  m3 := create_mandate_manual('pozemok', 'prenajom', 'Klient Pozemok', null, null, null);
  select count(*) into n from suggest_documents(m3) where template_code in ('t10-pl-pozemok', 't10-prenajom');
  assert n = 2, 'B4 prenájom pozemku dostane pracovný list pozemku aj dokument prenájmu';
  select count(*) into n from mandates a join mandates b on a.client_id <> b.client_id where a.id = m1 and b.id = m3;
  assert n = 1, 'B5 klient bez kontaktu je nový';

  -- C. neplatné vstupy
  failed := false; begin perform create_mandate_manual('chata', 'predaj', 'X'); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Vyberte typ nehnuteľnosti: byt, dom alebo pozemok', 'C1 iný typ než byt, dom, pozemok sa odmietne';
  failed := false; begin perform create_mandate_manual('byty', 'kupa', 'X'); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Vyberte predaj alebo prenájom', 'C2 neznáma transakcia sa odmietne';
  failed := false; begin perform create_mandate_manual('byty', 'predaj', '   '); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Uveďte meno a priezvisko', 'C3 meno je povinné';
  failed := false; begin perform create_mandate_manual('byty', 'predaj', 'X', null, 'nie-je-email'); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Skontrolujte telefón, e-mail a adresu', 'C4 zlý e-mail sa odmietne';

  -- D. zmena typu mení dokumenty; cudzí maklér nesmie
  perform set_mandate_type(m1, 'pozemky', 'predaj');
  select count(*) into n from suggest_documents(m1) where template_code = 't10-pl-pozemok';
  assert n = 1, 'D1 po zmene na pozemok sa navrhne pracovný list pozemku';
  select count(*) into n from suggest_documents(m1) where template_code = 't10-pl-byt';
  assert n = 0, 'D2 pracovný list bytu už nie je navrhnutý';
  perform pg_temp.logout();
  select count(*) into n from audit_log where action = 'mandate.type_changed' and entity_id = m1::text and actor = b1;
  assert n = 1, 'D3 zmena typu je v audite';
  perform pg_temp.login(b1);
  failed := false; begin update mandates set property_type = 'byty' where id = m1; exception when others then failed := true; end;
  assert failed, 'D4 priamo (mimo funkcie) maklér typ nezmení';
  perform pg_temp.login(b2);
  failed := false; begin perform set_mandate_type(m1, 'byty', 'predaj'); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Nábor nie je váš', 'D5 cudzí maklér typ nezmení';

  -- E. role
  perform pg_temp.login(f1);
  failed := false; begin perform create_mandate_manual('byty', 'predaj', 'X'); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Nábor môže vytvoriť len maklér', 'E1 Financie nábor nevytvoria';
  perform pg_temp.login(null, 'anon');
  failed := false; begin perform create_mandate_manual('byty', 'predaj', 'X'); exception when others then failed := true; end;
  assert failed, 'E2 anon nevolá create_mandate_manual';
  failed := false; begin perform set_mandate_type(m1, 'byty', 'predaj'); exception when others then failed := true; end;
  assert failed, 'E3 anon nevolá set_mandate_type';
  perform pg_temp.login(a1);
  m4 := create_mandate_manual('byty', 'predaj', 'Klient Admina');
  select count(*) into n from mandates where id = m4 and broker_id = a1;
  assert n = 1, 'E4 admin vytvorí nábor na seba';
  perform set_mandate_type(m2, 'byty', 'prenajom');
  select count(*) into n from mandates where id = m2 and property_type = 'byty' and transaction = 'prenajom';
  assert n = 1, 'E5 admin zmení typ ktoréhokoľvek náboru';

  perform pg_temp.logout();
  raise notice 'VŠETKY TESTY 0012 PRESLI';
end $$;

rollback;

select 'VŠETKY TESTY 0012 PRESLI' as vysledok;
