-- Testy k migrácii 0041 (viac vystavovateľov faktúr naraz). Spúšťa sa PO 0041.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0041 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000004a01', 'a1@t30'), ('00000000-0000-0000-0000-000000004b01', 'b1@t30');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000004f030', 'T30-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000004a01', '00000000-0000-0000-0000-00000004f030', 'admin', 'Admin T30', 'a1@t30'),
  ('00000000-0000-0000-0000-000000004b01', '00000000-0000-0000-0000-00000004f030', 'broker', 'Maklér T30', 'b1@t30');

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
  a1 constant uuid := '00000000-0000-0000-0000-000000004a01';
  b1 constant uuid := '00000000-0000-0000-0000-000000004b01';
  m1 uuid; m2 uuid; m3 uuid; s1 uuid; s2 uuid; fo uuid; i1 uuid; i2 uuid; i3 uuid; inv invoices; failed boolean; n int;
  yr text := extract(year from now() at time zone 'Europe/Bratislava')::int::text;
  iban constant text := 'SK3112000000198742637541';
begin
  perform pg_temp.login(b1);
  m1 := create_mandate_manual('byty', 'predaj', 'Klient V1', null, null, 'Hrabovo 1');
  m2 := create_mandate_manual('domy', 'predaj', 'Klient V2', null, null, 'Černová 2');
  m3 := create_mandate_manual('byty', 'predaj', 'Klient V3', null, null, 'Vlkolínec 3');
  perform pg_temp.logout();
  update clients set address = 'Adresa 1, 034 01 Ružomberok' where id in (select client_id from mandates where id in (m1, m2, m3));
  perform pg_temp.close(a1, b1, m1);
  perform pg_temp.close(a1, b1, m2);
  perform pg_temp.close(a1, b1, m3);
  perform pg_temp.login(a1);
  perform record_commission(m1, 100000, 5000);
  perform record_commission(m2, 200000, 8000);
  perform record_commission(m3, 150000, 6000);

  -- A. tri vystavovatelia naraz (rôzne IČO), všetci s DIČ a IBAN
  s1 := save_billing_entity(null, 'Firma Jedna s.r.o.', null, 'sro', '2026-01-01', null, '11111111', '2011111111', null, null, 'Ulica 1', 'Likavka', '034 95', iban, null, null, null, false);
  s2 := save_billing_entity(null, 'Firma Dva s.r.o.', null, 'sro', '2026-01-01', null, '22222222', '2022222222', null, null, 'Ulica 2', 'Ružomberok', '034 01', iban, null, null, null, false);
  fo := save_billing_entity(null, 'Ján Test', null, 'fo', '2026-01-01', null, '33333333', '2033333333', null, null, 'Ulica 3', 'Ružomberok', '034 01', iban, null, null, null, true);

  -- B. bez výberu pri viacerých platných sa nevystaví, neplatný výber tiež
  failed := false; begin perform issue_invoice(m1); exception when others then failed := sqlerrm = 'Vyberte vystavovateľa'; end;
  assert failed, 'B1 pri viacerých vystavovateľoch treba výber';
  failed := false; begin perform issue_invoice(m1, null, gen_random_uuid()); exception when others then failed := sqlerrm = 'Vystavovateľ nie je platný'; end;
  assert failed, 'B2 neznámy vystavovateľ';
  select count(*) into n from invoice_series; assert n = 0, 'B3 neúspešné pokusy nespotrebovali číslo';

  -- C. každý vystavovateľ má vlastný rad FA aj DB, rovnaké číslo u rôznych vystavovateľov je v poriadku
  i1 := issue_invoice(m1, null, s1);
  i2 := issue_invoice(m2, null, s2);
  i3 := issue_invoice(m3, null, fo);
  select * into inv from invoices where id = i1;
  assert inv.number = 'FA' || yr || '0001' and inv.entity_id = s1 and inv.supplier ->> 'ico' = '11111111', format('C1 %s', inv.number);
  select * into inv from invoices where id = i2;
  assert inv.number = 'FA' || yr || '0001' and inv.entity_id = s2 and inv.supplier ->> 'ico' = '22222222', format('C2 %s', inv.number);
  select * into inv from invoices where id = i3;
  assert inv.number = 'FA' || yr || '0001' and inv.entity_id = fo and inv.supplier ->> 'ico' = '33333333', format('C3 %s', inv.number);
  select count(*) into n from invoice_series where kind = 'faktura'; assert n = 3, 'C4 tri samostatné rady';

  -- D. dobropis vyjde v rade pôvodného vystavovateľa
  perform request_credit(i2, 'Chyba na faktúre', null);
  perform decide_credit((select id from credit_requests where invoice_id = i2), true, null);
  select * into inv from invoices where credited_invoice_id = i2;
  assert inv.number = 'DB' || yr || '0001' and inv.entity_id = s2, format('D1 dobropis %s', inv.number);
  select count(*) into n from invoice_series where kind = 'dobropis' and entity_id = s2; assert n = 1, 'D2 rad dobropisov druhého';

  -- E. číslo je jedinečné len u vystavovateľa (nie v celej tabuľke)
  perform pg_temp.logout();
  select count(*) into n from pg_indexes where indexname = 'invoices_entity_number' and indexdef like '%UNIQUE%(entity_id, number)%';
  assert n = 1, 'E1 jedinečnosť (vystavovateľ, číslo)';
  select count(*) into n from pg_constraint where conrelid = 'invoices'::regclass and conname = 'invoices_number_key';
  assert n = 0, 'E2 celotabuľková jedinečnosť čísla zrušená';
  raise notice 'VŠETKY TESTY 0041 PRESLI';
end $$;

rollback;
