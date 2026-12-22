-- Testy k migrácii 0062 (šifrovanie dokumentov: údaje o šifrovaní súboru). Spúšťa sa PO 0062.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = "VŠETKY TESTY 0062 PRESLI". Dáta sú vymyslené.
begin;

create function pg_temp.login(p_uid uuid, p_role text default 'authenticated') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  execute format('set local role %I', p_role);
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000007b01', 'b1@t47'), ('00000000-0000-0000-0000-000000007a01', 'a@t47');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000007f022', 'T47-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000007b01', '00000000-0000-0000-0000-00000007f022', 'broker', 'Maklér 1', 'b1@t47'),
  ('00000000-0000-0000-0000-000000007a01', '00000000-0000-0000-0000-00000007f022', 'admin', 'Admin T47', 'a@t47');

do $$
declare
  b1 constant uuid := '00000000-0000-0000-0000-000000007b01';
  a constant uuid := '00000000-0000-0000-0000-000000007a01';
  br constant uuid := '00000000-0000-0000-0000-00000007f022';
  c1 uuid; m1 uuid; f_enc uuid; f_plain uuid; n int; failed boolean; r record; ok boolean;
  pdf constant text := 'application/pdf';
  dek constant text := repeat('A', 80);
  iv constant text := repeat('B', 16);
  p1 text; p2 text;
begin
  insert into clients (owner_id, branch_id, full_name, source) values (b1, br, 'T47 Klient', 'manual') returning id into c1;
  insert into mandates (client_id, broker_id, branch_id, title) values (c1, b1, br, 'T47 Byt') returning id into m1;
  p1 := m1 || '/' || gen_random_uuid() || '.pdf';
  p2 := m1 || '/' || gen_random_uuid() || '.pdf';

  perform pg_temp.login(b1);
  f_enc := register_mandate_file(m1, 'lv', p1, 'lv.pdf', pdf, 1000, null, 'k1', dek, iv);
  f_plain := register_mandate_file(m1, 'podklad', p2, 'p.pdf', pdf, 1000);
  assert f_enc is not null and f_plain is not null, 'A1 súbor so šifrovaním aj bez neho';

  -- A. neúplné alebo chybné údaje o šifrovaní
  failed := false; begin perform register_mandate_file(m1, 'lv', m1 || '/' || gen_random_uuid() || '.pdf', 'x.pdf', pdf, 100, null, 'k1', null, null); exception when others then failed := true; end;
  assert failed, 'A2 neúplné údaje o šifrovaní';
  failed := false; begin perform register_mandate_file(m1, 'lv', m1 || '/' || gen_random_uuid() || '.pdf', 'x.pdf', pdf, 100, null, 'k 1', dek, iv); exception when others then failed := true; end;
  assert failed, 'A3 chybné id kľúča';
  failed := false; begin perform register_mandate_file(m1, 'lv', m1 || '/' || gen_random_uuid() || '.pdf', 'x.pdf', pdf, 100, null, 'k1', 'krátke', iv); exception when others then failed := true; end;
  assert failed, 'A4 chybný zabalený kľúč';

  -- B. stiahnutie vráti údaje o šifrovaní (a nič pre nezašifrovaný súbor)
  select * into r from open_mandate_file(f_enc);
  assert r.enc_key_id = 'k1' and r.enc_wrapped_dek = dek and r.enc_iv = iv and r.mime = pdf and r.storage_path = p1, 'B1 údaje o šifrovaní pri stiahnutí';
  select * into r from open_mandate_file(f_plain);
  assert r.enc_key_id is null and r.enc_wrapped_dek is null and r.enc_iv is null, 'B2 starý súbor je bez šifrovania';

  -- C. stĺpce šifrovania nejde meniť priamo ani cez funkciu zvonka
  failed := false; begin update mandate_files set enc_key_id = null where id = f_enc; exception when others then failed := true; end;
  assert failed, 'C1 prihlásený nemení stĺpce šifrovania';
  failed := false; begin perform rewrap_mandate_file(f_enc, 'k1', 'k2', dek); exception when others then failed := true; end;
  assert failed, 'C2 prihlásený maklér nevolá prebalenie';
  perform pg_temp.login(a);
  failed := false; begin perform rewrap_mandate_file(f_enc, 'k1', 'k2', dek); exception when others then failed := true; end;
  assert failed, 'C3 ani admin nevolá prebalenie (len servisný kľúč)';

  -- D. prebalenie servisným kľúčom
  perform pg_temp.login(a, 'service_role');
  ok := rewrap_mandate_file(f_enc, 'k1', 'k2', repeat('C', 80));
  assert ok, 'D1 prebalenie prejde';
  ok := rewrap_mandate_file(f_enc, 'k1', 'k3', repeat('D', 80));
  assert not ok, 'D2 súbor už nepoužíva pôvodný kľúč, nič sa nezmení';
  failed := false; begin perform rewrap_mandate_file(f_enc, 'k2', 'k3', 'zle'); exception when others then failed := true; end;
  assert failed, 'D3 chybný zabalený kľúč';
  perform pg_temp.login(b1);
  select * into r from open_mandate_file(f_enc);
  assert r.enc_key_id = 'k2' and r.enc_wrapped_dek = repeat('C', 80) and r.enc_iv = iv, 'D4 nové údaje, IV ostáva';
  reset role; perform set_config('request.jwt.claims', '', true);
  select count(*) into n from audit_log where action = 'mandate_file.rewrapped'; assert n = 1, 'D5 audit prebalenia';
end $$;

select 'VŠETKY TESTY 0062 PRESLI' as vysledok;
rollback;
