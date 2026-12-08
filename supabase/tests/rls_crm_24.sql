-- Testy k migrácii 0026 (notifikácie). Spúšťa sa PO 0026.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0026 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000003a01', 'a1@t24'), ('00000000-0000-0000-0000-000000003b01', 'b1@t24'),
  ('00000000-0000-0000-0000-000000003b02', 'b2@t24'), ('00000000-0000-0000-0000-000000003f01', 'f1@t24');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000003f022', 'T22-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000003a01', '00000000-0000-0000-0000-00000003f022', 'admin', 'Admin T22', 'a1@t24'),
  ('00000000-0000-0000-0000-000000003b01', '00000000-0000-0000-0000-00000003f022', 'broker', 'Maklér 1', 'b1@t24'),
  ('00000000-0000-0000-0000-000000003b02', '00000000-0000-0000-0000-00000003f022', 'broker', 'Maklér 2', 'b2@t24'),
  ('00000000-0000-0000-0000-000000003f01', '00000000-0000-0000-0000-00000003f022', 'finance', 'Financie T22', 'f1@t24');

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000003a01';
  b1 constant uuid := '00000000-0000-0000-0000-000000003b01';
  b2 constant uuid := '00000000-0000-0000-0000-000000003b02';
  f1 constant uuid := '00000000-0000-0000-0000-000000003f01';
  m1 uuid; failed boolean; n int; r record; nid uuid;
begin
  update staff set active = false where role = 'admin' and id <> a1;
  perform pg_temp.login(b1);
  m1 := create_mandate_manual('byty', 'predaj', 'Klient N1', null, null, 'Hrabovo 1');

  -- A. nový dopyt z webu → admin, nie maklér
  perform pg_temp.logout(); perform set_config('request.jwt.claims', '{}', true);
  insert into leads (kind, name, gdpr_consent, gdpr_consent_text) values ('kontakt', 'Vymyslený', true, 'súhlas');
  perform pg_temp.login(a1);
  select count(*) into n from notifications where kind = 'dopyt';
  assert n = 1, format('A1 admin dostal dopyt: %s', n);
  select * into r from notifications where kind = 'dopyt';
  assert r.link = '/crm/dopyty/' and r.title not like '%Vymyslený%', 'A2 odkaz a bez mena';
  perform pg_temp.login(b1);
  select count(*) into n from notifications;
  assert n = 0, 'A3 maklér dopyt nevidí';

  -- B. krok obchodu: maklér zmení → admin; admin zmení → maklér
  perform set_deal_step(m1, 2);
  perform pg_temp.login(a1);
  select count(*) into n from notifications where kind = 'krok';
  assert n = 1, format('B1 admin vidí krok makléra: %s', n);
  perform set_deal_step(m1, 4);
  select count(*) into n from notifications where kind = 'krok';
  assert n = 1, 'B2 admin nedostane upozornenie na vlastnú zmenu';
  perform pg_temp.login(b1);
  select count(*) into n from notifications where kind = 'krok';
  assert n = 1, format('B3 maklér vidí krok od admina: %s', n);
  select * into r from notifications where kind = 'krok';
  assert r.title like '%krok 4 z 7%' and r.link = '/crm/nabory/' || m1 || '/', 'B4 text a odkaz';

  -- C. súkromie a zápis
  perform pg_temp.login(b2);
  select count(*) into n from notifications;
  assert n = 0, 'C1 cudzí maklér nevidí';
  perform pg_temp.login(f1);
  select count(*) into n from notifications;
  assert n = 0, 'C2 financie nič';
  perform pg_temp.login(b1);
  failed := false; begin insert into notifications (staff_id, kind, title) values (b1, 'krok', 'x'); exception when others then failed := true; end;
  assert failed, 'C3 priamy zápis zakázaný';
  failed := false; begin update notifications set read_at = now(); exception when others then failed := true; end;
  assert failed, 'C4 priama zmena zakázaná';
  failed := false; begin perform notify_staff(b1, 'krok', 'x', null); exception when others then failed := true; end;
  assert failed, 'C5 interná funkcia nie je volateľná';

  -- D. prečítané
  assert unread_notifications() = 1, 'D1 jedno neprečítané';
  select id into nid from notifications limit 1;
  perform pg_temp.login(b2);
  perform mark_notifications_read(nid);
  perform pg_temp.login(b1);
  assert unread_notifications() = 1, 'D2 cudzie prečítanie sa nepočíta';
  perform mark_notifications_read(nid);
  assert unread_notifications() = 0, 'D3 prečítané';
  perform pg_temp.logout(); perform set_config('request.jwt.claims', '{}', true);
  failed := false; begin perform mark_notifications_read(null); exception when others then failed := true; end;
  assert failed, 'D4 anon nie';

  -- E. staré prečítané sa mažú
  perform pg_temp.login(a1);
  perform mark_notifications_read(null);
  perform pg_temp.logout(); perform set_config('request.jwt.claims', '{}', true);
  update notifications set read_at = now() - interval '100 days' where staff_id = a1;
  perform pg_temp.login(a1);
  perform mark_notifications_read(null);
  select count(*) into n from notifications where staff_id = a1;
  assert n = 0, format('E1 staré prečítané zmazané: %s', n);

  -- F. provízia: zaúčtovanie a výplata → maklér
  perform pg_temp.logout(); perform set_config('request.jwt.claims', '{}', true);
  insert into deal_commissions (mandate_id, broker_id, closed_at, gross, gci_12m, share, broker_amount, company_amount, created_by)
    values (m1, b1, now(), 1000, 1000, 0.6, 600, 400, a1);
  perform pg_temp.login(b1);
  select count(*) into n from notifications where kind = 'provizia';
  assert n = 1, format('F1 zaúčtovaná provízia: %s', n);
  perform pg_temp.logout(); perform set_config('request.jwt.claims', '{}', true);
  update deal_commissions set status = 'vyplatena', paid_at = now() where mandate_id = m1;
  perform pg_temp.login(b1);
  select count(*) into n from notifications where kind = 'provizia';
  assert n = 2, format('F2 vyplatená provízia: %s', n);
end $$;

select 'VŠETKY TESTY 0026 PRESLI' as vysledok;
rollback;
