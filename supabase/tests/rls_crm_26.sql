-- Testy k migrácii 0029 (Dokumentácia, rola Právnik). Spúšťa sa PO 0029.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0029 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000004a01', 'a@t26'), ('00000000-0000-0000-0000-000000004b01', 'b1@t26'),
  ('00000000-0000-0000-0000-000000004b02', 'b2@t26'), ('00000000-0000-0000-0000-000000004f01', 'f@t26'),
  ('00000000-0000-0000-0000-000000004c01', 'l1@t26'), ('00000000-0000-0000-0000-000000004c02', 'l2@t26');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000004f022', 'T26-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000004a01', '00000000-0000-0000-0000-00000004f022', 'admin', 'Admin T26', 'a@t26'),
  ('00000000-0000-0000-0000-000000004b01', '00000000-0000-0000-0000-00000004f022', 'broker', 'Maklér 1', 'b1@t26'),
  ('00000000-0000-0000-0000-000000004b02', '00000000-0000-0000-0000-00000004f022', 'broker', 'Maklér 2', 'b2@t26'),
  ('00000000-0000-0000-0000-000000004f01', '00000000-0000-0000-0000-00000004f022', 'finance', 'Financie T26', 'f@t26'),
  ('00000000-0000-0000-0000-000000004c01', null, 'lawyer', 'Právnik 1', 'l1@t26'),
  ('00000000-0000-0000-0000-000000004c02', null, 'lawyer', 'Právnik 2', 'l2@t26');

do $$
declare
  a constant uuid := '00000000-0000-0000-0000-000000004a01';
  b1 constant uuid := '00000000-0000-0000-0000-000000004b01';
  b2 constant uuid := '00000000-0000-0000-0000-000000004b02';
  f constant uuid := '00000000-0000-0000-0000-000000004f01';
  l1 constant uuid := '00000000-0000-0000-0000-000000004c01';
  l2 constant uuid := '00000000-0000-0000-0000-000000004c02';
  br constant uuid := '00000000-0000-0000-0000-00000004f022';
  c1 uuid; m1 uuid; m2 uuid; r1 uuid; fid uuid; f2 uuid; fl uuid; n int; failed boolean; t record; txt text; p text;
  pdf constant text := 'application/pdf';
  docx constant text := 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
