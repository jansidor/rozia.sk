-- Rozia CRM – 0022: faktúry a dobropisy (modul Financie → Faktúry, fáza F1: PDF, bez Peppolu).
-- Nadväzuje na 0002 až 0021. Pridáva tabuľky a funkcie, nič nemení v existujúcich údajoch. Bezpečné spustiť opakovane.
--
-- Pravidlá:
--   * Vystavovateľ (billing_entities) má platnosť od-do. Faktúra nesie jeho snímku (invoices.supplier), takže neskoršia zmena
--     vystavovateľa (napr. návrat na s.r.o.) staré faktúry nemení. Číselné rady (FA, DB) sa vedú podľa vystavovateľa a roka.
--   * Ostrú faktúru nevystaví, kým vystavovateľ nemá DIČ a IBAN. DPH (23 %) sa účtuje, len ak vystavovateľ má IČ DPH
--     a vat_payer_from <= dátum dodania; inak je suma bez DPH (kategória O).
--   * Faktúra je po vystavení nemenná (okrem stavu úhrady a polí pre PDF a budúci UBL/Peppol). Oprava = dobropis.
--   * Faktúru za províziu vystavuje admin z uzavretého obchodu so zaúčtovanou províziou (suma = hrubá provízia bez DPH).
--   * Dobropis: žiada maklér (alebo admin), schvaľuje admin; po schválení vznikne dobropis s odkazom na pôvodnú faktúru.
--     Sumy dobropisu sú kladné (ako v UBL CreditNote). Dobropis sa zatiaľ nedotýka provízií ani výplat.
--   * Polia channel, ubl_path, ubl_sha256, provider_message_id, delivery_status sú pripravené pre F2 (UBL/Peppol), vo F1 sa nepoužívajú.
-- Čítať smie admin a Financie všetko, maklér len faktúry svojich obchodov. Zapisuje sa len cez funkcie nižšie.

-- ───────── 1. Tabuľky ─────────
create table if not exists billing_entities (
  id uuid primary key default gen_random_uuid(),
  name text not null,                              -- obchodné meno alebo meno a priezvisko FO
  trade_name text,                                 -- značka / obchodné meno FO
  legal_form text not null default 'fo' check (legal_form in ('fo', 'sro')),
  valid_from date not null,
  valid_to date,                                   -- null = platí doteraz
  payouts_issuer boolean not null default true,    -- z tohto subjektu sa vyplácajú provízie
  ico text not null check (ico ~ '^[0-9]{8}$'),
  dic text check (dic is null or dic ~ '^[0-9]{10}$'),
  ic_dph text check (ic_dph is null or ic_dph ~ '^SK[0-9]{10}$'),
  vat_payer_from date,                             -- od tohto dňa platiteľ DPH; null = neplatiteľ
  street text not null, city text not null, zip text not null, country text not null default 'SK',
  iban text check (iban is null or iban ~ '^SK[0-9]{22}$'),
  bic text, bank_name text, email text,
  peppol_id text,                                  -- F2: '0245:<DIČ>'
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (valid_to is null or valid_to >= valid_from)
);

create table if not exists invoice_series (
  entity_id uuid not null references billing_entities (id),
  kind text not null check (kind in ('faktura', 'dobropis')),
  year int not null check (year between 2000 and 2100),
  prefix text not null,                            -- 'FA' / 'DB'
  next_no int not null default 1 check (next_no > 0),
  primary key (entity_id, kind, year)
);

