-- Testy k migrácii 0058 (percento makléra v provízii). Spúšťa sa PO 0058.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = "VŠETKY TESTY 0058 PROVIZIE PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000043a01', 'a1@t43'), ('00000000-0000-0000-0000-000000043b01', 'b1@t43');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000043f001', 'T43-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000043a01', '00000000-0000-0000-0000-00000043f001', 'admin', 'Admin T43', 'a1@t43'),
  ('00000000-0000-0000-0000-000000043b01', '00000000-0000-0000-0000-00000043f001', 'broker', 'Maklér 1', 'b1@t43');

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

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000043a01';
  b1 constant uuid := '00000000-0000-0000-0000-000000043b01';
  m1 uuid; m2 uuid; m3 uuid; s numeric; man boolean;
begin
  perform pg_temp.login(b1);
  m1 := create_mandate_manual('byty', 'predaj', 'Klient Q1', null, null, 'Hrabovo 1');
  m2 := create_mandate_manual('byty', 'predaj', 'Klient Q2', null, null, 'Černová 2');
  m3 := create_mandate_manual('byty', 'predaj', 'Klient Q3', null, null, 'Klačno 3');
  perform pg_temp.close(a1, b1, m1, 300);
  perform pg_temp.close(a1, b1, m2, 200);
  perform pg_temp.close(a1, b1, m3, 100);

  -- bez percenta platí pásmo
  perform pg_temp.login(a1);
  perform record_commission(m1, 100000, 3000);
  select share, share_manual into s, man from deal_commissions where mandate_id = m1;
  assert s = 0.60 and not man, 'A1 bez percenta pásmo 60 %';

  -- percento 65 % platí pre nové zaúčtovanie, staré sa nemení
  perform admin_set_staff_profile(b1, 'Maklér 1', '', null, '', '', '', '', '', '', '', 0, 'Senior', null, 65);
  perform record_commission(m2, 100000, 4000);
  select share, share_manual into s, man from deal_commissions where mandate_id = m2;
  assert s = 0.65 and man, 'B1 nové zaúčtovanie berie percento';
  select share into s from deal_commissions where mandate_id = m1; assert s = 0.60, 'B2 staršia provízia sa nezmenila';
  select broker_amount into s from deal_commissions where mandate_id = m2; assert s = 2600, 'B3 výplata 65 % z 4000';

  -- oprava staršej provízie neprepočíta ručne zaúčtovanú
  perform record_commission(m1, 100000, 3500);
  select share into s from deal_commissions where mandate_id = m2; assert s = 0.65, 'B4 prepočet pásma preskočí ručné percento';

  -- zrušené percento: ďalšie zaúčtovanie ide podľa pásma
  perform admin_set_staff_profile(b1, 'Maklér 1', '', null, '', '', '', '', '', '', '', 0, 'Senior', null, null);
  perform record_commission(m3, 100000, 2000);
  select share, share_manual into s, man from deal_commissions where mandate_id = m3;
  assert s in (0.60, 0.70) and not man, 'C1 po zrušení percenta pásmo';

  perform pg_temp.logout();
  raise notice 'VŠETKY TESTY 0058 PROVIZIE PRESLI';
end $$;

rollback;

select 'VŠETKY TESTY 0058 PROVIZIE PRESLI' as vysledok;
