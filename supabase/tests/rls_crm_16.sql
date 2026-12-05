-- Testy k migrácii 0018 (provízie z uzavretých obchodov). Spúšťa sa PO 0018.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0018 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000001a01', 'a1@t16'), ('00000000-0000-0000-0000-000000001b01', 'b1@t16'),
  ('00000000-0000-0000-0000-000000001b02', 'b2@t16'), ('00000000-0000-0000-0000-000000001f01', 'f1@t16');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000001f001', 'T16-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000001a01', '00000000-0000-0000-0000-00000001f001', 'admin', 'Admin T16', 'a1@t16'),
  ('00000000-0000-0000-0000-000000001b01', '00000000-0000-0000-0000-00000001f001', 'broker', 'Maklér 1', 'b1@t16'),
  ('00000000-0000-0000-0000-000000001b02', '00000000-0000-0000-0000-00000001f001', 'broker', 'Maklér 2', 'b2@t16'),
  ('00000000-0000-0000-0000-000000001f01', '00000000-0000-0000-0000-00000001f001', 'finance', 'Financie T16', 'f1@t16');

create function pg_temp.close(p_admin uuid, p_broker uuid, p_mandate uuid, p_days int) returns void language plpgsql as $$
begin
  perform pg_temp.login(p_admin);
  perform set_deal_step(p_mandate, 7);
  perform pg_temp.login(p_broker);
  perform set_deal_check(p_mandate, 7, 'k_7', true);
  perform close_deal(p_mandate, array['k_7']);
  -- dátum uzavretia posunieme do minulosti (v jednej transakcii je now() rovnaký)
  perform pg_temp.logout();
  update mandates set closed_at = now() - make_interval(days => p_days) where id = p_mandate;
end $$;

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000001a01';
  b1 constant uuid := '00000000-0000-0000-0000-000000001b01';
  b2 constant uuid := '00000000-0000-0000-0000-000000001b02';
  f1 constant uuid := '00000000-0000-0000-0000-000000001f01';
  m1 uuid; m2 uuid; m3 uuid; m4 uuid; m5 uuid; failed boolean; n int; msg text; s numeric; c deal_commissions;
