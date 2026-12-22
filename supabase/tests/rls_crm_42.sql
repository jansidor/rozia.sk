-- Testy k migrácii 0058 (karta používateľa: staff_profiles). Spúšťa sa PO 0058. Beží v transakcii a vráti sa.
-- Úspech = "VŠETKY TESTY 0058 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-0000000042a1', 'a@t42'), ('00000000-0000-0000-0000-0000000042b1', 'b1@t42'),
  ('00000000-0000-0000-0000-0000000042b2', 'b2@t42');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000042c001', 'T42-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-0000000042a1', '00000000-0000-0000-0000-00000042c001', 'admin', 'Admin T42', 'a@t42'),
  ('00000000-0000-0000-0000-0000000042b1', '00000000-0000-0000-0000-00000042c001', 'broker', 'Maklér 1', 'b1@t42'),
  ('00000000-0000-0000-0000-0000000042b2', '00000000-0000-0000-0000-00000042c001', 'broker', 'Maklér 2', 'b2@t42');

do $$
declare n int; failed boolean; p numeric; sup uuid;
  a uuid := '00000000-0000-0000-0000-0000000042a1'; b1 uuid := '00000000-0000-0000-0000-0000000042b1'; b2 uuid := '00000000-0000-0000-0000-0000000042b2';
begin
  -- maklér vyplní svoju kartu
  perform pg_temp.login(b1);
  perform set_my_profile('Maklér Jeden', '+421900', date '1990-01-01', 'Firma', '12345678', '2020123456', 'SK2020123456', 'Ulica 1', '03401', 'Ružomberok', 2);
  select count(*) into n from staff_profiles; assert n = 1, 'A1 maklér vidí len svoju kartu';
  failed := false; begin update staff_profiles set commission_pct = 70 where staff_id = b1; exception when others then failed := true; end;
  assert failed, 'A2 priamy zápis do karty sa odmietne';
  failed := false; begin perform set_my_profile('X', '', null, '', 'abc', '', '', '', '', '', 0); exception when check_violation then failed := true; end;
  assert failed, 'A3 zlé IČO sa odmietne';
  failed := false; begin perform admin_set_staff_profile(b1, 'X', '', null, '', '', '', '', '', '', '', 0, 'Šéf', null, 70); exception when others then failed := true; end;
  assert failed, 'A4 maklér nemôže meniť pozíciu ani percento';

  -- admin doplní hierarchiu
  perform pg_temp.login(a);
  select count(*) into n from staff_profiles; assert n = 1, 'B1 admin vidí všetky karty';
  perform admin_set_staff_profile(b2, 'Maklér Dva', '', null, '', '', '', '', '', '', '', 0, 'Senior maklér', b1, 62.5);
  select commission_pct, supervisor_id into p, sup from staff_profiles where staff_id = b2;
  assert p = 62.5 and sup = b1, 'B2 pozícia, nadriadený a percento sa uložili';
  failed := false; begin perform admin_set_staff_profile(b1, 'Maklér Jeden', '', null, '', '', '', '', '', '', '', 0, null, b2, null); exception when others then failed := true; end;
  assert failed, 'B3 kruh v hierarchii sa odmietne';
  failed := false; begin perform admin_set_staff_profile(b1, 'Maklér Jeden', '', null, '', '', '', '', '', '', '', 0, null, b1, null); exception when others then failed := true; end;
  assert failed, 'B4 sám sebe nadriadený sa odmietne';
  failed := false; begin perform admin_set_staff_profile(b1, 'Maklér Jeden', '', null, '', '', '', '', '', '', '', 0, null, null, 101); exception when check_violation then failed := true; end;
  assert failed, 'B5 percento nad 100 sa odmietne';

  -- maklér 2 nevidí kartu makléra 1
  perform pg_temp.login(b2);
  select count(*) into n from staff_profiles where staff_id = b1; assert n = 0, 'C1 cudzia karta je skrytá';

  -- fotka
  perform pg_temp.login(b1);
  perform set_staff_photo(b1, b1::text || '/11111111-1111-1111-1111-111111111111.jpg');
  perform set_staff_photo(b1, b1::text || '/22222222-2222-2222-2222-222222222222.jpg');
  perform pg_temp.logout();
  select count(*) into n from file_purge_queue where bucket = 'crm-staff-photos'; assert n = 1, 'D1 stará fotka ide na zmazanie';
  perform pg_temp.login(b2);
  failed := false; begin perform set_staff_photo(b1, null); exception when others then failed := true; end;
  assert failed, 'D2 cudziu fotku nemožno meniť';
  failed := false; begin perform set_staff_photo(b2, b1::text || '/33333333-3333-3333-3333-333333333333.jpg'); exception when others then failed := true; end;
  assert failed, 'D3 cesta musí patriť používateľovi';

  perform pg_temp.logout();
  raise notice 'VŠETKY TESTY 0058 PRESLI';
end $$;

rollback;

select 'VŠETKY TESTY 0058 PRESLI' as vysledok;
