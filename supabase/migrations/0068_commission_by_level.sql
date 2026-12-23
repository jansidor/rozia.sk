-- Rozia CRM – 0068: podiel makléra z provízie podľa kariérnej úrovne (ako v starom CRM), nie podľa 20 000 € za rok.
-- Nadväzuje na 0002 až 0067 (najmä 0018, 0058, 0065, 0067). Bezpečné spustiť opakovane.
-- Pravidlo: podiel = koeficient úrovne (career_levels.coefficient, Nastavenia → Kariérne úrovne, napr. 0.40 až 0.70), ktorú maklér mal
-- v čase uzavretia obchodu. Počet obchodov do úrovne = predošlé uzavreté obchody makléra (nábory v stave predaný s uzavretím PRED týmto,
-- tento obchod sa nepočíta) + obchody z minulosti (staff_profiles.past_closed_cases); predaj so spoluprácou (mandates.cooperation) = 0,5.
-- Obchod, ktorým maklér dosiahne vyššiu úroveň, sa teda ešte počíta starým percentom (predpoklad, zo starého CRM nepotvrdený).
-- Poradie priorít: ručné percento makléra (staff_profiles.commission_pct, 0058) > úroveň > staré pásmo 60/70 % (len kým úrovne nemajú koeficient).
-- Vyplatené provízie sa nemenia nikdy; nevyplatené sa prepočítajú až pri ďalšom zápise alebo znovuotvorení obchodu toho makléra (ako doteraz).
-- Podiel naďalej nesmie presiahnuť 70 % (check deal_commissions.share <= 0.70).

-- Počet obchodov makléra pred dátumom (bez zadaného náboru): celý obchod 1, so spoluprácou 0,5, plus obchody z minulosti.
create or replace function broker_deals_before(p_broker uuid, p_before timestamptz, p_exclude uuid) returns numeric
  language sql stable set search_path = public as
$$
  select coalesce((select sum(case when m.cooperation then 0.5 else 1 end) from mandates m
                    where m.broker_id = p_broker and m.status = 'predany' and m.anonymized_at is null
                      and m.closed_at < p_before and m.id is distinct from p_exclude), 0)
       + coalesce((select past_closed_cases from staff_profiles where staff_id = p_broker), 0)
$$;
revoke all on function broker_deals_before(uuid, timestamptz, uuid) from public, anon, authenticated;

-- Podiel podľa úrovne v čase uzavretia; null, ak žiadna úroveň nemá koeficient (použije sa staré pásmo).
create or replace function level_share(p_broker uuid, p_before timestamptz, p_exclude uuid) returns numeric
  language sql stable set search_path = public as
$$
  select least(l.coefficient, 0.70)
    from career_levels l
   where l.coefficient is not null and l.min_deals <= broker_deals_before(p_broker, p_before, p_exclude)
   order by l.min_deals desc limit 1
$$;
revoke all on function level_share(uuid, timestamptz, uuid) from public, anon, authenticated;

create or replace function recalc_commissions(p_broker uuid, p_from timestamptz) returns int
  language plpgsql security definer set search_path = public as
$$
declare c deal_commissions; g numeric; s numeric; b numeric; n int := 0;
begin
  for c in select * from deal_commissions where broker_id = p_broker and closed_at >= p_from and status = 'schvalena' and not share_manual
             order by closed_at, mandate_id for update loop
    select coalesce(sum(x.gross), 0) into g from deal_commissions x
      where x.broker_id = p_broker and x.mandate_id <> c.mandate_id
        and x.closed_at < c.closed_at and x.closed_at >= c.closed_at - interval '365 days';
    s := coalesce(level_share(p_broker, c.closed_at, c.mandate_id), commission_share(g));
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

create or replace function record_commission(p_mandate uuid, p_sale_price numeric, p_gross numeric, p_note text default null)
  returns numeric language plpgsql security definer set search_path = public as
$$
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
  select * into prev from deal_commissions where mandate_id = p_mandate for update;
  if found and prev.status = 'vyplatena' then raise exception 'Vyplatená provízia sa už nemení'; end if;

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
  perform audit(case when prev.mandate_id is null then 'commission.recorded' else 'commission.updated' end, 'mandates', p_mandate::text,
    jsonb_build_object('gross', p_gross, 'share', s, 'manual', manual is not null, 'old_gross', prev.gross));
  return s;
end $$;
revoke all on function record_commission(uuid, numeric, numeric, text) from public, anon;
grant execute on function record_commission(uuid, numeric, numeric, text) to authenticated;
