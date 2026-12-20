-- Rozia CRM – 0041: viac vystavovateľov faktúr naraz (NajBývanie s. r. o., NajBývanie Ružomberok s. r. o., Ján Sidor SZČO).
-- Nadväzuje na 0022. Platnosť vystavovateľa od-do ostáva, ale viac záznamov môže platiť súčasne (rôzne IČO).
--   * Číselné rady (FA, DB) sa už viedli podľa vystavovateľa a roka; číslo faktúry je preto jedinečné len u vystavovateľa
--     (FA20260001 môže mať každý vystavovateľ), nie v celej tabuľke.
--   * issue_invoice dostane voliteľný parameter p_entity. Bez neho sa použije jediný platný vystavovateľ; ak ich platí viac,
--     funkcia vyžiada výber („Vyberte vystavovateľa“). Faktúra nesie snímku vybraného vystavovateľa.
-- Nič nemení v existujúcich dátach, bezpečné spustiť opakovane. DIČ, IČ DPH ani IBAN firiem sa tu nenastavujú (zadáva ich admin v CRM).

alter table invoices drop constraint if exists invoices_number_key;
create unique index if not exists invoices_entity_number on invoices (entity_id, number);

drop function if exists issue_invoice(uuid, text);

create or replace function issue_invoice(p_mandate uuid, p_description text default null, p_entity uuid default null) returns uuid
  language plpgsql security definer set search_path = public as
$$
declare
  m mandates; c deal_commissions; cl clients; e billing_entities; f invoices;
  today date := (now() at time zone 'Europe/Bratislava')::date;
  taxable date; v boolean; rate numeric; net numeric; vat numeric; num text; inv uuid := gen_random_uuid();
  descr text := nullif(btrim(coalesce(p_description, '')), ''); n_valid int;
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
  -- Vystavovateľov môže platiť viac naraz (s. r. o. aj SZČO). Bez výberu sa použije jediný platný, inak treba vybrať.
  select count(*) into n_valid from billing_entities
    where active and valid_from <= today and (valid_to is null or valid_to >= today);
  if p_entity is null then
    if n_valid = 0 then raise exception 'Nie je nastavený vystavovateľ'; end if;
    if n_valid > 1 then raise exception 'Vyberte vystavovateľa'; end if;
  end if;
  select * into e from billing_entities
    where active and valid_from <= today and (valid_to is null or valid_to >= today)
      and (p_entity is null or id = p_entity)
    order by valid_from desc limit 1;
  if not found then raise exception 'Vystavovateľ nie je platný'; end if;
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
revoke all on function issue_invoice(uuid, text, uuid) from public, anon;
grant execute on function issue_invoice(uuid, text, uuid) to authenticated;