begin
  insert into clients (owner_id, branch_id, full_name, source) values (b1, br, 'T26 Klient', 'manual') returning id into c1;
  insert into mandates (client_id, broker_id, branch_id, title, address, asking_price, commission_pct)
    values (c1, b1, br, 'T26 Byt A', 'Hlavná 1', 100000, 3) returning id into m1;
  insert into mandates (client_id, broker_id, branch_id, title) values (c1, b2, br, 'T26 Byt B') returning id into m2;

  -- A. rola
  perform pg_temp.login(l1);
  assert app_role() = 'lawyer' and app_is_lawyer(), 'A1 rola právnik';
  assert not app_is_admin() and not app_is_finance(), 'A2 právnik nie je admin ani financie';

  -- B. právnik nevidí nič z CRM (všeobecne: každá tabuľka v public okrem povolených)
  for t in select c.relname from pg_class c join pg_namespace s on s.oid = c.relnamespace
            where s.nspname = 'public' and c.relkind = 'r'
              and c.relname not in ('staff', 'notifications', 'legal_requests', 'mandate_files', 'price_stats', 'locality_info') loop
    perform pg_temp.login(l1);
    begin
      execute format('select count(*) from public.%I', t.relname) into n;
    exception when insufficient_privilege then n := 0; end;
    assert n = 0, format('B1 právnik vidí tabuľku %s (%s riadkov)', t.relname, n);
  end loop;
  perform pg_temp.login(l1);
  select count(*) into n from staff; assert n = 1, 'B2 právnik vidí len vlastný záznam zamestnanca';
  failed := false; begin perform contract_broker(); exception when others then failed := true; end;
  select count(*) into n from contract_broker(); assert n = 0, 'B3 právnik nedostane vystavovateľa';
  failed := false; begin perform list_colleagues(); exception when others then failed := true; end;
  assert failed, 'B4 právnik nevidí kolegov';
  failed := false; begin perform documents_overview(); exception when others then failed := true; end;
  assert failed, 'B5 právnik nevidí prehľad dokladov';
  failed := false; begin perform save_worksheet(m1, 'byty', '{}'::jsonb); exception when others then failed := true; end;
  assert failed, 'B6 právnik nezapíše pracovný list';
  failed := false; begin perform set_mandate_document(m1, 'x', 'prijaty', null); exception when others then failed := true; end;
  assert failed, 'B7 právnik nemení doklady';

  -- C. nahratie súborov a odoslanie právnikovi
  perform pg_temp.login(b1);
  failed := false; begin perform send_to_legal(m1, 'kupna', 'bez podkladov'); exception when others then failed := true; end;
  assert failed, 'C1 bez podkladu sa žiadosť neodošle';
  fid := register_mandate_file(m1, 'lv', m1 || '/' || gen_random_uuid() || '.pdf', 'lv.pdf', pdf, 1000, 'výpis');
  assert fid is not null, 'C2 maklér nahrá podklad';
  failed := false; begin perform register_mandate_file(m2, 'lv', m2 || '/' || gen_random_uuid() || '.pdf', 'x.pdf', pdf, 1000); exception when others then failed := true; end;
  assert failed, 'C3 maklér nenahrá do cudzieho náboru';
  failed := false; begin perform register_mandate_file(m1, 'lv', m1 || '/' || gen_random_uuid() || '.exe', 'x.exe', 'application/x-msdownload', 1000); exception when others then failed := true; end;
  assert failed, 'C4 nepodporovaný typ súboru';
  failed := false; begin perform register_mandate_file(m1, 'lv', m1 || '/' || gen_random_uuid() || '.pdf', 'x.pdf', pdf, 20971521); exception when others then failed := true; end;
  assert failed, 'C5 príliš veľký súbor (nad 20 MB)';
  failed := false; begin perform register_mandate_file(m1, 'lv', m2 || '/' || gen_random_uuid() || '.pdf', 'x.pdf', pdf, 100); exception when others then failed := true; end;
  assert failed, 'C6 cesta musí patriť do náboru';
  failed := false; begin perform register_mandate_file(m1, 'lv', m1 || '/' || gen_random_uuid() || '.docx', 'x.docx', pdf, 100); exception when others then failed := true; end;
  assert failed, 'C7 prípona sa musí zhodovať s typom';
  failed := false; begin perform register_mandate_file(m1, 'podklad', m1 || '/' || gen_random_uuid() || '.pdf', 'x.pdf', pdf, 100, 'RČ 800101/1234'); exception when others then failed := true; end;
  assert failed, 'C8 rodné číslo v poznámke';
  failed := false; begin perform register_mandate_file(m1, 'navrh_zmluvy', m1 || '/' || gen_random_uuid() || '.docx', 'z.docx', docx, 100); exception when others then failed := true; end;
  assert failed, 'C9 návrh zmluvy nenahráva maklér';
  select count(*) into n from mandate_files; assert n = 1, 'C10 maklér vidí svoje súbory';
  perform pg_temp.login(b2);
  select count(*) into n from mandate_files; assert n = 0, 'C11 cudzí maklér nevidí súbory';
  perform pg_temp.login(f);
  select count(*) into n from mandate_files; assert n = 0, 'C12 financie nevidia súbory';
  failed := false; begin perform open_mandate_file(fid); exception when others then failed := true; end;
  assert failed, 'C13 financie neotvoria súbor';

  -- D. právnik pred žiadosťou nevidí nič, po odoslaní len ten nábor
  perform pg_temp.login(l1);
  select count(*) into n from mandate_files; assert n = 0, 'D1 právnik pred žiadosťou nevidí súbory';
  failed := false; begin perform open_mandate_file(fid); exception when others then failed := true; end;
  assert failed, 'D2 právnik neotvorí súbor bez žiadosti';
  perform pg_temp.login(b2);
  failed := false; begin perform send_to_legal(m1, 'kupna', null); exception when others then failed := true; end;
  assert failed, 'D3 cudzí maklér neodošle cudzí nábor';
  perform pg_temp.login(b1);
  r1 := send_to_legal(m1, 'kupna', 'Kúpna zmluva, kupujúci platí hotovo');
  failed := false; begin perform send_to_legal(m1, 'kupna', null); exception when others then failed := true; end;
  assert failed, 'D4 druhá otvorená žiadosť rovnakého druhu nie';
  perform pg_temp.login(l1);
  select count(*) into n from legal_requests; assert n = 1, 'D5 právnik vidí žiadosť';
  select count(*) into n from mandate_files; assert n = 1, 'D6 právnik vidí súbory odoslaného náboru';
  select count(*) into n from legal_inbox(); assert n = 1, 'D7 schránka právnika';
  select count(*) into n from legal_detail(r1) where client_name = 'T26 Klient' and asking_price = 100000; assert n = 1, 'D8 detail pre zmluvu';
  select count(*) into n from mandates; assert n = 0, 'D9 tabuľku mandates právnik stále nevidí';
  select count(*) into n from clients; assert n = 0, 'D10 klientov právnik nevidí';
  select count(*) into n from notifications where staff_id = l1 and kind = 'pravnik'; assert n = 1, 'D11 notifikácia právnikovi';
  select count(*) into n from notifications where staff_id = l2 and kind = 'pravnik'; assert n = 0, 'D12 cudziu notifikáciu nevidí';
  perform open_mandate_file(fid);
  perform pg_temp.logout();
  select count(*) into n from audit_log where action = 'mandate_file.downloaded'; assert n = 1, 'D13 audit stiahnutia';

  -- E. priebeh žiadosti
  perform pg_temp.login(l1);
  failed := false; begin perform register_mandate_file(m1, 'navrh_zmluvy', m1 || '/' || gen_random_uuid() || '.docx', 'z.docx', docx, 100); exception when others then failed := true; end;
  assert failed, 'E1 pred prevzatím právnik nenahrá';
  failed := false; begin perform legal_step(r1, 'complete', null); exception when others then failed := true; end;
  assert failed, 'E2 nedá sa dokončiť neprevzatá';
  perform legal_step(r1, 'take');
  perform pg_temp.login(l2);
  failed := false; begin perform legal_step(r1, 'return', 'iný právnik'); exception when others then failed := true; end;
  assert failed, 'E3 iný právnik nevráti cudzie prevzatie';
  perform pg_temp.login(b1);
  failed := false; begin perform delete_mandate_file(fid); exception when others then failed := true; end;
  assert failed, 'E4 maklér nemaže počas spracovania';
  failed := false; begin perform legal_step(r1, 'cancel'); exception when others then failed := true; end;
  assert failed, 'E5 maklér neruší prevzatú žiadosť';
  perform pg_temp.login(l1);
  failed := false; begin perform legal_step(r1, 'complete', null); exception when others then failed := true; end;
  assert failed, 'E6 bez návrhu sa dokončiť nedá';
  failed := false; begin perform legal_step(r1, 'return', null); exception when others then failed := true; end;
  assert failed, 'E7 vrátenie vyžaduje dôvod';
  failed := false; begin perform delete_mandate_file(fid); exception when others then failed := true; end;
  assert failed, 'E8 právnik nezmaže cudzí súbor';
  perform legal_step(r1, 'return', 'Chýba plnomocenstvo');
  perform pg_temp.login(b1);
  select count(*) into n from notifications where staff_id = b1 and kind = 'pravnik'; assert n = 1, 'E9 maklér dostal upozornenie';
  perform register_mandate_file(m1, 'plnomocenstvo', m1 || '/' || gen_random_uuid() || '.pdf', 'pln.pdf', pdf, 500);
  perform legal_step(r1, 'resubmit', 'Doplnené');
  perform pg_temp.login(l1);
  perform legal_step(r1, 'take');
  fl := register_mandate_file(m1, 'navrh_zmluvy', m1 || '/' || gen_random_uuid() || '.docx', 'zmluva.docx', docx, 800);
  perform legal_step(r1, 'complete', 'Hotovo');
  perform pg_temp.login(b1);
  select count(*) into n from legal_requests where status = 'vypracovane'; assert n = 1, 'E10 vypracované';
  select count(*) into n from mandate_files where kind = 'navrh_zmluvy'; assert n = 1, 'E11 maklér vidí návrh zmluvy';
  failed := false; begin perform delete_mandate_file(fl); exception when others then failed := true; end;
  assert failed, 'E12 maklér nezmaže návrh právnika';
  p := delete_mandate_file(fid);
  assert p is not null, 'E13 maklér zmaže vlastný súbor po vypracovaní';

  -- F. fronta na zmazanie objektov a audit
  perform pg_temp.logout();
  select count(*) into n from file_purge_queue where path = p; assert n = 1, 'F1 súbor je vo fronte na zmazanie';
  select count(*) into n from audit_log where action in ('mandate_file.uploaded', 'legal.sent', 'legal.take', 'legal.return', 'legal.complete', 'legal.resubmit', 'mandate_file.deleted');
  assert n >= 9, format('F2 audit: %s', n);
  perform pg_temp.login(b1);
  failed := false; begin perform take_file_purge_batch(10); exception when others then failed := true; end;
  assert failed, 'F3 maklér nevolá frontu';
  failed := false; begin perform pg_temp.logout(); perform audit('x', 'y', '1'); exception when others then failed := true; end;

  -- G. archív zmaže súbory a zruší žiadosť
  perform pg_temp.login(a);
  perform register_mandate_file(m1, 'ine', m1 || '/' || gen_random_uuid() || '.png', 'a.png', 'image/png', 100);
  perform pg_temp.logout();
  update mandates set status = 'nedohodnuty', archived_at = now() where id = m1;
  select count(*) into n from mandate_files where mandate_id = m1; assert n = 0, 'G1 archív zmaže súbory';
  perform pg_temp.login(l1);
  select count(*) into n from legal_inbox(); assert n = 0, 'G2 archivovaný nábor zmizne právnikovi';

  -- I. limit hlasových prepisov
  perform pg_temp.login(b2);
  perform voice_quota(m2);
  failed := false; begin perform voice_quota(m1); exception when others then failed := true; end;
  assert failed, 'I1 maklér nepoužije hlas na cudzom nábore';
  for n in 2..30 loop perform voice_quota(m2); end loop;
  failed := false; begin perform voice_quota(m2); exception when others then failed := true; end;
  assert failed, 'I2 denný limit 30';
  perform pg_temp.login(l1);
  failed := false; begin perform voice_quota(m2); exception when others then failed := true; end;
  assert failed, 'I3 právnik hlas nepoužije';

  perform pg_temp.login(b1);
  perform voice_quota_new();
  perform pg_temp.login(l1);
  failed := false; begin perform voice_quota_new(); exception when others then failed := true; end;
  assert failed, 'I4 právnik nepoužije hlas pri novom nábore';
  perform pg_temp.login(b2);
  failed := false; begin perform voice_quota_new(); exception when others then failed := true; end;
  assert failed, 'I5 limit je spoločný (b2 už vyčerpal 30)';

  -- H. admin pridá právnika a rola sa dá zmeniť
  perform pg_temp.login(a);
  perform pg_temp.logout();
  insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000004c09', 'l9@t26');
  perform pg_temp.login(a);
  perform admin_add_staff('00000000-0000-0000-0000-000000004c09', 'Právnik 9', 'l9@t26', 'lawyer', null);
  select count(*) into n from staff where role = 'lawyer' and full_name = 'Právnik 9'; assert n = 1, 'H1 admin pridá právnika bez pobočky';
  failed := false; begin perform admin_add_staff('00000000-0000-0000-0000-000000004c09', 'X', 'x@t26', 'superadmin', null); exception when others then failed := true; end;
  assert failed, 'H2 neznáma rola';
end $$;

select 'VŠETKY TESTY 0029 PRESLI' as vysledok;
rollback;