begin
  perform pg_temp.login(b1);
  m1 := create_mandate_manual('byty', 'predaj', 'Klient P1', null, null, 'Hrabovo 1');
  m2 := create_mandate_manual('domy', 'predaj', 'Klient P2', null, null, 'Černová 2');
  m3 := create_mandate_manual('byty', 'predaj', 'Klient P3', null, null, 'Klačno 3');
  m4 := create_mandate_manual('byty', 'predaj', 'Klient P4', null, null, 'Rybárpole 4');
  update mandates set asking_price = 150000, commission_pct = 3 where id = m1;
  perform pg_temp.login(b2);
  m5 := create_mandate_manual('byty', 'predaj', 'Klient P5', null, null, 'Bystrá 5');

  -- A. neuzavretý obchod sa nezaúčtuje; maklér ani Financie províziu nezapíšu
  perform pg_temp.login(a1);
  failed := false; begin perform record_commission(m1, 150000, 4500); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Obchod nie je uzavretý', format('A1 aktívny nábor: %s', msg);

  perform pg_temp.close(a1, b1, m1, 300);
  perform pg_temp.close(a1, b1, m2, 200);
  perform pg_temp.close(a1, b1, m3, 100);
  perform pg_temp.close(a1, b2, m5, 50);

  perform pg_temp.login(b1);
  failed := false; begin perform record_commission(m1, 150000, 4500); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Nedostatočné oprávnenie', 'A2 maklér nezapisuje';
  failed := false; begin
    insert into deal_commissions (mandate_id, broker_id, closed_at, gross, gci_12m, share, broker_amount, company_amount)
      values (m1, b1, now(), 100, 0, 0.7, 70, 30);
  exception when others then failed := true; end;
  assert failed, 'A3 maklér nevkladá priamo';
  perform pg_temp.login(f1);
  failed := false; begin perform record_commission(m1, 150000, 4500); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Nedostatočné oprávnenie', 'A4 Financie nezapisujú';

  -- B. kontrola vstupov
  perform pg_temp.login(a1);
  failed := false; begin perform record_commission(m1, 150000, 0); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Zadajte hrubú províziu', 'B1 nulová provízia';
  failed := false; begin perform record_commission(m1, 1000, 4500); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Provízia je vyššia ako predajná cena', 'B2 provízia nad cenou';
  failed := false; begin perform record_commission(m1, -5, 4500); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Skontrolujte predajnú cenu', 'B3 záporná cena';

  -- C. zápis mimo poradia: najprv najnovší m3 (zatiaľ 0 € za 12 mesiacov → 60 %)
  s := record_commission(m3, 100000, 3000);
  assert s = 0.60, 'C1 m3 sám → 60 %';
  s := record_commission(m1, 150000, 15000, 'Zľava pre klienta');
  assert s = 0.60, 'C2 m1 prvý obchod → 60 %';
  select * into c from deal_commissions where mandate_id = m1;
  assert c.broker_amount = 9000 and c.company_amount = 6000 and c.gci_12m = 0, 'C3 výpočet m1';
  s := record_commission(m2, 120000, 6000);
  assert s = 0.60, 'C4 m2 (15 000 € pred ním) → 60 %';
  select * into c from deal_commissions where mandate_id = m3;
  assert c.gci_12m = 21000 and c.share = 0.70 and c.broker_amount = 2100 and c.company_amount = 900, format('C5 m3 prepočítaný na 70 %%: %s', c.gci_12m);

  -- D. údaje náboru sa nemenia
  select count(*) into n from mandates where id = m1 and asking_price = 150000 and commission_pct = 3 and status = 'predany';
  assert n = 1, 'D1 nábor nezmenený';

  -- E. čítanie: maklér len svoje, Financie nič
  perform pg_temp.login(b1);
  select count(*) into n from deal_commissions;
  assert n = 3, format('E1 maklér 1 vidí svoje 3: %s', n);
  failed := false; begin update deal_commissions set share = 0.7 where mandate_id = m1; exception when others then failed := true; end;
  assert failed, 'E2 maklér nemení';
  perform pg_temp.login(b2);
  select count(*) into n from deal_commissions;
  assert n = 0, 'E3 maklér 2 nevidí cudzie';
  perform pg_temp.login(f1);
  select count(*) into n from deal_commissions;
  assert n = 0, 'E4 Financie nevidia provízie';
  perform pg_temp.login(a1);
  select count(*) into n from deal_commissions where broker_id in (b1, b2);  -- na stagingu môžu byť aj iné provízie
  assert n = 3, 'E5 admin vidí všetky';

  -- F. výplata zamkne províziu
  perform set_commission_paid(m2, true);
  select * into c from deal_commissions where mandate_id = m2;
  assert c.status = 'vyplatena' and c.paid_at is not null, 'F1 vyplatená';
  failed := false; begin perform record_commission(m2, 120000, 7000); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Vyplatená provízia sa už nemení', 'F2 vyplatená sa nemení';
  failed := false; begin perform reopen_deal(m2); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Provízia je vyplatená, obchod sa nedá znova otvoriť', 'F3 s vyplatenou províziou sa neotvára';
  perform pg_temp.login(b1);
  failed := false; begin perform set_commission_paid(m1, true); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Nedostatočné oprávnenie', 'F4 maklér neoznačuje výplatu';
  perform pg_temp.login(a1);
  failed := false; begin perform set_commission_paid(m4, true); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Provízia neexistuje', 'F5 neexistujúca provízia';

  -- G. znovuotvorenie s nevyplatenou províziou: provízia sa zruší, neskoršie nevyplatené sa prepočítajú, vyplatená ostáva
  perform reopen_deal(m1);
  select count(*) into n from deal_commissions where mandate_id = m1;
  assert n = 0, 'G1 provízia m1 zrušená';
  select * into c from deal_commissions where mandate_id = m3;
  assert c.gci_12m = 6000 and c.share = 0.60 and c.broker_amount = 1800, format('G2 m3 späť na 60 %%: %s', c.gci_12m);
  select * into c from deal_commissions where mandate_id = m2;
  assert c.gci_12m = 15000 and c.share = 0.60 and c.status = 'vyplatena', 'G3 vyplatená m2 nezmenená';

  -- H. oprava nevyplatenej provízie a vrátenie výplaty
  s := record_commission(m3, 100000, 4000);
  select * into c from deal_commissions where mandate_id = m3;
  assert c.gross = 4000 and c.broker_amount = 2400 and c.company_amount = 1600, 'H1 oprava m3';
  perform set_commission_paid(m2, false);
  select * into c from deal_commissions where mandate_id = m2;
  assert c.status = 'schvalena' and c.paid_at is null, 'H2 výplata vrátená';

  -- I. podiel nad 70 % databáza nedovolí ani priamo; pásma
  perform pg_temp.logout();
  failed := false; begin update deal_commissions set share = 0.8, broker_amount = 3200, company_amount = 800 where mandate_id = m3;
  exception when others then failed := true; end;
  assert failed, 'I1 podiel nad 70 %';
  assert commission_share(19999.99) = 0.60 and commission_share(20000) = 0.70 and commission_share(null) = 0.60, 'I2 pásma';

  -- J. obchod starší ako 365 dní sa do pásma nepočíta
  perform pg_temp.close(a1, b1, m4, 700);
  perform pg_temp.login(a1);
  perform record_commission(m4, 500000, 25000);
  s := record_commission(m5, 90000, 2700);
  assert s = 0.60, 'J1 iný maklér má vlastné pásmo';
  select * into c from deal_commissions where mandate_id = m2;
  assert c.gci_12m = 0 and c.share = 0.60, format('J2 obchod spred 700 dní sa nepočíta: %s', c.gci_12m);
  perform pg_temp.logout();
  raise notice 'VŠETKY TESTY 0018 PRESLI';
end $$;

rollback;
