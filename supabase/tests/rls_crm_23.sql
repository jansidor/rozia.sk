-- Testy k migrácii 0025 (AML / KYC evidencia). Spúšťa sa PO 0025.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0025 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000003a01', 'a1@t23'), ('00000000-0000-0000-0000-000000003b01', 'b1@t23'),
  ('00000000-0000-0000-0000-000000003b02', 'b2@t23'), ('00000000-0000-0000-0000-000000003f01', 'f1@t23');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000003f022', 'T22-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000003a01', '00000000-0000-0000-0000-00000003f022', 'admin', 'Admin T22', 'a1@t23'),
  ('00000000-0000-0000-0000-000000003b01', '00000000-0000-0000-0000-00000003f022', 'broker', 'Maklér 1', 'b1@t23'),
  ('00000000-0000-0000-0000-000000003b02', '00000000-0000-0000-0000-00000003f022', 'broker', 'Maklér 2', 'b2@t23'),
  ('00000000-0000-0000-0000-000000003f01', '00000000-0000-0000-0000-00000003f022', 'finance', 'Financie T22', 'f1@t23');

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000003a01';
  b1 constant uuid := '00000000-0000-0000-0000-000000003b01';
  b2 constant uuid := '00000000-0000-0000-0000-000000003b02';
  f1 constant uuid := '00000000-0000-0000-0000-000000003f01';
  m1 uuid; m3 uuid; c1 uuid; c2 uuid; failed boolean; n int; r record;
