-- Rozia CRM – 0090: príprava exportu inzerátov na Nehnutelnosti.sk (import United Classifieds).
-- Nadväzuje na 0042 a 0043. Pridáva stĺpce a tri funkcie, existujúce údaje nemení. Bezpečné spustiť opakovane.
--
-- Portál si ponuku sťahuje ako jeden súbor (raz za 12 hodín), Rozia ho vystaví, až keď je na serveri nastavené NEHNUTELNOSTI_FEED_KEY.
-- crm_listings.nehnutelnosti = údaje, ktoré portál vyžaduje navyše (druh, lokalita z číselníka, rok výstavby, siete…), kódy z číselníkov portálu.
-- crm_listing_photos.is_ai / is_visual = povinné označenie fotiek upravených AI a vizualizácií.
-- crm_listing_portals.exported_at = kedy portál naposledy dostal inzerát v súbore; ručne vložené inzeráty ho nemajú a do súboru nejdú (vznikli by dvojmo).

alter table crm_listings add column if not exists nehnutelnosti jsonb not null default '{}'::jsonb;
alter table crm_listing_photos add column if not exists is_ai boolean not null default false;
alter table crm_listing_photos add column if not exists is_visual boolean not null default false;
alter table crm_listing_portals add column if not exists exported_at timestamptz;

-- Tvar údajov: len známe kľúče a jednoduché hodnoty. Číselníky a príslušnosť ulice k obci kontroluje server (lib/crm/nehnutelnosti.ts).
create or replace function neh_data_ok(p jsonb) returns boolean
  language sql immutable set search_path = public as
$$
  select case when p is null or jsonb_typeof(p) <> 'object' or pg_column_size(p) > 4000 then false else not exists (
    select 1 from jsonb_each(p) e(k, v) where not coalesce(case
      when k in ('category', 'state', 'position', 'ownership', 'ground_type', 'equip_type', 'house_type', 'territory', 'floors', 'sublevels',
                 'year_built', 'year_renovated', 'town_id', 'part_id', 'street_id') then jsonb_typeof(v) = 'number' and v::text ~ '^\d{1,9}$'
      when k = 'building_area' then jsonb_typeof(v) = 'number' and v::text ~ '^\d{1,7}(\.\d{1,2})?$'
      when k in ('building_type', 'water', 'electric', 'gas', 'sewage', 'estate', 'heating') then
        jsonb_typeof(v) = 'array' and v::text ~ '^\[\d{1,6}(, \d{1,6}){0,19}\]$'
      when k in ('no_energy_cert', 'show_street') then jsonb_typeof(v) = 'boolean'
      when k = 'price_note' then jsonb_typeof(v) = 'string' and char_length(v #>> '{}') between 1 and 200
      else false end, false)) end
$$;
revoke all on function neh_data_ok(jsonb) from public, anon, authenticated;
alter table crm_listings drop constraint if exists crm_listings_nehnutelnosti_ok;
alter table crm_listings add constraint crm_listings_nehnutelnosti_ok check (neh_data_ok(nehnutelnosti));

create or replace function save_listing_nehnutelnosti(p_id uuid, p_data jsonb) returns void
  language plpgsql security definer set search_path = public as
$$
declare l crm_listings := editable_listing(p_id);
begin
  if not neh_data_ok(p_data) then raise exception 'Skontrolujte údaje inzerátu'; end if;
  update crm_listings set nehnutelnosti = p_data, updated_at = now() where id = l.id;
  perform audit('listing.nehnutelnosti', 'crm_listings', l.id::text);
end $$;
revoke all on function save_listing_nehnutelnosti(uuid, jsonb) from public, anon;
grant execute on function save_listing_nehnutelnosti(uuid, jsonb) to authenticated;

create or replace function set_listing_photo_flags(p_photo uuid, p_ai boolean, p_visual boolean) returns void
  language plpgsql security definer set search_path = public as
$$
declare ph crm_listing_photos; l crm_listings;
begin
  select * into ph from crm_listing_photos where id = p_photo;
  if not found then raise exception 'Fotka neexistuje'; end if;
  l := editable_listing(ph.listing_id);
  update crm_listing_photos set is_ai = coalesce(p_ai, false), is_visual = coalesce(p_visual, false) where id = ph.id;
  update crm_listings set updated_at = now() where id = l.id;
end $$;
revoke all on function set_listing_photo_flags(uuid, boolean, boolean) from public, anon;
grant execute on function set_listing_photo_flags(uuid, boolean, boolean) to authenticated;

-- Server zapíše, ktoré inzeráty portál dostal v súbore (len servisný kľúč).
create or replace function mark_portal_exported(p_portal text, p_ids uuid[]) returns void
  language sql security definer set search_path = public as
$$ update crm_listing_portals set exported_at = now() where portal = p_portal and listing_id = any(p_ids) and state in ('caka', 'zverejneny') $$;
revoke all on function mark_portal_exported(text, uuid[]) from public, anon, authenticated;
grant execute on function mark_portal_exported(text, uuid[]) to service_role;
