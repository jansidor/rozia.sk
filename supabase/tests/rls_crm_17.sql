-- Testy k migrácii 0019 (príznak „Klient chce financovanie cez nás“). Spúšťa sa PO 0019.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0019 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000001a01', 'a1@t17'), ('00000000-0000-0000-0000-000000001b01', 'b1@t17'),
  ('00000000-0000-0000-0000-000000001b02', 'b2@t17'), ('00000000-0000-0000-0000-000000001f01', 'f1@t17');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000001f017', 'T17-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000001a01', '00000000-0000-0000-0000-00000001f017', 'admin', 'Admin T17', 'a1@t17'),
  ('00000000-0000-0000-0000-000000001b01', '00000000-0000-0000-0000-00000001f017', 'broker', 'Maklér 1', 'b1@t17'),
  ('00000000-0000-0000-0000-000000001b02', '00000000-0000-0000-0000-00000001f017', 'broker', 'Maklér 2', 'b2@t17'),
  ('00000000-0000-0000-0000-000000001f01', null, 'finance', 'Financie T17', 'f1@t17');

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000001a01';
  b1 constant uuid := '00000000-0000-0000-0000-000000001b01';
  b2 constant uuid := '00000000-0000-0000-0000-000000001b02';
  f1 constant uuid := '00000000-0000-0000-0000-000000001f01';
  m1 uuid; m2 uuid; failed boolean; n int; msg text; w boolean; wb uuid;
begin
  perform pg_temp.login(b1);
  m1 := create_mandate_manual('byty', 'predaj', 'Klient F1', null, null, 'Hrabovo 1');
  perform pg_temp.login(b2);
  m2 := create_mandate_manual('domy', 'predaj', 'Klient F2', null, null, 'Černová 2');

  -- A. predvolene bez príznaku
  perform pg_temp.logout();
  select financing_wanted into w from mandates where id = m1;
  assert w = false, 'A1 nový nábor nemá príznak';

  -- B. maklér označí svoj nábor; cudzí nie; priamym zápisom nie
  perform pg_temp.login(b1);
  perform set_financing_wanted(m1, true);
  select financing_wanted, financing_wanted_by into w, wb from mandates where id = m1;
  assert w and wb = b1, 'B1 maklér označí svoj nábor';
  failed := false; begin perform set_financing_wanted(m2, true); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Nábor neexistuje', format('B2 cudzí nábor: %s', msg);
  failed := false; begin update mandates set financing_wanted = false where id = m1; exception when others then failed := true; end;
  assert failed, 'B3 maklér nezmení príznak priamym zápisom';
  perform set_financing_wanted(m1, true);  -- opakovanie nič nerobí
  perform pg_temp.logout();
  select count(*) into n from audit_log where action = 'mandate.financing_wanted' and entity_id = m1::text;
  assert n = 1, format('B4 jeden záznam v audite: %s', n);

  -- C. Financie vidia všetky nábory aj príznak, ale príznak nemenia
  perform pg_temp.login(f1);
  select count(*) into n from mandates where id in (m1, m2); assert n = 2, 'C1 Financie vidia všetky nábory';
  select count(*) into n from mandates where id in (m1, m2) and financing_wanted; assert n = 1, 'C2 Financie vidia príznak';
  failed := false; begin perform set_financing_wanted(m2, true); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Nedostatočné oprávnenie', format('C3 Financie príznak nemenia: %s', msg);
  update mandates set financing_wanted = true where id = m2; get diagnostics n = row_count;
  assert n = 0, 'C4 Financie nezapíšu priamo';

  -- D. anon nič
  perform pg_temp.login(null, 'anon');
  failed := false; begin perform set_financing_wanted(m1, false); exception when others then failed := true; end;
  assert failed, 'D1 anon nesmie volať';

  -- E. uzavretý nábor: maklér nie, admin áno; zrušenie vymaže kto a kedy
  perform pg_temp.logout();
  update mandates set status = 'predany' where id = m1;
  perform pg_temp.login(b1);
  failed := false; begin perform set_financing_wanted(m1, false); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Uzavretý nábor mení už len admin', format('E1 uzavretý nábor: %s', msg);
  perform pg_temp.login(a1);
  perform set_financing_wanted(m1, false);
  perform set_financing_wanted(m2, true);
  perform pg_temp.logout();
  select financing_wanted, financing_wanted_by into w, wb from mandates where id = m1;
  assert not w and wb is null, 'E2 admin zruší príznak, kto a kedy sa vymaže';
  select financing_wanted into w from mandates where id = m2; assert w, 'E3 admin označí hocijaký nábor';
  raise notice 'VŠETKY TESTY 0019 PRESLI';
end $$;

rollback;