begin
  perform pg_temp.login(b1);
  m1 := create_mandate_manual('byty', 'predaj', 'Klient A1', null, null, 'Hrabovo 1');
  perform pg_temp.login(b2);
  m3 := create_mandate_manual('byty', 'predaj', 'Klient A3', null, null, 'Bystrá 3');

  -- A. maklér eviduje vlastný nábor
  perform pg_temp.login(b1);
  c1 := save_aml_check(m1, null, 'predavajuci', 'Predávajúci 1', true, false, null, 'nizky', null);
  assert c1 is not null, 'A1 uložené';
  select * into r from aml_checks where id = c1;
  assert r.review_status = 'caka' and not r.identity_verified, 'A2 čaká na kontrolu';
  failed := false; begin perform save_aml_check(m3, null, 'predavajuci', 'X', true, false, null, 'nizky', null); exception when others then failed := true; end;
  assert failed, 'A3 cudzí nábor nie';
  failed := false; begin perform save_aml_check(m1, null, 'cudzi', 'X', true, false, null, 'nizky', null); exception when others then failed := true; end;
  assert failed, 'A4 neplatná strana';
  failed := false; begin perform save_aml_check(m1, null, 'kupujuci', 'X', true, true, null, 'nizky', null); exception when others then failed := true; end;
  assert failed, 'A5 overenie bez spôsobu';
  failed := false; begin perform save_aml_check(m1, null, 'kupujuci', 'X', true, false, null, 'nizky', 'RČ 800101/1234'); exception when others then failed := true; end;
  assert failed, 'A6 rodné číslo v poznámke';
  failed := false; begin perform save_aml_check(m1, null, 'kupujuci', '800101/1234', true, false, null, 'nizky', null); exception when others then failed := true; end;
  assert failed, 'A7 rodné číslo v označení';
  failed := false; begin perform save_aml_check(m1, null, 'kupujuci', 'X', true, false, null, 'extrem', null); exception when others then failed := true; end;
  assert failed, 'A8 neplatné riziko';
  failed := false; begin insert into aml_checks (mandate_id, party, label) values (m1, 'kupujuci', 'X'); exception when others then failed := true; end;
  assert failed, 'A9 priamy zápis zakázaný';
  select count(*) into n from aml_checks;
  assert n = 1, 'A10 maklér vidí len svoje';
  perform pg_temp.login(b2);
  select count(*) into n from aml_checks;
  assert n = 0, 'A11 cudzí maklér nevidí';
  failed := false; begin perform delete_aml_check(c1); exception when others then failed := true; end;
  assert failed, 'A12 cudzí maklér nezmaže';

  -- B. schvaľovanie adminom
  perform pg_temp.login(b1);
  perform save_aml_check(m1, c1, 'predavajuci', 'Predávajúci 1', true, true, 'osobne', 'nizky', null);
  c2 := save_aml_check(m1, null, 'kupujuci', 'Kupujúci 1', true, true, 'video', 'vysoky', null);
  failed := false; begin perform review_aml_check(c1, 'schvaleny', null); exception when others then failed := true; end;
  assert failed, 'B1 maklér neschvaľuje';
  perform pg_temp.login(f1);
  select count(*) into n from aml_checks;
  assert n = 0, 'B2 Financie nevidia';
  failed := false; begin perform aml_overview(); exception when others then failed := true; end;
  assert failed, 'B3 Financie bez prehľadu';
  perform pg_temp.login(a1);
  select count(*) into n from aml_checks;
  assert n = 2, 'B4 admin vidí všetko';
  perform review_aml_check(c1, 'schvaleny', null);
  failed := false; begin perform review_aml_check(c2, 'schvaleny', null); exception when others then failed := true; end;
  assert failed, 'B5 vysoké riziko bez dôvodu';
  perform review_aml_check(c2, 'schvaleny', 'Overené osobne, zdroj príjmu doložený');
  failed := false; begin perform review_aml_check(c2, 'zamietnuty', null); exception when others then failed := true; end;
  assert failed, 'B6 zamietnutie bez dôvodu';
  select * into r from aml_checks where id = c1;
  assert r.review_status = 'schvaleny' and r.reviewed_by = a1 and r.reviewed_at is not null, 'B7 schválené';

  -- C. po schválení maklér nemení ani nemaže, zmena adminom vráti na kontrolu
  perform pg_temp.login(b1);
  failed := false; begin perform save_aml_check(m1, c1, 'predavajuci', 'Zmena', true, true, 'osobne', 'nizky', null); exception when others then failed := true; end;
  assert failed, 'C1 schválený záznam maklér nemení';
  failed := false; begin perform delete_aml_check(c1); exception when others then failed := true; end;
  assert failed, 'C2 schválený záznam maklér nemaže';
  perform pg_temp.login(a1);
  perform save_aml_check(m1, c1, 'predavajuci', 'Predávajúci 1', true, true, 'osobne', 'stredny', 'Doplnená poznámka');
  select review_status into r from aml_checks where id = c1;
  assert r.review_status = 'caka', 'C3 po zmene znova čaká';

  -- D. prehľad
  perform pg_temp.login(b1);
  select * into r from aml_overview() where mandate_id = m1;
  assert r.sellers = 1 and r.buyers = 1 and r.approved = 1 and r.pending = 1 and r.high_risk = 1, format('D1 prehľad: %s', r);
  select count(*) into n from aml_overview();
  assert n = 1, 'D2 maklér vidí len svoje nábory';
  perform pg_temp.login(a1);
  select count(*) into n from aml_overview() where mandate_id in (m1, m3);
  assert n = 2, 'D3 admin vidí všetky';

  -- E. zmazanie nekontrolovaného záznamu makléra, audit
  perform pg_temp.login(b1);
  c2 := save_aml_check(m1, null, 'kupujuci', 'Kupujúci 2', false, false, null, 'nizky', null);
  perform delete_aml_check(c2);
  assert not exists (select 1 from aml_checks where id = c2), 'E1 zmazané';
  perform pg_temp.login(a1);
  select count(*) into n from audit_log where action in ('aml.save', 'aml.review', 'aml.delete');
  assert n >= 6, format('E2 audit: %s', n);

  -- F. anonymizovaný/uzavretý nábor
  perform pg_temp.login(b1);
  perform close_mandate_unagreed(m1, 'test');
  failed := false; begin perform save_aml_check(m1, null, 'kupujuci', 'Kupujúci 3', false, false, null, 'nizky', null); exception when others then failed := true; end;
  assert failed, 'F1 neaktívny nábor nie';
end $$;

select 'VŠETKY TESTY 0025 PRESLI' as vysledok;
rollback;
