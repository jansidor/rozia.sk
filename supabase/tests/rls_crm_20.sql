-- Testy k migrácii 0022 (faktúry a dobropisy). Spúšťa sa PO 0022.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0022 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000003a01', 'a1@t20'), ('00000000-0000-0000-0000-000000003b01', 'b1@t20'),
  ('00000000-0000-0000-0000-000000003b02', 'b2@t20'), ('00000000-0000-0000-0000-000000003f01', 'f1@t20');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000003f020', 'T20-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000003a01', '00000000-0000-0000-0000-00000003f020', 'admin', 'Admin T20', 'a1@t20'),
  ('00000000-0000-0000-0000-000000003b01', '00000000-0000-0000-0000-00000003f020', 'broker', 'Maklér 1', 'b1@t20'),
  ('00000000-0000-0000-0000-000000003b02', '00000000-0000-0000-0000-00000003f020', 'broker', 'Maklér 2', 'b2@t20'),
  ('00000000-0000-0000-0000-000000003f01', '00000000-0000-0000-0000-00000003f020', 'finance', 'Financie T20', 'f1@t20');

create function pg_temp.close(p_admin uuid, p_broker uuid, p_mandate uuid) returns void language plpgsql as $$
begin
  perform pg_temp.login(p_admin);
  perform set_deal_step(p_mandate, 7);
  perform pg_temp.login(p_broker);
  perform set_deal_check(p_mandate, 7, 'k_7', true);
  perform close_deal(p_mandate, array['k_7']);
  perform pg_temp.logout();
end $$;

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000003a01';
  b1 constant uuid := '00000000-0000-0000-0000-000000003b01';
  b2 constant uuid := '00000000-0000-0000-0000-000000003b02';
  f1 constant uuid := '00000000-0000-0000-0000-000000003f01';
  m1 uuid; m2 uuid; e1 uuid; e2 uuid; i1 uuid; i2 uuid; r1 uuid; r2 uuid; cn uuid; failed boolean; n int; inv invoices; msg text; t numeric;
