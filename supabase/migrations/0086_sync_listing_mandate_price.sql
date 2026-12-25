-- Rozia CRM – 0086: cena nehnuteľnosti je rovnaká v inzeráte (crm_listings.price) aj v nábore (mandates.asking_price).
-- Nadväzuje na 0042 a 0085. Mení len dve triggerové funkcie; existujúce údaje a rozdiely cien sa nemenia. Bezpečné spustiť opakovane.
--
-- Zmena ceny v jednom zázname sa v tej istej transakcii prenesie do druhého (obe, alebo žiadna), nech ju zmení maklér ručne, AI alebo admin.
-- Pravidlá:
--  * inzerát bez náboru (mandate_id je null) mení len seba, rovnako nábor bez inzerátu;
--  * nábor, ktorý nie je aktívny (uzavretý, nedohodnutý, archív), alebo anonymizovaný sa neprepisuje (zámok z 0017), zmení sa len inzerát;
--  * inzerát predaný alebo stiahnutý sa z náboru neprepisuje;
--  * „cena dohodou“ v inzeráte cenu náboru nemaže, cena náboru ostáva interná; prázdna cena náboru inzerát nemení;
--  * prepojenie inzerátu s náborom (0085) ceny nezrovnáva.
-- Hotové obchody sa spätne nemenia: provízia ukladá vlastnú predajnú cenu (commissions.sale_price).

create or replace function sync_price_listing_to_mandate() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare m mandates;
begin
  if new.mandate_id is null or new.price is null or new.price_on_request or new.price is not distinct from old.price then return null; end if;
  select * into m from mandates where id = new.mandate_id for update;
  if not found or m.status <> 'aktivny' or m.anonymized_at is not null or m.asking_price is not distinct from new.price then return null; end if;
  update mandates set asking_price = new.price, updated_at = now() where id = m.id;
  perform audit('price.sync', 'mandates', m.id::text, jsonb_build_object('from', 'listing', 'listing', new.id, 'old', m.asking_price, 'new', new.price));
  return null;
end $$;
revoke all on function sync_price_listing_to_mandate() from public, anon, authenticated;
drop trigger if exists crm_listings_sync_price on crm_listings;
create trigger crm_listings_sync_price after update of price, price_on_request on crm_listings
  for each row execute function sync_price_listing_to_mandate();

create or replace function sync_price_mandate_to_listing() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare l crm_listings;
begin
  if new.asking_price is null or new.asking_price <= 0 or new.asking_price is not distinct from old.asking_price then return null; end if;
  select * into l from crm_listings where mandate_id = new.id for update;
  if not found or l.status in ('predany', 'stiahnuty') or (l.price is not distinct from new.asking_price and not l.price_on_request) then return null; end if;
  update crm_listings set price = new.asking_price, price_on_request = false, updated_at = now() where id = l.id;
  perform audit('price.sync', 'crm_listings', l.id::text, jsonb_build_object('from', 'mandate', 'mandate', new.id, 'old', l.price, 'new', new.asking_price));
  return null;
end $$;
revoke all on function sync_price_mandate_to_listing() from public, anon, authenticated;
drop trigger if exists mandates_sync_price on mandates;
create trigger mandates_sync_price after update of asking_price on mandates
  for each row execute function sync_price_mandate_to_listing();
