-- Rozia CRM – 0018: provízie z uzavretých obchodov (modul Financie → Provízie).
-- Nadväzuje na 0002 až 0017. Pridáva jednu tabuľku a funkcie, mení reopen_deal (z 0016). Nič nemaže ani nemení v údajoch náborov.
-- Bezpečné spustiť opakovane.
--
-- Pravidlá (rovnaké ako na webe, lib/site.ts career.tiers a lib/income.ts):
--   hrubá provízia obchodu = provízia kancelárie bez DPH, ktorú zadá admin pri zaúčtovaní uzavretého obchodu;
--   podiel makléra sa určí podľa jeho hrubej provízie za 365 dní PRED uzavretím obchodu (GCI_12m):
--     pod 20 000 € → 60 %, od 20 000 € → 70 % (najvyšší podiel makléra je 70 %, databáza viac nedovolí);
--   výplata makléra = hrubá provízia × podiel (zaokrúhlené na centy), zvyšok je podiel Rozie.
-- Výpočet robí len databáza. Zapísané hodnoty sa už nikde neprepočítavajú z náboru: neskoršia zmena ceny či provízie
-- náboru províziu nezmení. Nevyplatené provízie toho istého makléra po neskoršom dátume sa po zápise (alebo zrušení)
-- staršej provízie prepočítajú, aby sedelo pásmo. Vyplatená provízia je zamknutá.
-- Zapisuje a označuje výplatu len admin. Maklér vidí len svoje provízie.

