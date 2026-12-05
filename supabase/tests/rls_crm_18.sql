-- Testy k migrácii 0020 (zoznam povolených polí LV, limit formulárov webu). Spúšťa sa PO 0020.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0020 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;
create function pg_temp.logout() returns void language plpgsql as $$
begin reset role; perform set_config('request.jwt.claims', '', true); end $$;

insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000020b01', 'b1@t20');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-0000000200a1', 'T20-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000020b01', '00000000-0000-0000-0000-0000000200a1', 'broker', 'Maklér T20', 'b1@t20');

do $$
declare
  b1 constant uuid := '00000000-0000-0000-0000-000000020b01';
  lv constant jsonb := '{"lvNo":"2471","district":"Ružomberok","municipality":"LIPTOVSKÁ TEPLÁ","cadastralArea":"Liptovská Teplá",'
    '"parcels":[{"register":"C","number":"1234/5","areaM2":512,"kind":"Zastavaná plocha a nádvorie"}],'
    '"buildings":[{"supisne":"123","parcel":"1234/5","description":"Rodinný dom"}],'
    '"units":[{"entrance":"1","floor":"2","number":"7","commonShare":"6852/1000000"}]}';
  m1 uuid; failed boolean; n int; msg text; ok boolean; k constant text := repeat('ab', 32);
begin
  perform pg_temp.login(b1);
  m1 := create_mandate_manual('byty', 'predaj', 'Klient T20', null, null, 'Klačno 3');

  -- A. LV: povolené polia prejdú, cudzie nie
  perform save_mandate_lv(m1, lv);
  select count(*) into n from mandate_lv where mandate_id = m1; assert n = 1, 'A1 platné LV sa uloží';
  failed := false; begin perform save_mandate_lv(m1, lv || '{"vlastnici":[{"meno":"X"}]}'); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Neplatné údaje z LV', 'A2 neznáme pole na najvyššej úrovni';
  failed := false; begin perform save_mandate_lv(m1, jsonb_set(lv, '{parcels,0,owner}', '"Ján Vymyslený"')); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Neplatné údaje z LV', 'A3 neznáme pole v parcele';
  failed := false; begin perform save_mandate_lv(m1, jsonb_set(lv, '{units,0,floor}', '{"x":1}')); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Neplatné údaje z LV', 'A4 vnorený objekt v hodnote';
  failed := false; begin perform save_mandate_lv(m1, jsonb_set(lv, '{buildings,0,description}', '"Dom, vlastník 856215/1234"')); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Neplatné údaje z LV', 'A5 rodné číslo (žena) v texte';
  failed := false; begin perform save_mandate_lv(m1, jsonb_set(lv, '{lvNo}', '"750101 / 123"')); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Neplatné údaje z LV', 'A6 rodné číslo s medzerami';
  failed := false; begin perform save_mandate_lv(m1, jsonb_set(lv, '{parcels}', '[1]')); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Neplatné údaje z LV', 'A7 parcela musí byť objekt';
  perform save_mandate_lv(m1, jsonb_set(lv, '{parcels,0,number}', '"123456/12"'));
  perform save_mandate_lv(m1, '{"lvNo":null,"parcels":[],"buildings":[],"units":[]}');

  -- B. limit formulárov: len server
  failed := false; begin perform form_throttle_hit(k); exception when others then failed := true; end;
  assert failed, 'B1 prihlásený používateľ nesmie volať limit';
  failed := false; begin perform count(*) from form_throttle; exception when others then failed := true; end;
  assert failed, 'B2 tabuľka limitu nie je čitateľná';
  perform pg_temp.login(null, 'anon');
  failed := false; begin perform form_throttle_hit(k); exception when others then failed := true; end;
  assert failed, 'B3 anon nesmie volať limit';

  perform pg_temp.login(null, 'service_role');
  for i in 1..3 loop ok := form_throttle_hit(k, 3, 10); assert ok, format('B4 odoslanie %s v limite', i); end loop;
  ok := form_throttle_hit(k, 3, 10); assert not ok, 'B5 štvrté za 10 minút nad limit';
  select count(*) into n from form_throttle where key_hash = k; assert n = 3, 'B6 odoslanie nad limit sa nezaznamená';
  ok := form_throttle_hit(repeat('cd', 32), 3, 10); assert ok, 'B7 iný kľúč má vlastný limit';
  failed := false; begin perform form_throttle_hit('203.0.113.7'); exception when others then failed := true; msg := sqlerrm; end;
  assert failed and msg = 'Neplatný kľúč', 'B8 kľúč musí byť HMAC, nie IP';
  perform pg_temp.logout();
  update form_throttle set at = now() - interval '2 days' where key_hash = k;
  perform pg_temp.login(null, 'service_role');
  ok := form_throttle_hit(k, 3, 10); assert ok, 'B9 po dni sa limit uvoľní';
  select count(*) into n from form_throttle where key_hash = k; assert n = 1, 'B10 staré záznamy sa zmažú';
  raise notice 'VŠETKY TESTY 0020 PRESLI';
end $$;

rollback;
