-- Testy k migrácii 0059 (manažér vidí všetky transakcie). Spúšťa sa PO 0059. Beží v transakcii a vráti sa.
-- Úspech = "VŠETKY TESTY 0059 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000045a01', 'a@t45'), ('00000000-0000-0000-0000-000000045b01', 'b1@t45'),
  ('00000000-0000-0000-0000-000000045b02', 'b2@t45'), ('00000000-0000-0000-0000-000000045b03', 'm@t45'),
  ('00000000-0000-0000-0000-000000045f01', 'f@t45');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000045c001', 'T45-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000045a01', '00000000-0000-0000-0000-00000045c001', 'admin', 'Admin T45', 'a@t45'),
  ('00000000-0000-0000-0000-000000045b01', '00000000-0000-0000-0000-00000045c001', 'broker', 'Maklér 1', 'b1@t45'),
  ('00000000-0000-0000-0000-000000045b02', '00000000-0000-0000-0000-00000045c001', 'broker', 'Maklér 2', 'b2@t45'),
  ('00000000-0000-0000-0000-000000045b03', '00000000-0000-0000-0000-00000045c001', 'broker', 'Manažér', 'm@t45'),
  ('00000000-0000-0000-0000-000000045f01', null, 'finance', 'Financie', 'f@t45');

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
  a constant uuid := '00000000-0000-0000-0000-000000045a01';
  b1 constant uuid := '00000000-0000-0000-0000-000000045b01';
  b2 constant uuid := '00000000-0000-0000-0000-000000045b02';
  mg constant uuid := '00000000-0000-0000-0000-000000045b03';
  f constant uuid := '00000000-0000-0000-0000-000000045f01';
  m1 uuid; m2 uuid; n int; failed boolean;
begin
  perform pg_temp.login(b1); m1 := create_mandate_manual('byty', 'predaj', 'Klient R1', null, null, 'Hrabovo 1');
  perform pg_temp.login(b2); m2 := create_mandate_manual('byty', 'predaj', 'Klient R2', null, null, 'Černová 2');
  perform pg_temp.close(a, b1, m1);
  perform pg_temp.close(a, b2, m2);
  perform pg_temp.login(a);
  perform record_commission(m1, 100000, 3000);

  perform pg_temp.login(b1);
  select count(*) into n from list_transactions(); assert n = 1, 'A1 maklér vidí len svoje transakcie';
  perform pg_temp.login(mg);
  select count(*) into n from list_transactions(); assert n = 0, 'A2 manažér bez príznaku vidí len svoje (žiadne)';

  -- len admin určí manažéra, len z makléra
  perform pg_temp.login(b1);
  failed := false; begin perform admin_set_staff_manager(mg, true); exception when others then failed := true; end;
  assert failed, 'B1 maklér nemôže určiť manažéra';
  perform pg_temp.login(a);
  failed := false; begin perform admin_set_staff_manager(f, true); exception when others then failed := true; end;
  assert failed, 'B2 manažérom nemôže byť financie';
  perform admin_set_staff_manager(mg, true);

  perform pg_temp.login(mg);
  select count(*) into n from list_transactions(); assert n = 2, 'C1 manažér vidí všetky transakcie';
  select count(*) into n from mandates; assert n = 0, 'C2 manažér cez priame čítanie nevidí cudzie nábory';
  select count(*) into n from deal_commissions; assert n = 0, 'C3 manažér nevidí cudzie provízie priamo';
  select count(*) into n from clients; assert n = 0, 'C4 manažér nevidí cudzích klientov';

  perform pg_temp.login(a);
  select count(*) into n from list_transactions(); assert n = 2, 'D1 admin vidí všetky';
  perform pg_temp.login(f);
  select count(*) into n from list_transactions(); assert n = 0, 'D2 financie nevidia transakcie';
  perform pg_temp.logout();
  set local role anon;
  failed := false; begin perform list_transactions(); exception when others then failed := true; end;
  assert failed, 'D3 anon nemôže volať';
  reset role;

  raise notice 'VŠETKY TESTY 0059 PRESLI';
end $$;

rollback;

select 'VŠETKY TESTY 0059 PRESLI' as vysledok;
