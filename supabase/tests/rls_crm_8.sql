-- Testy k migrácii 0010 (správa tímu a prepínač pridelenia). Spúšťa sa PO 0010. Beží v transakcii a vráti sa (ROLLBACK).
-- Úspech = výsledok "VŠETKY TESTY 0010 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-0000000008a1', 'a1@t8'), ('00000000-0000-0000-0000-0000000008b1', 'b1@t8'),
  ('00000000-0000-0000-0000-0000000008f1', 'f1@t8'), ('00000000-0000-0000-0000-0000000008e1', 'novy@t8');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000008c001', 'T8-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-00000008c001', 'admin', 'Admin T8', 'a1@t8'),
  ('00000000-0000-0000-0000-0000000008b1', '00000000-0000-0000-0000-00000008c001', 'broker', 'Maklér T8', 'b1@t8'),
  ('00000000-0000-0000-0000-0000000008f1', null, 'finance', 'Financie T8', 'f1@t8');
-- Ostatní admini (z iných testov alebo seedu) sa pre test poistky „posledný admin“ dočasne vypnú.
update staff set active = false where role = 'admin' and id <> '00000000-0000-0000-0000-0000000008a1';

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-0000000008a1';
  b1 constant uuid := '00000000-0000-0000-0000-0000000008b1';
  f1 constant uuid := '00000000-0000-0000-0000-0000000008f1';
  nu constant uuid := '00000000-0000-0000-0000-0000000008e1';
  br constant uuid := '00000000-0000-0000-0000-00000008c001';
  failed boolean; n int; txt text;
begin
  -- S. prepínač pridelenia
  perform pg_temp.login(null, 'anon');
  failed := false; begin perform set_assignment_mode('round_robin'); exception when others then failed := true; end;
  assert failed, 'S1 anon nezmení spôsob pridelenia';
  perform pg_temp.login(b1);
  failed := false; begin perform set_assignment_mode('round_robin'); exception when others then failed := true; end;
  assert failed, 'S2 maklér nezmení spôsob pridelenia';
  perform pg_temp.login(f1);
  failed := false; begin perform set_assignment_mode('round_robin'); exception when others then failed := true; end;
  assert failed, 'S3 financie nezmenia spôsob pridelenia';
  perform pg_temp.login(a1);
  failed := false; begin perform set_assignment_mode('vsetko'); exception when others then failed := true; end;
  assert failed, 'S4 neznámy spôsob sa odmietne';
  perform set_assignment_mode('round_robin');
  select value #>> '{}' into txt from app_settings where key = 'assignment_mode'; assert txt = 'round_robin', 'S5 admin zapne striedanie';
  perform set_assignment_mode('manual');
  select value #>> '{}' into txt from app_settings where key = 'assignment_mode'; assert txt = 'manual', 'S6 admin vráti ručné pridelenie';
  perform pg_temp.logout();
  select count(*) into n from audit_log where action = 'settings.assignment_mode' and actor = a1; assert n = 2, 'S7 zmena je v audite';

  -- T. pridanie zamestnanca
  perform pg_temp.login(b1);
  failed := false; begin perform admin_add_staff(nu, 'Nový', 'novy@t8', 'broker', br); exception when others then failed := true; end;
  assert failed, 'T1 maklér nepridá zamestnanca';
  perform pg_temp.login(a1);
  failed := false; begin perform admin_add_staff(nu, 'Nový', 'novy@t8', 'broker', null); exception when others then failed := true; end;
  assert failed, 'T2 maklér bez pobočky sa odmietne';
  failed := false; begin perform admin_add_staff(gen_random_uuid(), 'Nikto', 'x@t8', 'broker', br); exception when others then failed := true; end;
  assert failed, 'T3 účet, ktorý nie je v auth.users, sa nepridá';
  failed := false; begin perform admin_add_staff(nu, 'Nový', 'novy@t8', 'superadmin', br); exception when others then failed := true; end;
  assert failed, 'T4 neznáma rola sa odmietne';
  perform admin_add_staff(nu, '  Nový Maklér ', 'NOVY@t8', 'broker', br);
  select count(*) into n from staff where id = nu and role = 'broker' and branch_id = br and full_name = 'Nový Maklér' and email = 'novy@t8' and active;
  assert n = 1, 'T5 admin pridá makléra (meno orezané, e-mail malými)';
  failed := false; begin perform admin_add_staff(nu, 'Nový', 'novy@t8', 'broker', br); exception when others then failed := true; end;
  assert failed, 'T6 ten istý účet sa nepridá druhýkrát';

  -- U. úprava zamestnanca
  perform pg_temp.login(b1);
  failed := false; begin perform admin_set_staff(b1, 'admin', br, true, 'available'); exception when others then failed := true; end;
  assert failed, 'U1 maklér si nedá rolu admina';
  perform pg_temp.login(a1);
  perform admin_set_staff(nu, 'broker', br, true, 'away', current_date + 7);
  select count(*) into n from staff where id = nu and availability = 'away' and away_until = current_date + 7; assert n = 1, 'U2 admin nastaví neprítomnosť do dátumu';
  perform admin_set_staff(nu, 'broker', br, true, 'inactive', current_date + 7);
  select count(*) into n from staff where id = nu and availability = 'inactive' and away_until is null; assert n = 1, 'U3 neaktívny nemá dátum návratu';
  perform admin_set_staff(nu, 'broker', br, false, 'available');
  select count(*) into n from staff where id = nu and not active; assert n = 1, 'U4 admin deaktivuje účet';
  failed := false; begin perform admin_set_staff(b1, 'broker', null, true, 'available'); exception when others then failed := true; end;
  assert failed, 'U5 maklér bez pobočky sa odmietne';
  failed := false; begin perform admin_set_staff(b1, 'broker', br, true, 'dovolenka'); exception when others then failed := true; end;
  assert failed, 'U6 neznámy stav dostupnosti sa odmietne';
  failed := false; begin perform admin_set_staff(a1, 'broker', br, true, 'available'); exception when others then failed := true; end;
  assert failed, 'U7 admin si nezníži rolu';
  failed := false; begin perform admin_set_staff(a1, 'admin', br, false, 'available'); exception when others then failed := true; end;
  assert failed, 'U8 admin si nevypne účet';
  perform admin_set_staff(b1, 'admin', br, true, 'available');
  perform pg_temp.login(b1);
  failed := false; begin perform admin_set_staff(a1, 'broker', br, true, 'available'); exception when others then failed := true; end;
  assert not failed, 'U9 druhý admin smie znížiť prvého, keď ostane aspoň jeden';
  failed := false; begin perform admin_set_staff(b1, 'broker', br, true, 'available'); exception when others then failed := true; end;
  assert failed, 'U10 posledný aktívny admin sa nezníži (sám sebe)';
  perform pg_temp.logout();
  select count(*) into n from audit_log where action = 'staff.update' and entity_id = nu::text; assert n = 3, 'U11 každá úprava je v audite';
  select count(*) into n from audit_log where action = 'staff.add' and entity_id = nu::text; assert n = 1, 'U12 pridanie je v audite';

  raise notice 'VŠETKY TESTY 0010 PRESLI';
end $$;

rollback;

select 'VŠETKY TESTY 0010 PRESLI' as vysledok;
