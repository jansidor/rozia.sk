-- Testy k migrácii 0023 (faktúry makléra). Spúšťa sa PO 0023. Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = výsledok "VŠETKY TESTY 0023 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000004a01', 'a1@t21'), ('00000000-0000-0000-0000-000000004b01', 'b1@t21'),
  ('00000000-0000-0000-0000-000000004b02', 'b2@t21'), ('00000000-0000-0000-0000-000000004f01', 'f1@t21');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000004f021', 'T21-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000004a01', '00000000-0000-0000-0000-00000004f021', 'admin', 'Admin T21', 'a1@t21'),
  ('00000000-0000-0000-0000-000000004b01', '00000000-0000-0000-0000-00000004f021', 'broker', 'Maklér 1', 'b1@t21'),
  ('00000000-0000-0000-0000-000000004b02', '00000000-0000-0000-0000-00000004f021', 'broker', 'Maklér 2', 'b2@t21'),
  ('00000000-0000-0000-0000-000000004f01', '00000000-0000-0000-0000-00000004f021', 'finance', 'Financie T21', 'f1@t21');

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000004a01';
  b1 constant uuid := '00000000-0000-0000-0000-000000004b01';
  b2 constant uuid := '00000000-0000-0000-0000-000000004b02';
  f1 constant uuid := '00000000-0000-0000-0000-000000004f01';
  m1 uuid; m2 uuid; id1 uuid; id2 uuid; failed boolean; n int; path1 text; path2 text; today date := (now() at time zone 'Europe/Bratislava')::date;