begin
  perform pg_temp.login(b1);
  m1 := create_mandate_manual('byty', 'predaj', 'Klient F1', null, null, 'Hrabovo 1');
  m2 := create_mandate_manual('domy', 'predaj', 'Klient F2', null, null, 'Černová 2');
  perform pg_temp.logout();
  update clients set address = 'Hrabovo 1, 034 01 Ružomberok', email = 'k1@example.sk' where id = (select client_id from mandates where id = m1);
  update clients set address = 'Černová 2, 034 01 Ružomberok', ico = '12345678', dic = '2012345678' where id = (select client_id from mandates where id = m2);
  perform pg_temp.close(a1, b1, m1);
  perform pg_temp.close(a1, b1, m2);
  perform pg_temp.login(a1);
  perform record_commission(m1, 100000, 5000);
  perform record_commission(m2, 200000, 8000);

  -- A. vystavovateľ: kontroly a prekrytie platnosti
  failed := false; begin perform issue_invoice(m1); exception when others then failed := sqlerrm = 'Nie je nastavený vystavovateľ'; end;
  assert failed, 'A1 bez vystavovateľa sa nevystaví';
  failed := false; begin perform save_billing_entity(null, 'Ján Test', 'Značka', 'fo', '2026-01-01', null, '123', null, null, null, 'Ulica 1', 'Ružomberok', '034 01', null, null, null, null, true); exception when others then failed := sqlerrm = 'Neplatné IČO'; end;
  assert failed, 'A2 IČO musí mať 8 číslic';
  failed := false; begin perform save_billing_entity(null, 'Ján Test', null, 'fo', '2026-01-01', null, '50569104', null, 'SK2023456789', null, 'Ulica 1', 'Ružomberok', '034 01', null, null, null, null, true); exception when others then failed := sqlerrm = 'Neplatný IČ DPH'; end;
  assert failed, 'A3 IČ DPH bez DIČ nejde';
  failed := false; begin perform save_billing_entity(null, 'Ján Test', null, 'fo', '2026-01-01', null, '50569104', null, null, null, 'Ulica 1', 'Ružomberok', '034 01', 'SK00', null, null, null, true); exception when others then failed := sqlerrm = 'Neplatný IBAN'; end;
  assert failed, 'A4 neplatný IBAN';
  e1 := save_billing_entity(null, 'Ján Test', 'Značka T', 'fo', '2026-01-01', null, '50569104', null, null, null, 'Ulica 1', 'Ružomberok', '034 01', null, null, null, null, true);
  failed := false; begin perform save_billing_entity(null, 'Iný', null, 'fo', '2026-06-01', null, '50569104', null, null, null, 'Ulica 1', 'Ružomberok', '034 01', null, null, null, null, true); exception when others then failed := sqlerrm = 'Platnosť vystavovateľa sa prekrýva s iným záznamom'; end;
  assert failed, 'A5 prekrývajúca sa platnosť';

  -- B. kým chýba DIČ alebo IBAN, ostrá faktúra nevznikne
  failed := false; begin perform issue_invoice(m1); exception when others then failed := sqlerrm = 'Vystavovateľ nemá DIČ'; end;
  assert failed, 'B1 bez DIČ';
  perform save_billing_entity(e1, 'Ján Test', 'Značka T', 'fo', '2026-01-01', null, '50569104', '2023456789', null, null, 'Ulica 1', 'Ružomberok', '034 01', null, null, null, null, true);
  failed := false; begin perform issue_invoice(m1); exception when others then failed := sqlerrm = 'Vystavovateľ nemá IBAN'; end;
  assert failed, 'B2 bez IBAN';
  perform save_billing_entity(e1, 'Ján Test', 'Značka T', 'fo', '2026-01-01', null, '50569104', '2023456789', null, null, 'Ulica 1', 'Ružomberok', '034 01', 'SK31 1200 0000 1987 4263 7541', null, null, null, true);
  select count(*) into n from invoice_series; assert n = 0, 'B3 neúspešné pokusy nespotrebovali číslo';

  -- C. vystavenie bez DPH (neplatiteľ): číslo, snímky, B2C
  i1 := issue_invoice(m1);
  select * into inv from invoices where id = i1;
  assert inv.number = 'FA' || extract(year from now() at time zone 'Europe/Bratislava')::int || '0001', format('C1 číslo %s', inv.number);
  assert inv.net = 5000 and inv.vat = 0 and inv.gross = 5000 and inv.vat_rate = 0, 'C2 bez DPH';
  assert inv.customer_type = 'b2c' and inv.due_date = inv.issue_date + 14 and inv.broker_id = b1, 'C3 B2C, splatnosť 14 dní';
  assert inv.supplier ->> 'iban' = 'SK3112000000198742637541' and (inv.supplier ->> 'vat_payer')::boolean = false, 'C4 snímka vystavovateľa';
  select count(*) into n from invoice_lines where invoice_id = i1 and vat_category = 'O' and line_net = 5000; assert n = 1, 'C5 riadok kategórie O';
  failed := false; begin perform issue_invoice(m1); exception when others then failed := sqlerrm = 'Faktúra k tomuto obchodu už existuje'; end;
  assert failed, 'C6 druhá faktúra k obchodu nejde';

  -- D. zmena vystavovateľa nemení starú faktúru, platiteľ DPH od dátumu
  perform save_billing_entity(e1, 'Ján Test Nový', null, 'fo', '2026-01-01', null, '50569104', '2023456789', 'SK2023456789', '2026-01-01', 'Ulica 9', 'Ružomberok', '034 01', 'SK3112000000198742637541', null, null, null, true);
  select * into inv from invoices where id = i1;
  assert inv.supplier ->> 'name' = 'Ján Test', 'D1 stará faktúra drží pôvodnú snímku';
  i2 := issue_invoice(m2);
  select * into inv from invoices where id = i2;
  assert inv.number like '%0002' and inv.net = 8000 and inv.vat = 1840 and inv.gross = 9840 and inv.vat_rate = 23, format('D2 s DPH 23 %%: %s %s', inv.number, inv.gross);
  assert inv.customer_type = 'b2b' and (inv.supplier ->> 'vat_payer')::boolean, 'D3 B2B a platiteľ';

  -- E. faktúra je nemenná, nemaže sa (aj pre vlastníka databázy; priamy zápis role authenticated nemá)
  perform pg_temp.logout();
  failed := false; begin update invoices set net = 1, gross = 1 where id = i1; exception when others then failed := sqlerrm = 'Faktúra sa nedá zmeniť'; end;
  assert failed, 'E1 suma sa nemení';
  failed := false; begin update invoices set supplier = '{}'::jsonb where id = i1; exception when others then failed := sqlerrm = 'Faktúra sa nedá zmeniť'; end;
  assert failed, 'E2 snímka sa nemení';
  failed := false; begin delete from invoices where id = i1; exception when others then failed := true; end;
  assert failed, 'E3 faktúra sa nemaže';
  failed := false; begin update invoice_lines set line_net = 1 where invoice_id = i1; exception when others then failed := true; end;
  assert failed, 'E4 riadky sa nemenia';
  perform pg_temp.login(a1);
  failed := false; begin update invoices set status = 'uhradena', paid_at = now() where id = i1; exception when others then failed := true; end;
  assert failed, 'E5 ani admin nezapisuje priamo';

  -- F. úhrada
  perform mark_invoice_paid(i1, true);
  select * into inv from invoices where id = i1; assert inv.status = 'uhradena' and inv.paid_at is not null, 'F1 uhradená';
  perform mark_invoice_paid(i1, false);
  select * into inv from invoices where id = i1; assert inv.status = 'vystavena' and inv.paid_at is null, 'F2 vrátená';
  select count(*) into n from invoice_events where invoice_id = i1; assert n = 3, format('F3 udalosti: %s', n);

  -- G. dobropis: žiada maklér, schvaľuje admin
  perform pg_temp.login(b2);
  failed := false; begin perform request_credit(i2, 'Cudzí obchod, nesmie'); exception when others then failed := sqlerrm = 'Faktúra neexistuje'; end;
  assert failed, 'G1 cudzí maklér nežiada';
  perform pg_temp.login(b1);
  failed := false; begin perform request_credit(i2, 'ab'); exception when others then failed := sqlerrm = 'Uveďte dôvod dobropisu'; end;
  assert failed, 'G2 dôvod aspoň 5 znakov';
  failed := false; begin perform request_credit(i2, 'Zľava dohodnutá s klientom', 9000); exception when others then failed := sqlerrm = 'Suma dobropisu je vyššia ako zostatok faktúry'; end;
  assert failed, 'G3 suma nad zostatok';
  r1 := request_credit(i2, 'Zľava dohodnutá s klientom', 1000);
  failed := false; begin perform request_credit(i2, 'Druhá žiadosť naraz'); exception when others then failed := sqlerrm = 'Žiadosť o dobropis už čaká'; end;
  assert failed, 'G4 jedna čakajúca žiadosť';
  failed := false; begin perform decide_credit(r1, true); exception when others then failed := sqlerrm = 'Nedostatočné oprávnenie'; end;
  assert failed, 'G5 maklér neschvaľuje';
  perform pg_temp.login(f1);
  select count(*) into n from credit_requests; assert n = 1, 'G6 Financie vidia žiadosť';
  perform pg_temp.login(a1);
  cn := decide_credit(r1, true, 'Súhlasím');
  select * into inv from invoices where id = cn;
  assert inv.kind = 'dobropis' and inv.credited_invoice_id = i2 and inv.net = 1000 and inv.vat = 230 and inv.gross = 1230 and inv.number like 'DB%0001', format('G7 dobropis %s %s', inv.number, inv.gross);
  failed := false; begin perform decide_credit(r1, false); exception when others then failed := sqlerrm = 'Žiadosť už bola vybavená'; end;
  assert failed, 'G8 vybavená žiadosť sa nerozhoduje znova';
  failed := false; begin perform mark_invoice_paid(cn, true); exception when others then failed := sqlerrm = 'Dobropis sa nedá označiť ako uhradený'; end;
  assert failed, 'G9 dobropis sa neuhrádza';
  -- zvyšok 7 000: zamietnutie, potom celý zostatok
  perform pg_temp.login(b1);
  r2 := request_credit(i2, 'Chybný obchod, vrátiť zvyšok');
  perform pg_temp.login(a1);
  assert decide_credit(r2, false, 'Nie') is null, 'G10 zamietnutie nevystaví dobropis';
  select count(*) into n from invoices where kind = 'dobropis'; assert n = 1, 'G11 po zamietnutí stále jeden dobropis';
  perform pg_temp.login(b1);
  r2 := request_credit(i2, 'Chybný obchod, vrátiť zvyšok');
  perform pg_temp.login(a1);
  cn := decide_credit(r2, true);
  select net into t from invoices where id = cn; assert t = 7000, format('G12 zvyšok 7 000: %s', t);
  failed := false; begin perform request_credit(i2, 'Už nie je čo vrátiť'); exception when others then failed := sqlerrm = 'Suma dobropisu je vyššia ako zostatok faktúry'; end;
  assert failed, 'G13 zostatok je 0';
  -- po úplnom dobropise sa dá k obchodu vystaviť nová faktúra
  i2 := issue_invoice(m2);
  select count(*) into n from invoices where mandate_id = m2 and kind = 'faktura'; assert n = 2, 'G14 nová faktúra po plnom dobropise';
  select number into msg from invoices where id = i2; assert msg like '%0003', format('G15 nové číslo bez dier: %s', msg);

  -- H. čítanie: maklér len svoje, Financie všetko, anon nič; zápis priamo nikto
  perform pg_temp.login(b2);
  select count(*) into n from invoices; assert n = 0, 'H1 maklér 2 nevidí cudzie faktúry';
  select count(*) into n from invoice_lines; assert n = 0, 'H2 ani riadky';
  select count(*) into n from billing_entities; assert n = 0, 'H3 maklér nevidí vystavovateľa';
  perform pg_temp.login(b1);
  select count(*) into n from invoices; assert n = 5, format('H4 maklér 1 vidí svoje: %s', n);
  select count(*) into n from invoice_lines; assert n = 5, 'H5 riadky svojich faktúr';
  failed := false; begin insert into invoices (entity_id, kind, number, issue_date, taxable_date, due_date, supplier, customer, customer_type, description, net, vat, gross)
    values (e1, 'faktura', 'X1', now(), now(), now(), '{}', '{}', 'b2c', 'x', 1, 0, 1); exception when others then failed := true; end;
  assert failed, 'H6 maklér nevkladá faktúry';
  failed := false; begin perform issue_invoice(m1); exception when others then failed := sqlerrm = 'Nedostatočné oprávnenie'; end;
  assert failed, 'H7 maklér nevystavuje';
  failed := false; begin perform save_billing_entity(null, 'X', null, 'fo', '2030-01-01', null, '11111111', null, null, null, 'U', 'M', '1', null, null, null, null, true); exception when others then failed := sqlerrm = 'Nedostatočné oprávnenie'; end;
  assert failed, 'H8 maklér nemení vystavovateľa';
  failed := false; begin perform next_invoice_number(e1, 'faktura', 2026); exception when others then failed := true; end;
  assert failed, 'H9 číslovanie sa nevolá zvonka';
  perform pg_temp.login(f1);
  select count(*) into n from invoices; assert n = 5, 'H10 Financie vidia všetky faktúry';
  select count(*) into n from billing_entities; assert n = 1, 'H11 Financie vidia vystavovateľa';
  failed := false; begin perform mark_invoice_paid(i2, true); exception when others then failed := sqlerrm = 'Nedostatočné oprávnenie'; end;
  assert failed, 'H12 Financie neoznačujú úhradu';
  perform pg_temp.login(a1);
  select count(*) into n from invoice_series; assert n = 2, 'H13 admin vidí rady';
  perform pg_temp.login(f1, 'anon');
  failed := false; begin select count(*) into n from invoices; exception when others then failed := true; end;
  assert failed or n = 0, 'H14 anon nič';
  perform pg_temp.logout();
  raise notice 'VŠETKY TESTY 0022 PRESLI';
end $$;

rollback;
