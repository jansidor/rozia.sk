-- Rozia CRM – 0061: úprava, zmazanie a anonymizácia klienta.
-- Prístup ako doteraz: maklér len svojich klientov, admin všetkých. Všetko ide cez funkcie (security definer), každá zapíše záznam do auditu
-- (do auditu idú len názvy zmenených polí, nie osobné údaje). Existujúce pravidlá uchovávania (0005, 0007) sa neobchádzajú:
-- klient, ktorý má nábor, dokument alebo faktúru, sa zmazať ani anonymizovať nedá, tie rieši automatický archív po lehote.
-- Bezpečné spustiť opakovane.

-- Čo klienta viaže (na rozhodnutie, či ho možno zmazať alebo anonymizovať). Vidí ho ten, kto klienta vidí.
create or replace function client_links(p_client uuid) returns jsonb
  language plpgsql stable security definer set search_path = public as
$$
declare c clients;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into c from clients where id = p_client;
  if not found or (app_role() = 'broker' and c.owner_id is distinct from auth.uid()) then raise exception 'Klient neexistuje'; end if;
  return jsonb_build_object(
    'mandates', (select count(*) from mandates where client_id = p_client),
    'live_mandates', (select count(*) from mandates where client_id = p_client and anonymized_at is null),
    'documents', (select count(*) from client_documents where client_id = p_client),
    'invoices', (select count(*) from invoices where client_id = p_client),
    'valuations', (select count(*) from valuations where client_id = p_client));
end $$;
revoke all on function client_links(uuid) from public, anon;
grant execute on function client_links(uuid) to authenticated;

-- Úprava údajov klienta s kontrolou duplicity v celej kancelárii (rovnaká ako pri pridaní a importe, 0050).
create or replace function update_client(p_client uuid, p_name text, p_phone text, p_email text, p_address text, p_is_company boolean, p_company text)
  returns void
  language plpgsql security definer set search_path = public as
$$
declare
  c clients; n text := left(btrim(coalesce(p_name, '')), 200);
  ph text := nullif(left(btrim(coalesce(p_phone, '')), 40), ''); em text := nullif(left(btrim(coalesce(p_email, '')), 254), '');
  ad text := nullif(left(btrim(coalesce(p_address, '')), 300), ''); co text := nullif(left(btrim(coalesce(p_company, '')), 200), '');
  isco boolean := coalesce(p_is_company, false); changed text[] := '{}';
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  perform pg_advisory_xact_lock(hashtext('client_import'));
  select * into c from clients where id = p_client for update;
  if not found or (app_role() = 'broker' and c.owner_id is distinct from auth.uid()) then raise exception 'Klient neexistuje'; end if;
  if c.anonymized_at is not null then raise exception 'Klient je anonymizovaný'; end if;
  if n = '' then raise exception 'Zadajte meno klienta'; end if;
  if norm_email(em) is null and norm_phone(ph) is null then raise exception 'Zadajte telefón alebo e-mail klienta'; end if;
  if (norm_email(em) is not null and norm_email(em) is distinct from norm_email(c.email))
     or (norm_phone(ph) is not null and norm_phone(ph) is distinct from norm_phone(c.phone)) then
    if exists (select 1 from clients k where k.id <> p_client and k.anonymized_at is null
                 and ((norm_email(em) is not null and norm_email(k.email) = norm_email(em))
                   or (norm_phone(ph) is not null and norm_phone(k.phone) = norm_phone(ph)))) then
      raise exception 'Tento telefón alebo e-mail už v kancelárii eviduje iný klient';
    end if;
  end if;
  if not isco then co := null; end if;
  if n is distinct from c.full_name then changed := array_append(changed, 'full_name'); end if;
  if ph is distinct from c.phone then changed := array_append(changed, 'phone'); end if;
  if em is distinct from c.email then changed := array_append(changed, 'email'); end if;
  if ad is distinct from c.address then changed := array_append(changed, 'address'); end if;
  if isco is distinct from coalesce(c.is_company, false) then changed := array_append(changed, 'is_company'); end if;
  if co is distinct from c.company_name then changed := array_append(changed, 'company_name'); end if;
  if cardinality(changed) = 0 then return; end if;
  update clients set full_name = n, phone = ph, email = em, address = ad, is_company = isco, company_name = co, updated_at = now() where id = p_client;
  perform audit('client.updated', 'clients', p_client::text, jsonb_build_object('fields', changed));
end $$;
revoke all on function update_client(uuid, text, text, text, text, boolean, text) from public, anon;
grant execute on function update_client(uuid, text, text, text, text, boolean, text) to authenticated;

-- Zmazanie: len klient bez náborov, dokumentov, faktúr a ocenení. Poznámky, kritériá, dopyty a úlohy klienta sa zmažú s ním.
create or replace function delete_client(p_client uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare c clients; l jsonb;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into c from clients where id = p_client for update;
  if not found or (app_role() = 'broker' and c.owner_id is distinct from auth.uid()) then raise exception 'Klient neexistuje'; end if;
  l := client_links(p_client);
  if (l ->> 'mandates')::int + (l ->> 'documents')::int + (l ->> 'invoices')::int + (l ->> 'valuations')::int > 0 then
    raise exception 'Klienta nemožno zmazať, má nábory, dokumenty, faktúry alebo ocenenia';
  end if;
  delete from clients where id = p_client;
  perform audit('client.deleted', 'clients', p_client::text, jsonb_build_object('source', c.source, 'anonymized', c.anonymized_at is not null));
end $$;
revoke all on function delete_client(uuid) from public, anon;
grant execute on function delete_client(uuid) to authenticated;

-- Anonymizácia na žiadosť: pre klienta, ktorého nemožno zmazať len pre ocenenia z kalkulačky (rovnako ako anonymize_stale_leads, 0007).
-- Klient s živým náborom, dokumentom alebo faktúrou sa anonymizuje až automaticky po lehote archívu (0005).
create or replace function anonymize_client(p_client uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare c clients; l jsonb;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into c from clients where id = p_client for update;
  if not found or (app_role() = 'broker' and c.owner_id is distinct from auth.uid()) then raise exception 'Klient neexistuje'; end if;
  if c.anonymized_at is not null then raise exception 'Klient je anonymizovaný'; end if;
  l := client_links(p_client);
  if (l ->> 'live_mandates')::int + (l ->> 'documents')::int + (l ->> 'invoices')::int > 0 then
    raise exception 'Klienta nemožno anonymizovať, má nábor, dokumenty alebo faktúry';
  end if;
  update valuations set payload = '{}', status = 'archiv' where client_id = p_client;
  delete from client_notes where client_id = p_client;
  update clients set full_name = 'Anonymizovaný klient', phone = null, email = null, address = null, birth_date = null, company_name = null,
         anonymized_at = now(), updated_at = now() where id = p_client;
  perform audit('client.anonymized', 'clients', p_client::text, jsonb_build_object('by', auth.uid()));
end $$;
revoke all on function anonymize_client(uuid) from public, anon;
grant execute on function anonymize_client(uuid) to authenticated;