begin
  perform pg_temp.login(b1);
  m1 := create_mandate_manual('byty', 'predaj', 'Klient G1', null, null, 'Hrabovo 1');
  m2 := create_mandate_manual('domy', 'predaj', 'Klient G2', null, null, 'Černová 2');
  perform pg_temp.login(a1);
  perform set_deal_step(m1, 7);
  perform pg_temp.login(b1);
  perform set_deal_check(m1, 7, 'k_7', true);
  perform close_deal(m1, array['k_7']);
  perform pg_temp.login(a1);
  perform record_commission(m1, 100000, 5000);
  path1 := b1 || '/' || m1 || '/' || gen_random_uuid() || '.pdf';

  -- A. nahratie
  perform pg_temp.login(b2);
  failed := false; begin perform register_broker_invoice(m1, 'F-1', today, 3000, b2 || '/' || m1 || '/' || gen_random_uuid() || '.pdf', 'f.pdf'); exception when others then failed := sqlerrm = 'Nábor neexistuje'; end;
  assert failed, 'A1 cudzí maklér nenahrá';
  perform pg_temp.login(b1);
  failed := false; begin perform register_broker_invoice(m2, 'F-1', today, 3000, b1 || '/' || m2 || '/' || gen_random_uuid() || '.pdf', 'f.pdf'); exception when others then failed := sqlerrm = 'Provízia neexistuje'; end;
  assert failed, 'A2 bez zaúčtovanej provízie nejde';
  failed := false; begin perform register_broker_invoice(m1, 'F-1', today, 3000, b2 || '/' || m1 || '/' || gen_random_uuid() || '.pdf', 'f.pdf'); exception when others then failed := sqlerrm = 'Neplatný súbor faktúry'; end;
  assert failed, 'A3 cesta musí začínať ID makléra';
  failed := false; begin perform register_broker_invoice(m1, 'F-1', today, 3000, '../x.pdf', 'f.pdf'); exception when others then failed := sqlerrm = 'Neplatný súbor faktúry'; end;
  assert failed, 'A4 neplatná cesta';
  failed := false; begin perform register_broker_invoice(m1, ' ', today, 3000, path1, 'f.pdf'); exception when others then failed := sqlerrm = 'Uveďte číslo faktúry'; end;
  assert failed, 'A5 číslo je povinné';
  failed := false; begin perform register_broker_invoice(m1, 'F-1', today, 0, path1, 'f.pdf'); exception when others then failed := sqlerrm = 'Skontrolujte sumu faktúry'; end;
  assert failed, 'A6 suma > 0';
  failed := false; begin perform register_broker_invoice(m1, 'F-1', today + 30, 3000, path1, 'f.pdf'); exception when others then failed := sqlerrm = 'Skontrolujte dátum faktúry'; end;
  assert failed, 'A7 dátum z budúcnosti nejde';
  id1 := register_broker_invoice(m1, 'F-1', today, 3000, path1, 'faktura.pdf', 'Moja faktúra');
  failed := false; begin perform register_broker_invoice(m1, 'F-2', today, 3000, b1 || '/' || m1 || '/' || gen_random_uuid() || '.pdf', 'g.pdf'); exception when others then failed := sqlerrm = 'K tomuto obchodu už faktúra je'; end;
  assert failed, 'A8 jedna aktívna faktúra k obchodu';

  -- B. kontrola adminom
  failed := false; begin perform review_broker_invoice(id1, true); exception when others then failed := sqlerrm = 'Nedostatočné oprávnenie'; end;
  assert failed, 'B1 maklér sám neprijíma';
  perform pg_temp.login(f1);
  failed := false; begin perform review_broker_invoice(id1, true); exception when others then failed := sqlerrm = 'Nedostatočné oprávnenie'; end;
  assert failed, 'B2 Financie neprijímajú';
  select count(*) into n from broker_invoices; assert n = 1, 'B3 Financie vidia faktúru';
  perform pg_temp.login(a1);
  failed := false; begin perform review_broker_invoice(id1, false); exception when others then failed := sqlerrm = 'Uveďte dôvod vrátenia'; end;
  assert failed, 'B4 vrátenie vyžaduje dôvod';
  perform review_broker_invoice(id1, false, 'Chýba IČO na faktúre');
  failed := false; begin perform review_broker_invoice(id1, true); exception when others then failed := sqlerrm = 'Faktúra makléra je už vybavená'; end;
  assert failed, 'B5 vybavená sa nerozhoduje znova';
  perform pg_temp.login(b1);
  path2 := b1 || '/' || m1 || '/' || gen_random_uuid() || '.pdf';
  failed := false; begin perform register_broker_invoice(m1, 'F-1', today, 3000, path2, 'h.pdf'); exception when others then failed := sqlerrm = 'Faktúra s týmto číslom už je nahratá'; end;
  assert failed, 'B6 rovnaké číslo dvakrát nejde';
  id2 := register_broker_invoice(m1, 'F-1A', today, 3000, path2, 'h.pdf');
  perform pg_temp.login(a1);
  perform review_broker_invoice(id2, true);
  select count(*) into n from broker_invoices where status = 'prijata' and mandate_id = m1; assert n = 1, 'B7 prijatá';

  -- C. čítanie a priamy zápis
  perform pg_temp.login(b2);
  select count(*) into n from broker_invoices; assert n = 0, 'C1 cudzí maklér nič nevidí';
  perform pg_temp.login(b1);
  select count(*) into n from broker_invoices; assert n = 2, 'C2 maklér vidí svoje';
  failed := false; begin insert into broker_invoices (mandate_id, broker_id, number, issue_date, amount, storage_path) values (m1, b1, 'X', today, 1, 'x'); exception when others then failed := true; end;
  assert failed, 'C3 priamy zápis nejde';
  failed := false; begin update broker_invoices set status = 'prijata'; get diagnostics n = row_count; if n = 0 then failed := true; end if; exception when others then failed := true; end;
  assert failed, 'C4 priamy update nejde';
  perform pg_temp.login(f1, 'anon');
  failed := false; begin select count(*) into n from broker_invoices; exception when others then failed := true; end;
  assert failed or n = 0, 'C5 anon nič';
  perform pg_temp.logout();
  raise notice 'VŠETKY TESTY 0023 PRESLI';
end $$;

rollback;
