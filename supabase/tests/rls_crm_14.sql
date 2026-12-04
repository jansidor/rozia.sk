-- Testy k migrácii 0016 (potvrdenie uzavretého obchodu). Spúšťa sa PO 0015.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0016 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000000ea1', 'a1@t14'), ('00000000-0000-0000-0000-000000000eb1', 'b1@t14'),
  ('00000000-0000-0000-0000-000000000eb2', 'b2@t14'), ('00000000-0000-0000-0000-000000000ef1', 'f1@t14');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-0000000ee001', 'T14-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000000ea1', '00000000-0000-0000-0000-0000000ee001', 'admin', 'Admin T14', 'a1@t14'),
  ('00000000-0000-0000-0000-000000000eb1', '00000000-0000-0000-0000-0000000ee001', 'broker', 'Maklér 1', 'b1@t14'),
  ('00000000-0000-0000-0000-000000000eb2', '00000000-0000-0000-0000-0000000ee001', 'broker', 'Maklér 2', 'b2@t14'),
  ('00000000-0000-0000-0000-000000000ef1', null, 'finance', 'Financie T14', 'f1@t14');

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000000ea1';
  b1 constant uuid := '00000000-0000-0000-0000-000000000eb1';
  b2 constant uuid := '00000000-0000-0000-0000-000000000eb2';
  f1 constant uuid := '00000000-0000-0000-0000-000000000ef1';
  items constant text[] := array['a_1', 'b_7'];
  m1 uuid; failed boolean; n int; msg text; st text; ts timestamptz;
begin
  perform pg_temp.login(b1);
  m1 := create_mandate_manual('byty', 'predaj', 'Klient F', null, null, 'Klačno 3');

  -- A. podmienky uzavretia
  failed := false; begin perform close_deal(m1, items); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Obchod sa uzatvára v 7. kroku', 'A1 uzavrieť len v 7. kroku';
  perform pg_temp.login(a1);
  perform set_deal_step(m1, 7);
  perform pg_temp.login(b1);
  failed := false; begin perform close_deal(m1, items); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Najprv odškrtnite všetky doklady', 'A2 bez dokladov sa neuzavrie';
  perform set_deal_check(m1, 1, 'a_1', true);
  failed := false; begin perform close_deal(m1, items); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Najprv odškrtnite všetky doklady', 'A3 chýba jeden doklad';
  failed := false; begin perform close_deal(m1, array[]::text[]); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Neplatná položka', 'A4 prázdny zoznam dokladov';
  perform set_deal_check(m1, 7, 'b_7', true);

  -- B. cudzí maklér a financie
  perform pg_temp.login(b2);
  failed := false; begin perform close_deal(m1, items); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg in ('Nábor neexistuje', 'Nábor nie je váš'), format('B1 cudzí maklér neuzavrie: %s', msg);
  perform pg_temp.login(f1);
  failed := false; begin perform close_deal(m1, items); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Nedostatočné oprávnenie', 'B2 financie neuzavrú';

  -- C. uzavretie
  perform pg_temp.login(b1);
  ts := close_deal(m1, items);
  select status into st from mandates where id = m1;
  assert st = 'predany', 'C1 nábor je predaný';
  select count(*) into n from mandates where id = m1 and closed_at = ts;
  assert n = 1, 'C2 dátum uzavretia uložený';
  failed := false; begin perform close_deal(m1, items); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Nábor nie je aktívny', 'C3 druhé uzavretie nie';
  failed := false; begin perform set_deal_check(m1, 7, 'b_7', false); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Nábor nie je aktívny', 'C4 uzavretý obchod sa nemení';
  failed := false; begin update mandates set closed_at = null where id = m1; exception when others then failed := true; end;
  assert failed, 'C5 maklér nezmení dátum uzavretia priamo';

  -- D. vrátenie
  failed := false; begin perform reopen_deal(m1); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Nedostatočné oprávnenie', 'D1 maklér obchod znova neotvorí';
  perform pg_temp.login(a1);
  perform reopen_deal(m1);
  select status into st from mandates where id = m1;
  assert st = 'aktivny', 'D2 admin vráti obchod do aktívnych';
  select count(*) into n from mandates where id = m1 and closed_at is null and deal_step = 7;
  assert n = 1, 'D3 po vrátení bez dátumu, krok ostáva 7';
  failed := false; begin perform reopen_deal(m1); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Obchod nie je uzavretý', 'D4 otvoriť len uzavretý';
  perform pg_temp.logout();
  select count(*) into n from audit_log where entity_id = m1::text and action in ('deal.closed', 'deal.reopened');
  assert n = 2, 'D5 uzavretie aj vrátenie sú v audite';
  raise notice 'VŠETKY TESTY 0016 PRESLI';
end $$;

rollback;
