-- Testy k migrácii 0096 (čítanie pre správcu Rozie). Spúšťa sa PO 0096. Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = výsledok "VŠETKY TESTY 0096 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000c601', 'b1@t96'), ('00000000-0000-0000-0000-00000000c602', 'sp@t96'), ('00000000-0000-0000-0000-00000000c603', 'a1@t96');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-0000000af096', 'T96-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-00000000c601', '00000000-0000-0000-0000-0000000af096', 'broker', 'Maklér Jeden', 'b1@t96'),
  ('00000000-0000-0000-0000-00000000c602', '00000000-0000-0000-0000-0000000af096', 'broker', 'Správca Rozie', 'sp@t96'),
  ('00000000-0000-0000-0000-00000000c603', '00000000-0000-0000-0000-0000000af096', 'admin', 'Admin Jeden', 'a1@t96');
insert into clients (id, owner_id, branch_id, full_name, source, source_id) values
  ('00000000-0000-0000-0000-00000000c6a1', '00000000-0000-0000-0000-00000000c601', '00000000-0000-0000-0000-0000000af096', 'Peter Vymyslený', 'manual', 't96-1');
insert into issue_reports (id, staff_id, page, message) values
  ('00000000-0000-0000-0000-00000000c6b1', '00000000-0000-0000-0000-00000000c601', '/crm/klienti/', 'Klient Vymysleného nejde uložiť, tlačidlo nereaguje'),
  ('00000000-0000-0000-0000-00000000c6b2', '00000000-0000-0000-0000-00000000c601', '/crm/ulohy/', 'Úloha sa neukladá');
update issue_reports set status = 'vyriesene' where id = '00000000-0000-0000-0000-00000000c6b2';
insert into error_logs (fingerprint, kind, route, message) values ('t96-fp', 'server', '/crm/klienti/', 'Testovací pád');

do $$
declare
  b1 constant uuid := '00000000-0000-0000-0000-00000000c601';
  sp constant uuid := '00000000-0000-0000-0000-00000000c602';
  a1 constant uuid := '00000000-0000-0000-0000-00000000c603';
  n int; t text; failed boolean;
begin
  -- A. bez zápisu v spravca_access nikto (ani admin) nič nevidí
  foreach t in array array['c601', 'c602', 'c603'] loop
    perform pg_temp.login(('00000000-0000-0000-0000-00000000' || t)::uuid);
    failed := false; begin perform * from spravca_hlasenia(); exception when others then failed := true; end;
    assert failed, 'A1 bez zápisu hlásenia nikto nevidí ' || t;
    failed := false; begin perform * from spravca_pady(); exception when others then failed := true; end;
    assert failed, 'A2 bez zápisu pády nikto nevidí ' || t;
  end loop;
  perform pg_temp.login(null, 'anon');
  failed := false; begin perform * from spravca_hlasenia(); exception when others then failed := true; end;
  assert failed, 'A3 anon nevidí';

  -- B. po zápise správca vidí len nové hlásenia a klientovo meno je zamaskované
  reset role; insert into spravca_access (user_id) values (sp);
  perform pg_temp.login(sp);
  select count(*) into n from spravca_hlasenia(); assert n = 1, 'B1 len nové hlásenie, vyriešené nie';
  select count(*) into n from spravca_hlasenia() where message like '%Vymysle%'; assert n = 0, 'B2 priezvisko klienta je zamaskované';
  select count(*) into n from spravca_hlasenia() where message like '%[klient]%' and reporter = 'Maklér Jeden'; assert n = 1, 'B3 označenie a meno odosielateľa';
  select count(*) into n from spravca_pady(); assert n = 1, 'B4 pády vidí';

  -- C. správca nemá prístup k tabuľkám a maklér stále nič nevidí
  failed := false; begin perform * from clients limit 1; exception when others then failed := true; end;
  assert failed or not exists (select 1 from clients), 'C1 správca nevidí klientov';
  failed := false; begin perform * from spravca_access; exception when others then failed := true; end;
  assert failed or not exists (select 1 from spravca_access), 'C2 zoznam prístupov nevidí';
  perform pg_temp.login(b1);
  failed := false; begin perform * from spravca_hlasenia(); exception when others then failed := true; end;
  assert failed, 'C3 maklér stále nevidí';
  perform pg_temp.login(a1);
  failed := false; begin perform * from spravca_pady(); exception when others then failed := true; end;
  assert failed, 'C4 ani admin bez zápisu nevidí';

  raise notice 'VŠETKY TESTY 0096 PRESLI';
end $$;
rollback;
