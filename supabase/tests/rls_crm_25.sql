-- Testy k migrácii 0027 (modul Klienti). Spúšťa sa PO 0027.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0027 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000003a01', 'a1@t25'), ('00000000-0000-0000-0000-000000003b01', 'b1@t25'),
  ('00000000-0000-0000-0000-000000003b02', 'b2@t25'), ('00000000-0000-0000-0000-000000003f01', 'f1@t25');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000003f022', 'T22-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000003a01', '00000000-0000-0000-0000-00000003f022', 'admin', 'Admin T22', 'a1@t25'),
  ('00000000-0000-0000-0000-000000003b01', '00000000-0000-0000-0000-00000003f022', 'broker', 'Maklér 1', 'b1@t25'),
  ('00000000-0000-0000-0000-000000003b02', '00000000-0000-0000-0000-00000003f022', 'broker', 'Maklér 2', 'b2@t25'),
  ('00000000-0000-0000-0000-000000003f01', '00000000-0000-0000-0000-00000003f022', 'finance', 'Financie T22', 'f1@t25');

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000003a01';
  b1 constant uuid := '00000000-0000-0000-0000-000000003b01';
  b2 constant uuid := '00000000-0000-0000-0000-000000003b02';
  f1 constant uuid := '00000000-0000-0000-0000-000000003f01';
  br constant uuid := '00000000-0000-0000-0000-00000003f022';
  c1 uuid; c2 uuid; c3 uuid; c4 uuid; n1 uuid; n2 uuid; failed boolean; n int; r record;
begin
  insert into clients (owner_id, branch_id, full_name, source) values (b1, br, 'T25 Klient Jedna', 'manual') returning id into c1;
  insert into clients (owner_id, branch_id, full_name, source) values (b2, br, 'T25 Klient Dva', 'manual') returning id into c2;
  insert into clients (owner_id, branch_id, full_name, source) values (null, null, 'T25 Nepridelený', 'najbyvanie-import') returning id into c3;
  insert into clients (owner_id, branch_id, full_name, source, anonymized_at) values (null, null, 'T25 Anonym', 'manual', now()) returning id into c4;

  -- A. viditeľnosť klientov
  perform pg_temp.login(b1);
  select count(*) into n from clients where full_name like 'T25%';
  assert n = 1, format('A1 maklér vidí len svojho: %s', n);
  perform pg_temp.login(a1);
  select count(*) into n from clients where full_name like 'T25%';
  assert n = 4, format('A2 admin vidí všetkých: %s', n);
  select count(*) into n from clients where owner_id is null and anonymized_at is null and full_name like 'T25%';
  assert n = 1, 'A3 jeden nepridelený';

  -- B. poznámky
  perform pg_temp.login(b1);
  n1 := add_client_note(c1, 'Volal som, chce predávať na jar');
  assert n1 is not null, 'B1 poznámka uložená';
  failed := false; begin perform add_client_note(c2, 'cudzí'); exception when others then failed := true; end;
  assert failed, 'B2 cudzí klient nie';
  failed := false; begin perform add_client_note(c3, 'nepridelený'); exception when others then failed := true; end;
  assert failed, 'B3 nepridelený klient nie (maklér)';
  failed := false; begin perform add_client_note(c1, 'RČ 800101/1234'); exception when others then failed := true; end;
  assert failed, 'B4 rodné číslo odmietnuté';
  failed := false; begin perform add_client_note(c1, '   '); exception when others then failed := true; end;
  assert failed, 'B5 prázdna poznámka';
  failed := false; begin perform add_client_note(c1, repeat('x', 1001)); exception when others then failed := true; end;
  assert failed, 'B6 príliš dlhá';
  failed := false; begin insert into client_notes (client_id, body) values (c1, 'x'); exception when others then failed := true; end;
  assert failed, 'B7 priamy zápis zakázaný';
  perform pg_temp.login(a1);
  n2 := add_client_note(c3, 'Admin: nepridelený klient z importu');
  failed := false; begin perform add_client_note(c4, 'anonym'); exception when others then failed := true; end;
  assert failed, 'B8 anonymizovaný nie';
  perform pg_temp.login(f1);
  failed := false; begin perform add_client_note(c1, 'financie'); exception when others then failed := true; end;
  assert failed, 'B9 Financie nie';
  select count(*) into n from client_notes;
  assert n = 0, 'B10 Financie poznámky nevidia';
  perform pg_temp.logout(); perform set_config('request.jwt.claims', '{}', true);
  failed := false; begin perform add_client_note(c1, 'anon'); exception when others then failed := true; end;
  assert failed, 'B11 anon nie';

  -- C. poznámky vidí len ten, kto vidí klienta
  perform pg_temp.login(b2);
  select count(*) into n from client_notes;
  assert n = 0, 'C1 cudzí maklér nevidí';
  perform pg_temp.login(b1);
  select count(*) into n from client_notes;
  assert n = 1, 'C2 maklér vidí svoju';
  perform pg_temp.login(a1);
  select count(*) into n from client_notes;
  assert n = 2, 'C3 admin vidí všetky';

  -- D. mazanie poznámok
  perform pg_temp.login(b2);
  failed := false; begin perform delete_client_note(n1); exception when others then failed := true; end;
  assert failed, 'D1 cudzia poznámka sa nezmaže';
  perform pg_temp.login(b1);
  perform delete_client_note(n1);
  assert not exists (select 1 from client_notes where id = n1), 'D2 vlastná zmazaná';
  perform pg_temp.login(a1);
  perform delete_client_note(n2);
  select count(*) into n from client_notes;
  assert n = 0, 'D3 admin zmazal cudziu';

  -- E. pridelenie klienta
  perform pg_temp.login(b1);
  failed := false; begin perform assign_client(c3, b1); exception when others then failed := true; end;
  assert failed, 'E1 maklér neprideľuje';
  perform pg_temp.login(a1);
  failed := false; begin perform assign_client(c3, f1); exception when others then failed := true; end;
  assert failed, 'E2 Financie nie sú majiteľ';
  failed := false; begin perform assign_client(c4, b2); exception when others then failed := true; end;
  assert failed, 'E3 anonymizovaný nie';
  failed := false; begin perform assign_client(c3, null); exception when others then failed := true; end;
  assert failed, 'E4 bez makléra nie';
  perform assign_client(c3, b2);
  select owner_id, branch_id into r from clients where id = c3;
  assert r.owner_id = b2 and r.branch_id = br, 'E5 majiteľ a pobočka podľa makléra';
  perform pg_temp.login(b2);
  select count(*) into n from clients where full_name like 'T25%';
  assert n = 2, format('E6 maklér vidí aj pridelenú: %s', n);
  perform pg_temp.login(b1);
  select count(*) into n from clients where id = c3;
  assert n = 0, 'E7 pôvodný maklér nevidí cudzieho';

  -- F. audit
  perform pg_temp.login(a1);
  select count(*) into n from audit_log where action in ('client.note_add', 'client.note_delete', 'client.assigned');
  assert n >= 5, format('F1 audit: %s', n);
end $$;

select 'VŠETKY TESTY 0027 PRESLI' as vysledok;
rollback;
