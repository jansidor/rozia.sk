-- Rozia CRM – 0028: sprostredkovateľ v hlavičke zmluvy o sprostredkovaní.
-- Nadväzuje na 0022 (billing_entities). Tabuľku billing_entities čítajú len admin a Financie, no zmluvu generuje aj maklér,
-- preto táto funkcia vráti makléra len údaje, ktoré aj tak patria do hlavičky zmluvy (meno, IČO, sídlo, e-mail, IBAN) pre
-- aktuálneho vystavovateľa provízií. Nič nemení, bezpečné spustiť opakovane.
-- Údaje Jána Sidora (IČO, adresa, IBAN) sa zadávajú v CRM (Financie → Faktúry → vystavovateľ), nie v kóde: repo je verejné.

-- Zápis v registri (živnostenský register u FO, obchodný register u s.r.o.) ako text do hlavičky zmluvy,
-- napr. „zapísaný v živnostenskom registri Okresného úradu Ružomberok, č. 570-14641“. Formulár vystavovateľa ho zatiaľ nemení (zadáva sa SQL).
alter table billing_entities add column if not exists register_note text;

drop function if exists contract_broker();
create function contract_broker() returns table (
  name text, trade_name text, legal_form text, ico text, street text, zip text, city text, email text, iban text, register_note text
) language sql stable security definer set search_path = public as $$
  select e.name, e.trade_name, e.legal_form, e.ico, e.street, e.zip, e.city, e.email, e.iban, e.register_note
  from billing_entities e
  where e.active and e.payouts_issuer
    and e.valid_from <= current_date and (e.valid_to is null or e.valid_to >= current_date)
    and app_role() in ('admin', 'broker', 'finance')
  order by e.valid_from desc
  limit 1
$$;
revoke all on function contract_broker() from public, anon;
grant execute on function contract_broker() to authenticated;
