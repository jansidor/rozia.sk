-- Testy k migrácii 0090 (provízia po faktúre, prepočet pôvodného makléra). Spúšťa sa PO 0090.
-- Beží v transakcii a vráti sa (ROLLBACK). Úspech = výsledok "VŠETKY TESTY 0090 PRESLI". Dáta sú vymyslené.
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
  ('00000000-0000-0000-0000-000000009a01', 'a1@t90'), ('00000000-0000-0000-0000-000000009b01', 'b1@t90'), ('00000000-0000-0000-0000-000000009b02', 'b2@t90');
insert into branches (id, name, city) values ('00000000-0000-0000-0000-00000009f090', 'T90-Ružomberok', 'Ružomberok');
insert into staff (id, branch_id, role, full_name, email) values
  ('00000000-0000-0000-0000-000000009a01', '00000000-0000-0000-0000-00000009f090', 'admin', 'Admin T90', 'a1@t90'),
  ('00000000-0000-0000-0000-000000009b01', '00000000-0000-0000-0000-00000009f090', 'broker', 'Maklér 1', 'b1@t90'),
  ('00000000-0000-0000-0000-000000009b02', '00000000-0000-0000-0000-00000009f090', 'broker', 'Maklér 2', 'b2@t90');

create function pg_temp.close(p_admin uuid, p_broker uuid, p_mandate uuid) returns void language plpgsql as $$
begin
  perform pg_temp.login(p_admin);
  perform set_deal_step(p_mandate, 7);
  perform pg_temp.login(p_broker);
  perform set_deal_check(p_mandate, 7, 'k_7', true);
  perform close_deal(p_mandate, array['k_7']);
  perform pg_temp.logout();
end $$;

do $$
declare
  a1 constant uuid := '00000000-0000-0000-0000-000000009a01';
  b1 constant uuid := '00000000-0000-0000-0000-000000009b01';
  b2 constant uuid := '00000000-0000-0000-0000-000000009b02';
  m1 uuid; m2 uuid; e1 uuid; i1 uuid; r1 uuid; cn uuid; failed boolean; c deal_commissions; g_before numeric;
begin
  perform pg_temp.login(b1);
  m1 := create_mandate_manual('byty', 'predaj', 'Klient T90a', null, null, 'Hrabovo 1');
  m2 := create_mandate_manual('byty', 'predaj', 'Klient T90b', null, null, 'Hrabovo 2');
  perform pg_temp.logout();
  update clients set address = 'Hrabovo 1, 034 01 Ružomberok' where id = (select client_id from mandates where id = m1);
  perform pg_temp.close(a1, b1, m1);
  perform pg_temp.close(a1, b1, m2);
  -- obchody v rôznych dňoch (v jednej transakcii majú rovnaký now())
  update mandates set closed_at = now() - interval '30 days' where id = m1;
  update mandates set closed_at = now() - interval '10 days' where id = m2;
  perform pg_temp.login(a1);
  perform record_commission(m1, 100000, 5000);
  perform record_commission(m2, 100000, 4000);
  select * into c from deal_commissions where mandate_id = m2;
  assert c.gci_12m = 5000, format('A1 m2 počíta do obratu m1: %s', c.gci_12m);

  -- B. faktúra blokuje zmenu hrubej provízie
  e1 := save_billing_entity(null, 'Ján T90', null, 'fo', '2026-01-01', null, '50569104', '2023456789', null, null, 'Ulica 1', 'Ružomberok', '034 01', 'SK31 1200 0000 1987 4263 7541', null, null, null, true);
  i1 := issue_invoice(m1);
  failed := false; begin perform record_commission(m1, 100000, 6000); exception when others then failed := sqlerrm like 'K obchodu už existuje faktúra%'; end;
  assert failed, 'B1 po faktúre sa hrubá provízia nemení';
  perform record_commission(m1, 120000, 5000);
  select * into c from deal_commissions where mandate_id = m1; assert c.sale_price = 120000 and c.gross = 5000, 'B2 predajná cena sa meniť smie';
  -- po plnom dobropise sa dá meniť
  perform pg_temp.login(b1);
  r1 := request_credit(i1, 'Chybná suma provízie');
  perform pg_temp.login(a1);
  cn := decide_credit(r1, true);
  perform record_commission(m1, 120000, 6000);
  select * into c from deal_commissions where mandate_id = m1; assert c.gross = 6000, 'B3 po dobropise sa provízia zmení';

  -- C. zmena makléra: neskoršie obchody pôvodného makléra sa prepočítajú
  perform pg_temp.logout();
  select gci_12m into g_before from deal_commissions where mandate_id = m2;
  assert g_before = 6000, format('C0 m2 počíta m1 (6000): %s', g_before);
  update mandates set broker_id = b2 where id = m1;
  perform pg_temp.login(a1);
  perform record_commission(m1, 120000, 6000);
  select * into c from deal_commissions where mandate_id = m1; assert c.broker_id = b2, 'C1 provízia prešla na nového makléra';
  select * into c from deal_commissions where mandate_id = m2; assert c.gci_12m = 0, format('C2 pôvodnému maklérovi sa obrat znížil: %s', c.gci_12m);
  perform pg_temp.logout();
end $$;

select 'VŠETKY TESTY 0090 PRESLI' as vysledok;
rollback;
