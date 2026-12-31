-- Rozia CRM – 0091: ochrana provízie po vystavení faktúry a prepočet pôvodného makléra pri zmene makléra.
-- Mení len funkciu record_commission (0018 a neskôr). Existujúce údaje sa nemenia. Bezpečné spustiť opakovane.
--  1) Ak k obchodu existuje faktúra, ktorú dobropis nevrátil celú, nedá sa zmeniť hrubá provízia (faktúra by mala inú sumu ako provízia).
--     Admin najprv vystaví dobropis; predajná cena a poznámka sa dajú meniť ďalej.
--  2) Ak sa pri novom zápise zmenil maklér obchodu, prepočíta sa podiel neskorších obchodov pôvodného makléra (strácajú ročný obrat).
create or replace function public.record_commission(p_mandate uuid, p_sale_price numeric, p_gross numeric, p_note text default null)
returns numeric language plpgsql security definer set search_path to 'public' as $function$
declare m mandates; prev deal_commissions; g numeric; s numeric; b numeric; manual numeric; nt text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not coalesce(app_is_admin(), false) then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_gross is null or p_gross <= 0 or p_gross > 10000000 then raise exception 'Zadajte hrubú províziu'; end if;
  if p_sale_price is not null and (p_sale_price <= 0 or p_sale_price > 1000000000) then raise exception 'Skontrolujte predajnú cenu'; end if;
  if p_sale_price is not null and p_gross > p_sale_price then raise exception 'Provízia je vyššia ako predajná cena'; end if;
  if nt is not null and char_length(nt) > 500 then raise exception 'Poznámka je príliš dlhá'; end if;
  select * into m from mandates where id = p_mandate for share;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if m.status <> 'predany' or m.closed_at is null then raise exception 'Obchod nie je uzavretý'; end if;
  -- Rovnaký zámok ako issue_invoice: faktúra sa nemôže vystaviť uprostred zmeny provízie.
  perform pg_advisory_xact_lock(hashtext('invoice:' || p_mandate::text));
  select * into prev from deal_commissions where mandate_id = p_mandate for update;
  if found and prev.status = 'vyplatena' then raise exception 'Vyplatená provízia sa už nemení'; end if;
  if found and p_gross is distinct from prev.gross and exists (
       select 1 from invoices f where f.mandate_id = p_mandate and f.kind = 'faktura'
         and (select coalesce(sum(d.net), 0) from invoices d where d.credited_invoice_id = f.id) < f.net) then
    raise exception 'K obchodu už existuje faktúra. Najprv vystavte dobropis, potom zmeňte províziu';
  end if;

  select coalesce(sum(x.gross), 0) into g from deal_commissions x
    where x.broker_id = m.broker_id and x.mandate_id <> p_mandate
      and x.closed_at < m.closed_at and x.closed_at >= m.closed_at - interval '365 days';
  select commission_pct into manual from staff_profiles where staff_id = m.broker_id;
  s := coalesce(manual / 100, level_share(m.broker_id, m.closed_at, p_mandate), commission_share(g));
  b := round(p_gross * s, 2);
  insert into deal_commissions (mandate_id, broker_id, closed_at, sale_price, gross, gci_12m, share, share_manual, broker_amount, company_amount, note, created_by)
    values (p_mandate, m.broker_id, m.closed_at, p_sale_price, p_gross, g, s, manual is not null, b, p_gross - b, nt, auth.uid())
  on conflict (mandate_id) do update set
    broker_id = excluded.broker_id, closed_at = excluded.closed_at, sale_price = excluded.sale_price, gross = excluded.gross,
    gci_12m = excluded.gci_12m, share = excluded.share, share_manual = excluded.share_manual, broker_amount = excluded.broker_amount,
    company_amount = excluded.company_amount, note = excluded.note, updated_at = now();
  perform recalc_commissions(m.broker_id, m.closed_at);
  if prev.mandate_id is not null and prev.broker_id <> m.broker_id then
    perform recalc_commissions(prev.broker_id, prev.closed_at);
  end if;
  perform audit(case when prev.mandate_id is null then 'commission.recorded' else 'commission.updated' end, 'mandates', p_mandate::text,
    jsonb_build_object('gross', p_gross, 'share', s, 'manual', manual is not null, 'old_gross', prev.gross));
  return s;
end $function$;
