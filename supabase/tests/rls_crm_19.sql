-- Testy k migrácii 0021 (denník pohybov provízií). Spúšťa sa PO 0021.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0021 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000002a01', 'a1@t18'), ('00000000-0000-0000-0000-000000002b01', 'b1@t18'),
  ('00000000-0000-0000-0000-000000002b02', 'b2@t18'), ('00000000-0000-0000-0000-000000002f01', 'f1@t18');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000002f018', 'T18-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000002a01', '00000000-0000-0000-0000-00000002f018', 'admin', 'Admin T18', 'a1@t18'),
  ('00000000-0000-0000-0000-000000002b01', '00000000-0000-0000-0000-00000002f018', 'broker', 'Maklér 1', 'b1@t18'),
  ('00000000-0000-0000-0000-000000002b02', '00000000-0000-0000-0000-00000002f018', 'broker', 'Maklér 2', 'b2@t18'),
  ('00000000-0000-0000-0000-000000002f01', '00000000-0000-0000-0000-00000002f018', 'finance', 'Financie T18', 'f1@t18');

create function pg_temp.close(p_admin uuid, p_broker uuid, p_mandate uuid, p_days int) returns void language plpgsql as $$
begin
  perform pg_temp.login(p_admin);
  perform set_deal_step(p_mandate, 7);
  perform pg_temp.login(p_broker);
  perform set_deal_check(p_mandate, 7, 'k_7', true);
  perform close_deal(p_mandate, array['k_7']);
  perform pg_temp.logout();
  update mandates set closed_at = now() - make_interval(days => p_days) where id = p_mandate;
end $$;

-- súčty denníka sa musia rovnať stavu provízií (nárok, podiel Rozie, vyplatené)
create function pg_temp.balanced(p_broker uuid) returns boolean language sql as $$
  select
    (select coalesce(sum(broker), 0) from commission_ledger where broker_id = p_broker)
      = (select coalesce(sum(broker_amount), 0) from deal_commissions where broker_id = p_broker)
    and (select coalesce(sum(company), 0) from commission_ledger where broker_id = p_broker)
      = (select coalesce(sum(company_amount), 0) from deal_commissions where broker_id = p_broker)
    and (select coalesce(sum(payout), 0) from commission_ledger where broker_id = p_broker)
      = (select coalesce(sum(broker_amount), 0) from deal_commissions where broker_id = p_broker and status = 'vyplatena')
$$;

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000002a01';
  b1 constant uuid := '00000000-0000-0000-0000-000000002b01';
  b2 constant uuid := '00000000-0000-0000-0000-000000002b02';
  f1 constant uuid := '00000000-0000-0000-0000-000000002f01';
  m1 uuid; m2 uuid; m3 uuid; failed boolean; n int; l commission_ledger;