create table if not exists invoices (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references billing_entities (id),
  kind text not null check (kind in ('faktura', 'dobropis')),   -- UBL 380 / 381
  number text not null unique,
  mandate_id uuid references mandates (id),
  client_id uuid references clients (id),
  broker_id uuid references staff (id),            -- maklér obchodu (podľa neho vidí faktúru)
  credited_invoice_id uuid references invoices (id),
  issue_date date not null,
  taxable_date date not null,                      -- dátum dodania (DUZP)
  due_date date not null,
  var_symbol text,
  currency text not null default 'EUR' check (currency = 'EUR'),
  supplier jsonb not null,                         -- snímka vystavovateľa
  customer jsonb not null,                         -- snímka odberateľa
  customer_type text not null check (customer_type in ('b2b', 'b2c')),
  description text not null check (char_length(description) <= 300),
  net numeric(12, 2) not null check (net > 0),
  vat numeric(12, 2) not null check (vat >= 0),
  gross numeric(12, 2) not null,
  vat_rate numeric(4, 2) not null default 0 check (vat_rate in (0, 23)),
  status text not null default 'vystavena' check (status in ('vystavena', 'uhradena')),
  paid_at timestamptz,
  note text check (note is null or char_length(note) <= 500),
  pdf_path text,
  channel text not null default 'pdf' check (channel in ('pdf', 'peppol')),
  ubl_path text, ubl_sha256 text,
  provider_message_id text, delivery_status text, delivery_error text,
  created_by uuid references staff (id),
  created_at timestamptz not null default now(),
  check ((kind = 'dobropis') = (credited_invoice_id is not null)),
  check (net + vat = gross),
  check ((status = 'uhradena') = (paid_at is not null)),
  check (kind = 'faktura' or status = 'vystavena')
);
create index if not exists invoices_broker on invoices (broker_id, issue_date);
create index if not exists invoices_mandate on invoices (mandate_id);
create index if not exists invoices_credited on invoices (credited_invoice_id);

create table if not exists invoice_lines (
  id bigint generated always as identity primary key,
  invoice_id uuid not null references invoices (id),
  pos int not null,
  description text not null,
  qty numeric(12, 3) not null default 1,
  unit text not null default 'C62',                -- kód jednotky UBL (kus)
  unit_net numeric(12, 2) not null,
  vat_category text not null default 'S' check (vat_category in ('S', 'E', 'AE', 'O')),
  vat_rate numeric(4, 2) not null default 0,
  line_net numeric(12, 2) not null,
  unique (invoice_id, pos)
);

create table if not exists credit_requests (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references invoices (id),
  requested_by uuid not null references staff (id),
  reason text not null check (char_length(reason) between 5 and 500),
  amount_net numeric(12, 2) check (amount_net is null or amount_net > 0),   -- null = celý zostatok faktúry
  status text not null default 'caka' check (status in ('caka', 'schvalena', 'zamietnuta')),
  decided_by uuid references staff (id), decided_at timestamptz, decision_note text check (decision_note is null or char_length(decision_note) <= 500),
  credit_invoice_id uuid references invoices (id),
  created_at timestamptz not null default now(),
  check ((status = 'caka') = (decided_at is null))
);
create unique index if not exists credit_requests_one_pending on credit_requests (invoice_id) where status = 'caka';

create table if not exists invoice_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  invoice_id uuid not null references invoices (id),
  kind text not null check (kind in ('vystavena', 'uhradena', 'neuhradena', 'ziadost_dobropis', 'dobropis', 'zamietnuta')),
  actor uuid,
  note text
);
create index if not exists invoice_events_invoice on invoice_events (invoice_id, at);

