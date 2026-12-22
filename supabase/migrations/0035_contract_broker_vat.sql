-- Rozia CRM – 0035: sprostredkovateľ v zmluvách vracia aj to, či je k dnešnému dňu platiteľom DPH.
-- Nadväzuje na 0028 (contract_broker) a 0022 (billing_entities.vat_payer_from). Zmluva o sprostredkovaní potom podľa toho
-- ponechá len správnu vetu o DPH („nie je platiteľom DPH“ / „je platiteľom DPH“). Bez tejto migrácie CRM vetu nechá na ručný výber.
-- Nič nemení v dátach, bezpečné spustiť opakovane.

drop function if exists contract_broker();
create function contract_broker() returns table (
  name text, trade_name text, legal_form text, ico text, street text, zip text, city text, email text, iban text, register_note text, vat_payer boolean
) language sql stable security definer set search_path = public as $$
  select e.name, e.trade_name, e.legal_form, e.ico, e.street, e.zip, e.city, e.email, e.iban, e.register_note,
    (e.vat_payer_from is not null and e.vat_payer_from <= current_date) as vat_payer
  from billing_entities e
  where e.active and e.payouts_issuer
    and e.valid_from <= current_date and (e.valid_to is null or e.valid_to >= current_date)
    and app_role() in ('admin', 'broker', 'finance')
  order by e.valid_from desc
  limit 1
$$;
revoke all on function contract_broker() from public, anon;
grant execute on function contract_broker() to authenticated;
