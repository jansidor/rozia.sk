-- Testy k migrácii 0017 (zámok údajov uzavretého a nedohodnutého náboru). Spúšťa sa PO 0017.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0017 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000000fa1', 'a1@t15'), ('00000000-0000-0000-0000-000000000fb1', 'b1@t15');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-0000000ff001', 'T15-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000000fa1', '00000000-0000-0000-0000-0000000ff001', 'admin', 'Admin T15', 'a1@t15'),
  ('00000000-0000-0000-0000-000000000fb1', '00000000-0000-0000-0000-0000000ff001', 'broker', 'Maklér 1', 'b1@t15');

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000000fa1';
  b1 constant uuid := '00000000-0000-0000-0000-000000000fb1';
  m1 uuid; m2 uuid; failed boolean; n int; msg text; st text;
begin
  perform pg_temp.login(b1);
  m1 := create_mandate_manual('byty', 'predaj', 'Klient G', null, null, 'Hrabovo 1');
  m2 := create_mandate_manual('domy', 'predaj', 'Klient H', null, null, 'Černová 2');

  -- A. aktívny nábor maklér mení ďalej
  update mandates set asking_price = 120000, commission_pct = 3, title = 'Byt Hrabovo' where id = m1;
  select count(*) into n from mandates where id = m1 and asking_price = 120000 and commission_pct = 3;
  assert n = 1, 'A1 maklér mení údaje aktívneho náboru';

  -- B. predaný nábor: maklér nemení cenu, províziu ani ostatné údaje
  perform pg_temp.login(a1);
  perform set_deal_step(m1, 7);
  perform pg_temp.login(b1);
  perform set_deal_check(m1, 7, 'b_7', true);
  perform close_deal(m1, array['b_7']);
  select status into st from mandates where id = m1;
  assert st = 'predany', 'B0 nábor je predaný';
  failed := false; begin update mandates set asking_price = 1 where id = m1; exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Uzavretý nábor mení už len admin', format('B1 cena predaného náboru: %s', msg);
  failed := false; begin update mandates set commission_pct = 9 where id = m1; exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Uzavretý nábor mení už len admin', 'B2 provízia predaného náboru';
  failed := false; begin update mandates set address = 'Iná 5', updated_at = now() where id = m1; exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Uzavretý nábor mení už len admin', 'B3 adresa predaného náboru';
  failed := false; begin update mandates set status = 'aktivny' where id = m1; exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Maklér smie priamo meniť len údaje náboru', 'B4 stav sa priamo nemení';
  select count(*) into n from mandates where id = m1 and asking_price = 120000 and commission_pct = 3;
  assert n = 1, 'B5 údaje ostali nezmenené';

  -- C. nedohodnutý nábor: rovnako zamknutý, po obnovení sa dá meniť
  perform close_mandate_unagreed(m2, 'Klient si to rozmyslel');
  failed := false; begin update mandates set asking_price = 1 where id = m2; exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Uzavretý nábor mení už len admin', 'C1 cena nedohodnutého náboru';
  perform restore_mandate(m2);
  update mandates set asking_price = 99000 where id = m2;
  select count(*) into n from mandates where id = m2 and asking_price = 99000;
  assert n = 1, 'C2 po obnovení maklér mení ďalej';

  -- D. admin mení aj uzavretý nábor
  perform pg_temp.login(a1);
  update mandates set asking_price = 118000 where id = m1;
  select count(*) into n from mandates where id = m1 and asking_price = 118000;
  assert n = 1, 'D1 admin mení predaný nábor';
  perform pg_temp.logout();
  raise notice 'VŠETKY TESTY 0017 PRESLI';
end $$;

rollback;
