-- Rozia CRM – 0023: faktúry makléra voči Rozii (maklér nahrá vlastnú PDF faktúru za výplatu provízie).
-- Nadväzuje na 0018 a 0022. Pridáva jednu tabuľku a funkcie, nič nemení v existujúcich údajoch. Bezpečné spustiť opakovane.
--
-- Maklér nahrá svoju PDF faktúru k obchodu so zaúčtovanou províziou, admin ju prijme alebo vráti (potom môže nahrať novú).
-- K obchodu môže byť naraz len jedna faktúra, ktorá nie je vrátená. Súbor leží v súkromnom bucket-e crm-broker-invoices
-- (bez politík, nahráva a podpisuje ho server servisným kľúčom po kontrole roly), cesta musí začínať ID makléra.
-- Maklér vidí len svoje, admin a Financie všetky. Zapisuje sa len cez funkcie. Peppol príjem je fáza F3, tabuľka naň nadviaže.

create table if not exists broker_invoices (
  id uuid primary key default gen_random_uuid(),
  mandate_id uuid not null references mandates (id),
  broker_id uuid not null references staff (id),
  number text not null check (char_length(number) between 1 and 40),
  issue_date date not null,
  amount numeric(12, 2) not null check (amount > 0),             -- suma faktúry makléra podľa jeho faktúry
  storage_path text not null,
  original_name text check (original_name is null or char_length(original_name) <= 200),
  status text not null default 'nahrata' check (status in ('nahrata', 'prijata', 'vratena')),
  note text check (note is null or char_length(note) <= 500),
  reviewed_by uuid references staff (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (broker_id, number),
  check ((status = 'nahrata') = (reviewed_at is null))
);
create unique index if not exists broker_invoices_one_active on broker_invoices (mandate_id) where status <> 'vratena';
create index if not exists broker_invoices_broker on broker_invoices (broker_id, created_at);
alter table broker_invoices enable row level security;
revoke insert, update, delete, truncate on broker_invoices from anon, authenticated;
revoke all on broker_invoices from anon;
drop policy if exists "broker invoices read" on broker_invoices;
create policy "broker invoices read" on broker_invoices for select to authenticated
  using (broker_id = auth.uid() or app_is_admin() or app_is_finance());

-- Zápis nahratej faktúry (maklér svojho obchodu). Súbor už musí byť v bucket-e, cestu kontroluje len tvar a vlastníka.
create or replace function register_broker_invoice(
  p_mandate uuid, p_number text, p_issue_date date, p_amount numeric, p_path text, p_name text, p_note text default null
) returns uuid language plpgsql security definer set search_path = public as
$$
declare
  m mandates; nm text := btrim(coalesce(p_number, '')); nt text := nullif(btrim(coalesce(p_note, '')), ''); new_id uuid;
  today date := (now() at time zone 'Europe/Bratislava')::date;
begin
  if coalesce(app_role(), '') <> 'broker' then raise exception 'Nedostatočné oprávnenie'; end if;
  if nm = '' or char_length(nm) > 40 then raise exception 'Uveďte číslo faktúry'; end if;
  if p_issue_date is null or p_issue_date > today + 1 or p_issue_date < today - 400 then raise exception 'Skontrolujte dátum faktúry'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 10000000 then raise exception 'Skontrolujte sumu faktúry'; end if;
  if nt is not null and char_length(nt) > 500 then raise exception 'Poznámka je príliš dlhá'; end if;
  if p_path is null or p_path !~ ('^' || auth.uid()::text || '/[0-9a-f-]{36}/[0-9a-f-]{36}\.pdf$') then raise exception 'Neplatný súbor faktúry'; end if;
  select * into m from mandates where id = p_mandate;
  if not found or m.broker_id <> auth.uid() then raise exception 'Nábor neexistuje'; end if;
  if not exists (select 1 from deal_commissions where mandate_id = p_mandate) then raise exception 'Provízia neexistuje'; end if;
  if exists (select 1 from broker_invoices where mandate_id = p_mandate and status <> 'vratena') then raise exception 'K tomuto obchodu už faktúra je'; end if;
  if exists (select 1 from broker_invoices where broker_id = auth.uid() and number = nm) then raise exception 'Faktúra s týmto číslom už je nahratá'; end if;
  insert into broker_invoices (mandate_id, broker_id, number, issue_date, amount, storage_path, original_name, note)
    values (p_mandate, auth.uid(), nm, p_issue_date, p_amount, p_path, left(btrim(coalesce(p_name, '')), 200), nt)
    returning broker_invoices.id into new_id;
  perform audit('broker_invoice.uploaded', 'broker_invoices', new_id::text, jsonb_build_object('mandate', p_mandate, 'amount', p_amount));
  return new_id;
end $$;
revoke all on function register_broker_invoice(uuid, text, date, numeric, text, text, text) from public, anon;
grant execute on function register_broker_invoice(uuid, text, date, numeric, text, text, text) to authenticated;

-- Prijatie alebo vrátenie faktúry makléra (admin). Vrátená sa dá nahradiť novou.
create or replace function review_broker_invoice(p_id uuid, p_accept boolean, p_note text default null) returns void
  language plpgsql security definer set search_path = public as
$$
declare b broker_invoices; nt text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not coalesce(app_is_admin(), false) then raise exception 'Nedostatočné oprávnenie'; end if;
  if nt is not null and char_length(nt) > 500 then raise exception 'Poznámka je príliš dlhá'; end if;
  select * into b from broker_invoices where id = p_id for update;
  if not found then raise exception 'Faktúra makléra neexistuje'; end if;
  if b.status <> 'nahrata' then raise exception 'Faktúra makléra je už vybavená'; end if;
  if not coalesce(p_accept, false) and nt is null then raise exception 'Uveďte dôvod vrátenia'; end if;
  update broker_invoices set status = case when coalesce(p_accept, false) then 'prijata' else 'vratena' end,
    reviewed_by = auth.uid(), reviewed_at = now(), note = coalesce(nt, note) where id = p_id;
  perform audit('broker_invoice.reviewed', 'broker_invoices', p_id::text, jsonb_build_object('accepted', coalesce(p_accept, false)));
end $$;
revoke all on function review_broker_invoice(uuid, boolean, text) from public, anon;
grant execute on function review_broker_invoice(uuid, boolean, text) to authenticated;
