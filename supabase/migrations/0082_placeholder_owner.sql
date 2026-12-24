-- Rozia CRM – 0082: „Majiteľ neurčený (import)“ pre nehnuteľnosti zo starého CRM, ktoré nemajú majiteľa.
-- Nadväzuje na 0002 (clients, mandates), 0033. Pridáva clients.is_placeholder a funkciu set_mandate_client. Bezpečné spustiť opakovane.
--
-- Zástupný klient nemá telefón, e-mail ani dátum narodenia (kontrola), takže sa nedostane do e-mailov, SMS ani narodenín.
-- Zmluvy a dokumenty sa pre nábor so zástupným klientom nevygenerujú, kým maklér nezmení majiteľa na skutočného klienta
-- (funkcia set_mandate_client: len maklér náboru alebo admin, len zo zástupného na skutočného, maklér smie vybrať len svojho klienta).

alter table clients add column if not exists is_placeholder boolean not null default false;
alter table clients drop constraint if exists clients_placeholder_no_contact;
alter table clients add constraint clients_placeholder_no_contact
  check (not is_placeholder or (phone is null and email is null and birth_date is null));
create index if not exists clients_placeholder_idx on clients (is_placeholder) where is_placeholder;

create or replace function set_mandate_client(p_mandate uuid, p_client uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare m mandates; cur clients; nw clients;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into m from mandates where id = p_mandate for update;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if m.anonymized_at is not null then raise exception 'Nábor je anonymizovaný'; end if;
  if app_role() = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
  select * into cur from clients where id = m.client_id;
  if not found or not cur.is_placeholder then raise exception 'Majiteľa možno zmeniť len pri nábore s neurčeným majiteľom'; end if;
  select * into nw from clients where id = p_client;
  if not found or nw.anonymized_at is not null or nw.is_placeholder then raise exception 'Klient neexistuje'; end if;
  if app_role() = 'broker' and nw.owner_id is distinct from auth.uid() then raise exception 'Klient nie je váš'; end if;
  update mandates set client_id = p_client, updated_at = now() where id = p_mandate;
  perform audit('mandate.client_set', 'mandates', p_mandate::text, '{}'::jsonb);
end $$;
revoke all on function set_mandate_client(uuid, uuid) from public, anon;
grant execute on function set_mandate_client(uuid, uuid) to authenticated;