-- ───────── 1. Tabuľka ─────────
create table if not exists deal_commissions (
  mandate_id uuid primary key references mandates (id),
  broker_id uuid not null references staff (id),
  closed_at timestamptz not null,                   -- dátum uzavretia obchodu (kópia z náboru v čase zápisu)
  sale_price numeric(12, 2) check (sale_price is null or sale_price > 0),
  gross numeric(12, 2) not null check (gross > 0),  -- hrubá provízia kancelárie bez DPH
  gci_12m numeric(14, 2) not null check (gci_12m >= 0),
  share numeric(4, 3) not null check (share > 0 and share <= 0.70),
  broker_amount numeric(12, 2) not null check (broker_amount >= 0),
  company_amount numeric(12, 2) not null check (company_amount >= 0),
  status text not null default 'schvalena' check (status in ('schvalena', 'vyplatena')),
  paid_at timestamptz,
  note text check (note is null or char_length(note) <= 500),
  created_by uuid references staff (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (broker_amount + company_amount = gross),
  check ((status = 'vyplatena') = (paid_at is not null))
);
create index if not exists deal_commissions_broker on deal_commissions (broker_id, closed_at);
alter table deal_commissions enable row level security;

drop policy if exists "commissions read" on deal_commissions;
create policy "commissions read" on deal_commissions for select to authenticated
  using (broker_id = auth.uid() or app_is_admin());
revoke insert, update, delete on deal_commissions from anon, authenticated;

-- ───────── 2. Pásma ─────────
create or replace function commission_share(p_gci_12m numeric) returns numeric
  language sql immutable set search_path = public as
$$ select case when coalesce(p_gci_12m, 0) < 20000 then 0.60 else 0.70 end::numeric $$;
revoke all on function commission_share(numeric) from public, anon, authenticated;

-- Prepočíta nevyplatené provízie makléra uzavreté po p_from (vrátane), v poradí podľa dátumu. Len interne.
create or replace function recalc_commissions(p_broker uuid, p_from timestamptz) returns int
  language plpgsql security definer set search_path = public as
$$
declare c deal_commissions; g numeric; s numeric; b numeric; n int := 0;
begin
  for c in select * from deal_commissions where broker_id = p_broker and closed_at >= p_from and status = 'schvalena'
             order by closed_at, mandate_id for update loop
    select coalesce(sum(x.gross), 0) into g from deal_commissions x
      where x.broker_id = p_broker and x.mandate_id <> c.mandate_id
        and x.closed_at < c.closed_at and x.closed_at >= c.closed_at - interval '365 days';
    s := commission_share(g);
    b := round(c.gross * s, 2);
    if g is distinct from c.gci_12m or s is distinct from c.share then
      update deal_commissions set gci_12m = g, share = s, broker_amount = b, company_amount = c.gross - b, updated_at = now()
        where mandate_id = c.mandate_id;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function recalc_commissions(uuid, timestamptz) from public, anon, authenticated;

-- ───────── 3. Zápis provízie (admin) ─────────
-- Zapíše alebo opraví (kým nie je vyplatená) províziu uzavretého obchodu. Vráti podiel makléra.
create or replace function record_commission(p_mandate uuid, p_sale_price numeric, p_gross numeric, p_note text default null)
  returns numeric language plpgsql security definer set search_path = public as
$$
declare m mandates; prev deal_commissions; g numeric; s numeric; b numeric; nt text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not coalesce(app_is_admin(), false) then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_gross is null or p_gross <= 0 or p_gross > 10000000 then raise exception 'Zadajte hrubú províziu'; end if;
  if p_sale_price is not null and (p_sale_price <= 0 or p_sale_price > 1000000000) then raise exception 'Skontrolujte predajnú cenu'; end if;
  if p_sale_price is not null and p_gross > p_sale_price then raise exception 'Provízia je vyššia ako predajná cena'; end if;
  if nt is not null and char_length(nt) > 500 then raise exception 'Poznámka je príliš dlhá'; end if;
  select * into m from mandates where id = p_mandate for share;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if m.status <> 'predany' or m.closed_at is null then raise exception 'Obchod nie je uzavretý'; end if;
  select * into prev from deal_commissions where mandate_id = p_mandate for update;
  if found and prev.status = 'vyplatena' then raise exception 'Vyplatená provízia sa už nemení'; end if;

  select coalesce(sum(x.gross), 0) into g from deal_commissions x
    where x.broker_id = m.broker_id and x.mandate_id <> p_mandate
      and x.closed_at < m.closed_at and x.closed_at >= m.closed_at - interval '365 days';
  s := commission_share(g);
  b := round(p_gross * s, 2);
  insert into deal_commissions (mandate_id, broker_id, closed_at, sale_price, gross, gci_12m, share, broker_amount, company_amount, note, created_by)
    values (p_mandate, m.broker_id, m.closed_at, p_sale_price, p_gross, g, s, b, p_gross - b, nt, auth.uid())
  on conflict (mandate_id) do update set
    broker_id = excluded.broker_id, closed_at = excluded.closed_at, sale_price = excluded.sale_price, gross = excluded.gross,
    gci_12m = excluded.gci_12m, share = excluded.share, broker_amount = excluded.broker_amount,
    company_amount = excluded.company_amount, note = excluded.note, updated_at = now();
  perform recalc_commissions(m.broker_id, m.closed_at);
  perform audit(case when prev.mandate_id is null then 'commission.recorded' else 'commission.updated' end, 'mandates', p_mandate::text,
    jsonb_build_object('gross', p_gross, 'share', s, 'old_gross', prev.gross));
  return s;
end $$;
revoke all on function record_commission(uuid, numeric, numeric, text) from public, anon;
grant execute on function record_commission(uuid, numeric, numeric, text) to authenticated;

-- Označí províziu ako vyplatenú (alebo omyl vráti na nevyplatenú).
create or replace function set_commission_paid(p_mandate uuid, p_paid boolean) returns void
  language plpgsql security definer set search_path = public as
$$
declare c deal_commissions;
begin
  if not coalesce(app_is_admin(), false) then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into c from deal_commissions where mandate_id = p_mandate for update;
  if not found then raise exception 'Provízia neexistuje'; end if;
  if coalesce(p_paid, false) then
    if c.status = 'vyplatena' then return; end if;
    update deal_commissions set status = 'vyplatena', paid_at = now(), updated_at = now() where mandate_id = p_mandate;
  else
    if c.status = 'schvalena' then return; end if;
    update deal_commissions set status = 'schvalena', paid_at = null, updated_at = now() where mandate_id = p_mandate;
  end if;
  perform audit('commission.paid', 'mandates', p_mandate::text, jsonb_build_object('paid', coalesce(p_paid, false)));
end $$;
revoke all on function set_commission_paid(uuid, boolean) from public, anon;
grant execute on function set_commission_paid(uuid, boolean) to authenticated;

-- ───────── 4. Znovuotvorenie obchodu (0016) ─────────
-- Nevyplatená provízia sa pri znovuotvorení zruší (a neskoršie sa prepočítajú); s vyplatenou sa obchod znova otvoriť nedá.
create or replace function reopen_deal(p_mandate uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare m mandates; c deal_commissions;
begin
  if not coalesce(app_is_admin(), false) then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into m from mandates where id = p_mandate for update;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if m.status <> 'predany' then raise exception 'Obchod nie je uzavretý'; end if;
  if m.anonymized_at is not null then raise exception 'Nábor je anonymizovaný'; end if;
  select * into c from deal_commissions where mandate_id = p_mandate for update;
  if found then
    if c.status = 'vyplatena' then raise exception 'Provízia je vyplatená, obchod sa nedá znova otvoriť'; end if;
    delete from deal_commissions where mandate_id = p_mandate;
    perform recalc_commissions(c.broker_id, c.closed_at);
  end if;
  update mandates set status = 'aktivny', closed_at = null, updated_at = now() where id = p_mandate;
  perform audit('deal.reopened', 'mandates', p_mandate::text, jsonb_build_object('closed_at', m.closed_at, 'commission_removed', c.mandate_id is not null));
end $$;
revoke all on function reopen_deal(uuid) from public, anon;
grant execute on function reopen_deal(uuid) to authenticated;