-- ───────── 2. Oprávnenia čítania ─────────
do $$ declare t text; begin
  foreach t in array array['billing_entities', 'invoice_series', 'invoices', 'invoice_lines', 'credit_requests', 'invoice_events'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke insert, update, delete, truncate on %I from anon, authenticated', t);
    execute format('revoke all on %I from anon', t);
  end loop;
end $$;

drop policy if exists "entities read" on billing_entities;
create policy "entities read" on billing_entities for select to authenticated using (app_is_admin() or app_is_finance());
drop policy if exists "series read" on invoice_series;
create policy "series read" on invoice_series for select to authenticated using (app_is_admin());
drop policy if exists "invoices read" on invoices;
create policy "invoices read" on invoices for select to authenticated
  using (broker_id = auth.uid() or app_is_admin() or app_is_finance());
drop policy if exists "lines read" on invoice_lines;
create policy "lines read" on invoice_lines for select to authenticated
  using (exists (select 1 from invoices i where i.id = invoice_id));
drop policy if exists "credit read" on credit_requests;
create policy "credit read" on credit_requests for select to authenticated
  using (exists (select 1 from invoices i where i.id = invoice_id));
drop policy if exists "events read" on invoice_events;
create policy "events read" on invoice_events for select to authenticated
  using (exists (select 1 from invoices i where i.id = invoice_id));

-- ───────── 3. Nemennosť faktúr ─────────
create or replace function guard_invoice_immutable() returns trigger
  language plpgsql set search_path = public as
$$
begin
  if tg_op = 'DELETE' then raise exception 'Faktúra sa nedá zmazať'; end if;
  if row(new.id, new.entity_id, new.kind, new.number, new.mandate_id, new.client_id, new.broker_id, new.credited_invoice_id,
         new.issue_date, new.taxable_date, new.due_date, new.var_symbol, new.currency, new.supplier, new.customer,
         new.customer_type, new.description, new.net, new.vat, new.gross, new.vat_rate, new.created_by, new.created_at)
     is distinct from
     row(old.id, old.entity_id, old.kind, old.number, old.mandate_id, old.client_id, old.broker_id, old.credited_invoice_id,
         old.issue_date, old.taxable_date, old.due_date, old.var_symbol, old.currency, old.supplier, old.customer,
         old.customer_type, old.description, old.net, old.vat, old.gross, old.vat_rate, old.created_by, old.created_at)
  then raise exception 'Faktúra sa nedá zmeniť'; end if;
  return new;
end $$;
revoke all on function guard_invoice_immutable() from public, anon, authenticated;
drop trigger if exists invoices_immutable on invoices;
create trigger invoices_immutable before update or delete on invoices for each row execute function guard_invoice_immutable();

create or replace function guard_invoice_lines() returns trigger
  language plpgsql set search_path = public as
$$ begin raise exception 'Faktúra sa nedá zmeniť'; end $$;
revoke all on function guard_invoice_lines() from public, anon, authenticated;
drop trigger if exists invoice_lines_immutable on invoice_lines;
create trigger invoice_lines_immutable before update or delete on invoice_lines for each row execute function guard_invoice_lines();

-- ───────── 4. Vystavovateľ (admin) ─────────
create or replace function save_billing_entity(
  p_id uuid, p_name text, p_trade_name text, p_legal_form text, p_valid_from date, p_valid_to date,
  p_ico text, p_dic text, p_ic_dph text, p_vat_payer_from date,
  p_street text, p_city text, p_zip text, p_iban text, p_bic text, p_bank_name text, p_email text, p_payouts_issuer boolean
) returns uuid language plpgsql security definer set search_path = public as
$$
declare
  nm text := btrim(coalesce(p_name, ''));
  ic text := regexp_replace(coalesce(p_ico, ''), '\s', '', 'g');
  dc text := nullif(regexp_replace(coalesce(p_dic, ''), '\s', '', 'g'), '');
  idph text := nullif(upper(regexp_replace(coalesce(p_ic_dph, ''), '\s', '', 'g')), '');
  ib text := nullif(upper(regexp_replace(coalesce(p_iban, ''), '\s', '', 'g')), '');
  st text := btrim(coalesce(p_street, '')); ct text := btrim(coalesce(p_city, '')); zp text := btrim(coalesce(p_zip, ''));
  id uuid := p_id;
begin
  if not coalesce(app_is_admin(), false) then raise exception 'Nedostatočné oprávnenie'; end if;
  if nm = '' or char_length(nm) > 200 then raise exception 'Uveďte názov vystavovateľa'; end if;
  if p_legal_form is null or p_legal_form not in ('fo', 'sro') then raise exception 'Neplatné údaje vystavovateľa'; end if;
  if p_valid_from is null or (p_valid_to is not null and p_valid_to < p_valid_from) then raise exception 'Neplatné údaje vystavovateľa'; end if;
  if ic !~ '^[0-9]{8}$' then raise exception 'Neplatné IČO'; end if;
  if dc is not null and dc !~ '^[0-9]{10}$' then raise exception 'Neplatné DIČ'; end if;
  if idph is not null and (idph !~ '^SK[0-9]{10}$' or dc is null or idph <> 'SK' || dc) then raise exception 'Neplatný IČ DPH'; end if;
  if ib is not null and ib !~ '^SK[0-9]{22}$' then raise exception 'Neplatný IBAN'; end if;
  if st = '' or ct = '' or zp = '' or char_length(st) > 200 or char_length(ct) > 100 or char_length(zp) > 20 then raise exception 'Neplatné údaje vystavovateľa'; end if;
  if exists (select 1 from billing_entities e
              where e.ico = ic and e.id is distinct from p_id
                and daterange(e.valid_from, e.valid_to, '[]') && daterange(p_valid_from, p_valid_to, '[]'))
  then raise exception 'Platnosť vystavovateľa sa prekrýva s iným záznamom'; end if;
  if p_id is not null and not exists (select 1 from billing_entities where billing_entities.id = p_id) then raise exception 'Vystavovateľ neexistuje'; end if;

  if p_id is null then
    insert into billing_entities (name, trade_name, legal_form, valid_from, valid_to, payouts_issuer, ico, dic, ic_dph, vat_payer_from,
                                  street, city, zip, iban, bic, bank_name, email, peppol_id)
      values (nm, nullif(btrim(coalesce(p_trade_name, '')), ''), p_legal_form, p_valid_from, p_valid_to, coalesce(p_payouts_issuer, true), ic, dc, idph, p_vat_payer_from,
              st, ct, zp, ib, nullif(btrim(coalesce(p_bic, '')), ''), nullif(btrim(coalesce(p_bank_name, '')), ''), nullif(btrim(coalesce(p_email, '')), ''),
              case when dc is not null then '0245:' || dc end)
      returning billing_entities.id into id;
  else
    update billing_entities set name = nm, trade_name = nullif(btrim(coalesce(p_trade_name, '')), ''), legal_form = p_legal_form,
        valid_from = p_valid_from, valid_to = p_valid_to, payouts_issuer = coalesce(p_payouts_issuer, true), ico = ic, dic = dc, ic_dph = idph,
        vat_payer_from = p_vat_payer_from, street = st, city = ct, zip = zp, iban = ib,
        bic = nullif(btrim(coalesce(p_bic, '')), ''), bank_name = nullif(btrim(coalesce(p_bank_name, '')), ''), email = nullif(btrim(coalesce(p_email, '')), ''),
        peppol_id = case when dc is not null then '0245:' || dc end, updated_at = now()
      where billing_entities.id = p_id;
  end if;
  perform audit(case when p_id is null then 'billing_entity.created' else 'billing_entity.updated' end, 'billing_entities', id::text,
    jsonb_build_object('valid_from', p_valid_from, 'valid_to', p_valid_to, 'vat_payer_from', p_vat_payer_from));
  return id;
end $$;
revoke all on function save_billing_entity(uuid, text, text, text, date, date, text, text, text, date, text, text, text, text, text, text, text, boolean) from public, anon;
grant execute on function save_billing_entity(uuid, text, text, text, date, date, text, text, text, date, text, text, text, text, text, text, text, boolean) to authenticated;

-- ───────── 5. Číslovanie ─────────
create or replace function next_invoice_number(p_entity uuid, p_kind text, p_year int) returns text
  language plpgsql security definer set search_path = public as
$$
declare s invoice_series;
begin
  insert into invoice_series (entity_id, kind, year, prefix)
    values (p_entity, p_kind, p_year, case p_kind when 'faktura' then 'FA' else 'DB' end)
    on conflict do nothing;
  select * into s from invoice_series where entity_id = p_entity and kind = p_kind and year = p_year for update;
  update invoice_series set next_no = next_no + 1 where entity_id = p_entity and kind = p_kind and year = p_year;
  return s.prefix || p_year::text || lpad(s.next_no::text, 4, '0');
end $$;
revoke all on function next_invoice_number(uuid, text, int) from public, anon, authenticated;

-- ───────── 6. Vystavenie faktúry za províziu (admin) ─────────
create or replace function issue_invoice(p_mandate uuid, p_description text default null) returns uuid
  language plpgsql security definer set search_path = public as
$$
declare
  m mandates; c deal_commissions; cl clients; e billing_entities; f invoices;
  today date := (now() at time zone 'Europe/Bratislava')::date;
  taxable date; v boolean; rate numeric; net numeric; vat numeric; num text; inv uuid := gen_random_uuid();
  descr text := nullif(btrim(coalesce(p_description, '')), '');
begin
  if not coalesce(app_is_admin(), false) then raise exception 'Nedostatočné oprávnenie'; end if;
  perform pg_advisory_xact_lock(hashtext('invoice:' || p_mandate::text));
  select * into m from mandates where id = p_mandate for share;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if m.anonymized_at is not null then raise exception 'Nábor je anonymizovaný'; end if;
  if m.status <> 'predany' or m.closed_at is null then raise exception 'Obchod nie je uzavretý'; end if;
  select * into c from deal_commissions where mandate_id = p_mandate;
  if not found then raise exception 'Provízia neexistuje'; end if;
  select * into cl from clients where id = m.client_id;
  if nullif(btrim(coalesce(cl.address, '')), '') is null then raise exception 'Klient nemá adresu'; end if;
  for f in select * from invoices where mandate_id = p_mandate and kind = 'faktura' loop
    if (select coalesce(sum(d.net), 0) from invoices d where d.credited_invoice_id = f.id) < f.net then
      raise exception 'Faktúra k tomuto obchodu už existuje';
    end if;
  end loop;
  select * into e from billing_entities
    where active and valid_from <= today and (valid_to is null or valid_to >= today)
    order by valid_from desc limit 1;
  if not found then raise exception 'Nie je nastavený vystavovateľ'; end if;
  if e.dic is null then raise exception 'Vystavovateľ nemá DIČ'; end if;
  if e.iban is null then raise exception 'Vystavovateľ nemá IBAN'; end if;
  if descr is not null and char_length(descr) > 300 then raise exception 'Popis je príliš dlhý'; end if;

  taxable := (m.closed_at at time zone 'Europe/Bratislava')::date;
  v := e.vat_payer_from is not null and e.vat_payer_from <= taxable and e.ic_dph is not null;
  rate := case when v then 23 else 0 end;
  net := c.gross;
  vat := round(net * rate / 100, 2);
  descr := coalesce(descr, 'Provízia za sprostredkovanie ' || case m.transaction when 'prenajom' then 'prenájmu' else 'predaja' end
                           || ' nehnuteľnosti: ' || left(m.title || coalesce(', ' || nullif(btrim(m.address), ''), ''), 220));
  num := next_invoice_number(e.id, 'faktura', extract(year from today)::int);

  insert into invoices (id, entity_id, kind, number, mandate_id, client_id, broker_id, issue_date, taxable_date, due_date, var_symbol,
                        supplier, customer, customer_type, description, net, vat, gross, vat_rate, created_by)
    values (inv, e.id, 'faktura', num, p_mandate, m.client_id, m.broker_id, today, taxable, today + 14, regexp_replace(num, '[^0-9]', '', 'g'),
            jsonb_build_object('name', e.name, 'trade_name', e.trade_name, 'legal_form', e.legal_form, 'ico', e.ico, 'dic', e.dic, 'ic_dph', e.ic_dph,
                               'vat_payer', v, 'street', e.street, 'city', e.city, 'zip', e.zip, 'country', e.country,
                               'iban', e.iban, 'bic', e.bic, 'bank_name', e.bank_name, 'email', e.email),
            jsonb_build_object('name', cl.full_name, 'address', btrim(cl.address), 'email', cl.email, 'ico', cl.ico, 'dic', cl.dic, 'ic_dph', cl.ic_dph),
            case when nullif(btrim(coalesce(cl.ico, '')), '') is not null then 'b2b' else 'b2c' end,
            descr, net, vat, net + vat, rate, auth.uid());
  insert into invoice_lines (invoice_id, pos, description, qty, unit, unit_net, vat_category, vat_rate, line_net)
    values (inv, 1, descr, 1, 'C62', net, case when v then 'S' else 'O' end, rate, net);
  insert into invoice_events (invoice_id, kind, actor) values (inv, 'vystavena', auth.uid());
  perform audit('invoice.issued', 'invoices', inv::text, jsonb_build_object('number', num, 'net', net, 'vat', vat));
  return inv;
end $$;
revoke all on function issue_invoice(uuid, text) from public, anon;
grant execute on function issue_invoice(uuid, text) to authenticated;

-- ───────── 7. Úhrada (admin) ─────────
create or replace function mark_invoice_paid(p_invoice uuid, p_paid boolean) returns void
  language plpgsql security definer set search_path = public as
$$
declare i invoices;
begin
  if not coalesce(app_is_admin(), false) then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into i from invoices where id = p_invoice for update;
  if not found then raise exception 'Faktúra neexistuje'; end if;
  if i.kind <> 'faktura' then raise exception 'Dobropis sa nedá označiť ako uhradený'; end if;
  if coalesce(p_paid, false) then
    if i.status = 'uhradena' then return; end if;
    update invoices set status = 'uhradena', paid_at = now() where id = p_invoice;
  else
    if i.status = 'vystavena' then return; end if;
    update invoices set status = 'vystavena', paid_at = null where id = p_invoice;
  end if;
  insert into invoice_events (invoice_id, kind, actor) values (p_invoice, case when coalesce(p_paid, false) then 'uhradena' else 'neuhradena' end, auth.uid());
  perform audit('invoice.paid', 'invoices', p_invoice::text, jsonb_build_object('paid', coalesce(p_paid, false)));
end $$;
revoke all on function mark_invoice_paid(uuid, boolean) from public, anon;
grant execute on function mark_invoice_paid(uuid, boolean) to authenticated;

-- ───────── 8. Dobropis: žiadosť (maklér alebo admin) a rozhodnutie (admin) ─────────
create or replace function invoice_credit_left(p_invoice uuid) returns numeric
  language sql stable security definer set search_path = public as
$$ select i.net - coalesce((select sum(d.net) from invoices d where d.credited_invoice_id = i.id), 0) from invoices i where i.id = p_invoice $$;
revoke all on function invoice_credit_left(uuid) from public, anon, authenticated;

create or replace function request_credit(p_invoice uuid, p_reason text, p_amount numeric default null) returns uuid
  language plpgsql security definer set search_path = public as
$$
declare i invoices; r text := btrim(coalesce(p_reason, '')); left_net numeric; rid uuid;
begin
  if auth.uid() is null or not exists (select 1 from staff where id = auth.uid() and active) then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into i from invoices where id = p_invoice for update;
  if not found or not (app_is_admin() or i.broker_id = auth.uid()) then raise exception 'Faktúra neexistuje'; end if;
  if i.kind <> 'faktura' then raise exception 'Dobropis sa dá vystaviť len k faktúre'; end if;
  if char_length(r) < 5 or char_length(r) > 500 then raise exception 'Uveďte dôvod dobropisu'; end if;
  if exists (select 1 from credit_requests where invoice_id = p_invoice and status = 'caka') then raise exception 'Žiadosť o dobropis už čaká'; end if;
  left_net := invoice_credit_left(p_invoice);
  if left_net <= 0 or (p_amount is not null and (p_amount <= 0 or p_amount > left_net)) then raise exception 'Suma dobropisu je vyššia ako zostatok faktúry'; end if;
  insert into credit_requests (invoice_id, requested_by, reason, amount_net) values (p_invoice, auth.uid(), r, p_amount) returning id into rid;
  insert into invoice_events (invoice_id, kind, actor, note) values (p_invoice, 'ziadost_dobropis', auth.uid(), r);
  perform audit('credit.requested', 'invoices', p_invoice::text, jsonb_build_object('request', rid, 'amount', p_amount));
  return rid;
end $$;
revoke all on function request_credit(uuid, text, numeric) from public, anon;
grant execute on function request_credit(uuid, text, numeric) to authenticated;

create or replace function decide_credit(p_request uuid, p_approve boolean, p_note text default null) returns uuid
  language plpgsql security definer set search_path = public as
$$
declare
  q credit_requests; i invoices; left_net numeric; amt numeric; vat numeric; num text; cn uuid := gen_random_uuid();
  today date := (now() at time zone 'Europe/Bratislava')::date; nt text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not coalesce(app_is_admin(), false) then raise exception 'Nedostatočné oprávnenie'; end if;
  if nt is not null and char_length(nt) > 500 then raise exception 'Poznámka je príliš dlhá'; end if;
  select * into q from credit_requests where id = p_request for update;
  if not found then raise exception 'Žiadosť neexistuje'; end if;
  if q.status <> 'caka' then raise exception 'Žiadosť už bola vybavená'; end if;
  select * into i from invoices where id = q.invoice_id for update;
  if not coalesce(p_approve, false) then
    update credit_requests set status = 'zamietnuta', decided_by = auth.uid(), decided_at = now(), decision_note = nt where id = p_request;
    insert into invoice_events (invoice_id, kind, actor, note) values (q.invoice_id, 'zamietnuta', auth.uid(), nt);
    perform audit('credit.rejected', 'invoices', q.invoice_id::text, jsonb_build_object('request', p_request));
    return null;
  end if;
  left_net := invoice_credit_left(q.invoice_id);
  amt := coalesce(q.amount_net, left_net);
  if left_net <= 0 or amt > left_net then raise exception 'Suma dobropisu je vyššia ako zostatok faktúry'; end if;
  vat := round(amt * i.vat_rate / 100, 2);
  num := next_invoice_number(i.entity_id, 'dobropis', extract(year from today)::int);
  insert into invoices (id, entity_id, kind, number, mandate_id, client_id, broker_id, credited_invoice_id, issue_date, taxable_date, due_date, var_symbol,
                        supplier, customer, customer_type, description, net, vat, gross, vat_rate, created_by)
    values (cn, i.entity_id, 'dobropis', num, i.mandate_id, i.client_id, i.broker_id, i.id, today, today, today, regexp_replace(num, '[^0-9]', '', 'g'),
            i.supplier, i.customer, i.customer_type, left('Dobropis k faktúre ' || i.number || ': ' || q.reason, 300), amt, vat, amt + vat, i.vat_rate, auth.uid());
  insert into invoice_lines (invoice_id, pos, description, qty, unit, unit_net, vat_category, vat_rate, line_net)
    values (cn, 1, left('Dobropis k faktúre ' || i.number || ': ' || q.reason, 300), 1, 'C62', amt, case when i.vat_rate > 0 then 'S' else 'O' end, i.vat_rate, amt);
  update credit_requests set status = 'schvalena', decided_by = auth.uid(), decided_at = now(), decision_note = nt, credit_invoice_id = cn where id = p_request;
  insert into invoice_events (invoice_id, kind, actor, note) values (cn, 'vystavena', auth.uid(), null);
  insert into invoice_events (invoice_id, kind, actor, note) values (q.invoice_id, 'dobropis', auth.uid(), num);
  perform audit('credit.issued', 'invoices', cn::text, jsonb_build_object('number', num, 'invoice', i.number, 'net', amt));
  return cn;
end $$;
revoke all on function decide_credit(uuid, boolean, text) from public, anon;
grant execute on function decide_credit(uuid, boolean, text) to authenticated;