begin
  perform pg_temp.login(b1);
  m1 := create_mandate_manual('byty', 'predaj', 'Klient D1', null, null, 'Hrabovo 1');
  m2 := create_mandate_manual('domy', 'predaj', 'Klient D2', null, null, 'Černová 2');
  perform pg_temp.login(b2);
  m3 := create_mandate_manual('byty', 'predaj', 'Klient D3', null, null, 'Bystrá 3');
  perform pg_temp.close(a1, b1, m1, 200);
  perform pg_temp.close(a1, b1, m2, 100);
  perform pg_temp.close(a1, b2, m3, 50);

  -- A. zaúčtovanie (mimo poradia: najprv novší m2, potom starší m1 → m2 sa prepočíta)
  perform pg_temp.login(a1);
  perform record_commission(m2, 100000, 6000);
  select * into l from commission_ledger where mandate_id = m2;
  assert l.kind = 'zauctovanie' and l.gross = 6000 and l.broker = 3600 and l.company = 2400 and l.actor = a1, 'A1 zaúčtovanie m2';
  perform record_commission(m1, 300000, 21000);
  select * into l from commission_ledger where mandate_id = m2 and kind = 'prepocet';
  assert found and l.gross = 0 and l.broker = 600 and l.company = -600 and l.share = 0.70, format('A2 prepočet m2 na 70 %%: %s', l.broker);
  assert pg_temp.balanced(b1), 'A3 súčty sedia';

  -- B. oprava, výplata, storno výplaty
  perform record_commission(m1, 300000, 20000);
  select * into l from commission_ledger where mandate_id = m1 and kind = 'oprava';
  assert found and l.gross = -1000 and l.broker = -600, 'B1 oprava m1 o −1 000 €';
  perform set_commission_paid(m1, true);
  select * into l from commission_ledger where mandate_id = m1 and kind = 'vyplata';
  assert found and l.payout = 12000, 'B2 výplata m1';
  perform set_commission_paid(m1, false);
  select * into l from commission_ledger where mandate_id = m1 and kind = 'storno_vyplaty';
  assert found and l.payout = -12000, 'B3 storno výplaty';
  perform set_commission_paid(m1, true);
  perform set_commission_paid(m1, true); -- druhé označenie nič nezapíše
  select count(*) into n from commission_ledger where mandate_id = m1 and kind = 'vyplata';
  assert n = 2, format('B4 dve výplaty (pred a po storne): %s', n);
  assert pg_temp.balanced(b1), 'B5 súčty sedia';

  -- C. znovuotvorenie s nevyplatenou províziou: zrušenie
  perform record_commission(m3, 90000, 2700);
  perform reopen_deal(m3);
  select * into l from commission_ledger where mandate_id = m3 and kind = 'zrusenie';
  assert found and l.gross = -2700 and l.broker = -1620 and l.broker_id = b2, 'C1 zrušenie m3';
  assert pg_temp.balanced(b2), 'C2 súčty maklér 2 (nula)';
  select coalesce(sum(broker), 0) into n from commission_ledger where broker_id = b2;
  assert n = 0, 'C3 zostatok maklér 2 je 0';

  -- D. čítanie: maklér len svoje, Financie nič, admin všetko; nikto nezapisuje ani nemaže
  perform pg_temp.login(b1);
  select count(*) into n from commission_ledger where broker_id <> b1;
  assert n = 0, 'D1 maklér 1 nevidí cudzie';
  select count(*) into n from commission_ledger;
  assert n > 0, 'D2 maklér 1 vidí svoje';
  failed := false; begin insert into commission_ledger (mandate_id, broker_id, kind, payout) values (m1, b1, 'vyplata', 1); exception when others then failed := true; end;
  assert failed, 'D3 maklér nevkladá';
  failed := false; begin delete from commission_ledger where broker_id = b1; get diagnostics n = row_count; if n = 0 then failed := true; end if; exception when others then failed := true; end;
  assert failed, 'D4 maklér nemaže';
  perform pg_temp.login(b2);
  select count(*) into n from commission_ledger where broker_id = b1;
  assert n = 0, 'D5 maklér 2 nevidí maklérovi 1';
  perform pg_temp.login(f1);
  select count(*) into n from commission_ledger;
  assert n = 0, 'D6 Financie nevidia denník';
  perform pg_temp.login(a1);
  select count(*) into n from commission_ledger where broker_id in (b1, b2);
  assert n >= 8, format('D7 admin vidí všetko: %s', n);
  failed := false; begin update commission_ledger set payout = 0 where broker_id = b1; get diagnostics n = row_count; if n = 0 then failed := true; end if; exception when others then failed := true; end;
  assert failed, 'D8 ani admin denník neprepíše';
  perform pg_temp.login(f1, 'anon');
  failed := false; begin select count(*) into n from commission_ledger; exception when others then failed := true; end;
  assert failed or n = 0, 'D9 anon nič';
  perform pg_temp.logout();
  raise notice 'VŠETKY TESTY 0021 PRESLI';
end $$;

rollback;
