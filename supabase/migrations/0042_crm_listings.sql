-- Rozia CRM – 0042: Inzeráty (modul CRM), fotky a zverejnenie na portáloch.
-- Nadväzuje na 0002 až 0041. Pridáva tabuľky crm_listings, crm_listing_photos, crm_listing_portals a funkcie. Bezpečné spustiť opakovane.
--
-- Pozor: tabuľka `listings` (0001) patrí verejnému webu rozia.sk. Inzeráty CRM sú zámerne oddelené, nič z nich sa na webe samo nezobrazí.
-- Inzerát vznikne z náboru (maklér, admin) alebo jednorazovým načítaním ponuky z realitynb.sk (admin). Zapisuje sa len cez funkcie s auditom.
-- Aktívne inzeráty sú verejná ponuka kancelárie, preto ich vidia všetci makléri; rozpracované len ich maklér a admin. Mení ich len maklér inzerátu a admin.
-- Fotky ležia v súkromnom buckete crm-listing-photos (bez politík, súbory nahráva a podpisuje server po kontrole prístupu):
--   <inzerát>/<uuid>.jpg a náhľad <inzerát>/<uuid>-m.jpg.
-- Portály: „caka“ = maklér potvrdil zverejnenie, „zverejneny“ = je na portáli (odkaz, počet zobrazení), „chyba“, „stiahnuty“.

-- ───────── 1. Tabuľky ─────────
create table if not exists crm_listings (
  id uuid primary key default gen_random_uuid(),
  mandate_id uuid references mandates (id) on delete set null,
  broker_id uuid references staff (id) on delete set null,
  source text not null default 'rozia' check (source in ('rozia', 'realitynb')),
  source_id text,
  source_url text,
  status text not null default 'rozpracovany' check (status in ('rozpracovany', 'aktivny', 'rezervovany', 'predany', 'stiahnuty')),
  title text not null check (char_length(title) between 1 and 200),
  description text check (char_length(description) <= 10000),
  transaction text not null default 'predaj' check (transaction in ('predaj', 'prenajom')),
  property_type text check (property_type in ('byty', 'domy', 'pozemky', 'komercnepriestory', 'stavby')),
  locality text check (char_length(locality) <= 120),
  street text check (char_length(street) <= 200),
  price numeric(12, 2) check (price > 0),
  price_on_request boolean not null default false,
  area_m2 numeric(10, 2) check (area_m2 > 0),
  land_area_m2 numeric(10, 2) check (land_area_m2 > 0),
  rooms numeric(3, 1) check (rooms > 0),
  floor int check (floor between -5 and 100),
  condition text check (condition in ('povodny', 'ciastocna-rekonstrukcia', 'rekonstrukcia', 'novostavba')),
  energy_class text check (energy_class in ('A0', 'A1', 'A', 'B', 'C', 'D', 'E', 'F', 'G')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((source = 'rozia') = (source_id is null))
);
create unique index if not exists crm_listings_source on crm_listings (source, source_id) where source_id is not null;
create unique index if not exists crm_listings_one_per_mandate on crm_listings (mandate_id) where mandate_id is not null;
create index if not exists crm_listings_status on crm_listings (status, updated_at desc);
create index if not exists crm_listings_broker on crm_listings (broker_id);

create table if not exists crm_listing_photos (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references crm_listings (id) on delete cascade,
  storage_path text not null unique,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists crm_listing_photos_listing on crm_listing_photos (listing_id, position);

create table if not exists crm_listing_portals (
  listing_id uuid not null references crm_listings (id) on delete cascade,
  portal text not null check (portal in ('nehnutelnosti', 'bazos')),
  state text not null check (state in ('caka', 'zverejneny', 'chyba', 'stiahnuty')),
  external_id text,
  external_url text check (char_length(external_url) <= 500),
  views int check (views >= 0),
  views_at timestamptz,
  last_error text,
  confirmed_by uuid references staff (id) on delete set null,
  confirmed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (listing_id, portal)
);
create index if not exists crm_listing_portals_confirmed_by on crm_listing_portals (confirmed_by);

alter table crm_listings enable row level security;
alter table crm_listing_photos enable row level security;
alter table crm_listing_portals enable row level security;
revoke all on crm_listings, crm_listing_photos, crm_listing_portals from anon;
revoke insert, update, delete, truncate on crm_listings, crm_listing_photos, crm_listing_portals from authenticated;

drop policy if exists "crm listings read" on crm_listings;
create policy "crm listings read" on crm_listings for select to authenticated
  using (app_is_admin() or (app_role() = 'broker' and (status <> 'rozpracovany' or broker_id = (select auth.uid()))));
-- Fotky a portály: kto vidí inzerát (vnorený výber podlieha politike vyššie).
drop policy if exists "crm listing photos read" on crm_listing_photos;
create policy "crm listing photos read" on crm_listing_photos for select to authenticated
  using (exists (select 1 from crm_listings l where l.id = listing_id));
drop policy if exists "crm listing portals read" on crm_listing_portals;
create policy "crm listing portals read" on crm_listing_portals for select to authenticated
  using (exists (select 1 from crm_listings l where l.id = listing_id));

-- ───────── 2. Pomocné ─────────
-- Inzerát, ktorý smie volajúci meniť (zamknutý na zápis), inak chyba.
create or replace function editable_listing(p_id uuid) returns crm_listings
  language plpgsql security definer set search_path = public as
$$
declare l crm_listings;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into l from crm_listings where id = p_id for update;
  if not found then raise exception 'Inzerát neexistuje'; end if;
  if not app_is_admin() and l.broker_id is distinct from auth.uid() then raise exception 'Inzerát nie je váš'; end if;
  return l;
end $$;
revoke all on function editable_listing(uuid) from public, anon, authenticated;

-- ───────── 3. Vytvorenie z náboru ─────────
create or replace function create_listing_from_mandate(p_mandate uuid) returns uuid
  language plpgsql security definer set search_path = public as
$$
declare m mandates; v_id uuid;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into m from mandates where id = p_mandate for update;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if not app_is_admin() and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
  select id into v_id from crm_listings where mandate_id = p_mandate;
  if found then return v_id; end if;
  if m.anonymized_at is not null then raise exception 'Nábor je anonymizovaný'; end if;
  if m.status <> 'aktivny' then raise exception 'Nábor nie je aktívny'; end if;
  insert into crm_listings (mandate_id, broker_id, title, transaction, property_type, street, price, area_m2, land_area_m2)
  values (m.id, m.broker_id, left(m.title, 200), m.transaction,
          case when m.property_type = 'chaty' then 'domy'
               when m.property_type in ('byty', 'domy', 'pozemky', 'komercnepriestory', 'stavby') then m.property_type end,
          left(nullif(btrim(coalesce(m.address, '')), ''), 200),
          case when m.asking_price > 0 then m.asking_price end,
          case when m.property_type is distinct from 'pozemky' and m.area_m2 > 0 then m.area_m2 end,
          case when m.property_type = 'pozemky' and m.area_m2 > 0 then m.area_m2 end)
  returning id into v_id;
  perform audit('listing.create', 'crm_listings', v_id::text, jsonb_build_object('mandate', p_mandate));
  return v_id;
end $$;
revoke all on function create_listing_from_mandate(uuid) from public, anon;
grant execute on function create_listing_from_mandate(uuid) to authenticated;

-- ───────── 4. Úprava údajov a stavu ─────────
create or replace function save_listing(p_id uuid, p_data jsonb) returns void
  language plpgsql security definer set search_path = public as
$$
declare
  l crm_listings := editable_listing(p_id);
  d jsonb := coalesce(p_data, '{}'::jsonb);
begin
  begin
    update crm_listings set
      title = btrim(d ->> 'title'),
      description = nullif(btrim(coalesce(d ->> 'description', '')), ''),
      transaction = d ->> 'transaction',
      property_type = nullif(d ->> 'property_type', ''),
      locality = nullif(btrim(coalesce(d ->> 'locality', '')), ''),
      street = nullif(btrim(coalesce(d ->> 'street', '')), ''),
      price = (d ->> 'price')::numeric,
      price_on_request = coalesce((d ->> 'price_on_request')::boolean, false),
      area_m2 = (d ->> 'area_m2')::numeric,
      land_area_m2 = (d ->> 'land_area_m2')::numeric,
      rooms = (d ->> 'rooms')::numeric,
      floor = (d ->> 'floor')::int,
      condition = nullif(d ->> 'condition', ''),
      energy_class = nullif(d ->> 'energy_class', ''),
      updated_at = now()
    where id = l.id;
  exception when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range then
    raise exception 'Skontrolujte údaje inzerátu';
  end;
  perform audit('listing.save', 'crm_listings', l.id::text, '{}'::jsonb);
end $$;
revoke all on function save_listing(uuid, jsonb) from public, anon;
grant execute on function save_listing(uuid, jsonb) to authenticated;

create or replace function set_listing_status(p_id uuid, p_status text) returns void
  language plpgsql security definer set search_path = public as
$$
declare l crm_listings := editable_listing(p_id);
begin
  if p_status is null or p_status not in ('rozpracovany', 'aktivny', 'rezervovany', 'predany', 'stiahnuty') then raise exception 'Neplatný stav inzerátu'; end if;
  if l.status = p_status then return; end if;
  update crm_listings set status = p_status, updated_at = now() where id = l.id;
  -- Čakajúce zverejnenie sa pri predaji, stiahnutí alebo návrate do rozpracovaných ruší, aby sa neodoslalo.
  if p_status in ('rozpracovany', 'predany', 'stiahnuty') then
    delete from crm_listing_portals where listing_id = l.id and state = 'caka';
  end if;
  perform audit('listing.status', 'crm_listings', l.id::text, jsonb_build_object('from', l.status, 'to', p_status));
end $$;
revoke all on function set_listing_status(uuid, text) from public, anon;
grant execute on function set_listing_status(uuid, text) to authenticated;

-- Maklér inzerátu (načítané inzeráty ho nemajú). Pri inzeráte z náboru platí maklér náboru.
create or replace function assign_listing(p_id uuid, p_broker uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare l crm_listings;
begin
  if not coalesce(app_is_admin(), false) then raise exception 'Nedostatočné oprávnenie'; end if;
  l := editable_listing(p_id);
  if l.mandate_id is not null then raise exception 'Makléra určuje nábor'; end if;
  if not exists (select 1 from staff where id = p_broker and active and role in ('broker', 'admin')) then raise exception 'Vyberte makléra'; end if;
  update crm_listings set broker_id = p_broker, updated_at = now() where id = l.id;
  perform audit('listing.assign', 'crm_listings', l.id::text, jsonb_build_object('from', l.broker_id, 'to', p_broker));
end $$;
revoke all on function assign_listing(uuid, uuid) from public, anon;
grant execute on function assign_listing(uuid, uuid) to authenticated;

-- ───────── 5. Fotky ─────────
-- Server zavolá pred nahratím súboru, aby cudzí inzerát ani plný album nevytvoril súbor v úložisku.
create or replace function can_add_listing_photo(p_id uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare l crm_listings := editable_listing(p_id);
begin
  if (select count(*) from crm_listing_photos where listing_id = l.id) >= 30 then raise exception 'Inzerát má už 30 fotiek'; end if;
end $$;
revoke all on function can_add_listing_photo(uuid) from public, anon;
grant execute on function can_add_listing_photo(uuid) to authenticated;

create or replace function add_listing_photo(p_id uuid, p_path text, p_position int default null) returns uuid
  language plpgsql security definer set search_path = public as
$$
declare l crm_listings := editable_listing(p_id); v_id uuid;
begin
  if p_path is null or p_path !~ ('^' || l.id::text || '/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jpg$') then raise exception 'Neplatný súbor'; end if;
  if (select count(*) from crm_listing_photos where listing_id = l.id) >= 30 then raise exception 'Inzerát má už 30 fotiek'; end if;
  insert into crm_listing_photos (listing_id, storage_path, position)
    values (l.id, p_path, coalesce(p_position, (select coalesce(max(position), 0) + 1 from crm_listing_photos where listing_id = l.id)))
    returning id into v_id;
  update crm_listings set updated_at = now() where id = l.id;
  return v_id;
end $$;
revoke all on function add_listing_photo(uuid, text, int) from public, anon;
grant execute on function add_listing_photo(uuid, text, int) to authenticated;

-- p_action: „hlavna“ (fotka pôjde na prvé miesto) alebo „zmazat“.
create or replace function change_listing_photo(p_photo uuid, p_action text) returns void
  language plpgsql security definer set search_path = public as
$$
declare ph crm_listing_photos; l crm_listings;
begin
  select * into ph from crm_listing_photos where id = p_photo;
  if not found then raise exception 'Fotka neexistuje'; end if;
  l := editable_listing(ph.listing_id);
  if p_action = 'hlavna' then
    update crm_listing_photos set position = (select min(position) - 1 from crm_listing_photos where listing_id = l.id) where id = ph.id;
  elsif p_action = 'zmazat' then
    delete from crm_listing_photos where id = ph.id;
  else
    raise exception 'Neplatná akcia';
  end if;
  update crm_listings set updated_at = now() where id = l.id;
end $$;
revoke all on function change_listing_photo(uuid, text) from public, anon;
grant execute on function change_listing_photo(uuid, text) to authenticated;

-- Zmazaná fotka: súbor aj náhľad vymaže denná údržba (fronta z 0029).
create or replace function queue_listing_photo_purge() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  insert into file_purge_queue (bucket, path) values
    ('crm-listing-photos', old.storage_path),
    ('crm-listing-photos', regexp_replace(old.storage_path, '\.jpg$', '-m.jpg'));
  return old;
end $$;
revoke all on function queue_listing_photo_purge() from public, anon, authenticated;
drop trigger if exists crm_listing_photos_purge on crm_listing_photos;
create trigger crm_listing_photos_purge after delete on crm_listing_photos for each row execute function queue_listing_photo_purge();

-- ───────── 6. Portály ─────────
-- p_action:
--   „potvrdit“  – maklér potvrdí zverejnenie (môže byť platené), inzerát musí byť aktívny a kompletný,
--   „zrusit“    – zruší čakajúce zverejnenie,
--   „zapisat“   – inzerát je na portáli: odkaz a počet zobrazení (ručne, kým portál nie je napojený),
--   „stiahnut“  – inzerát už na portáli nie je.
create or replace function set_listing_portal(p_id uuid, p_portal text, p_action text, p_url text default null, p_views int default null) returns void
  language plpgsql security definer set search_path = public as
$$
declare
  l crm_listings := editable_listing(p_id);
  cur crm_listing_portals;
  host text;
  u text := nullif(btrim(coalesce(p_url, '')), '');
begin
  if p_portal is null or p_portal not in ('nehnutelnosti', 'bazos') then raise exception 'Neznámy portál'; end if;
  select * into cur from crm_listing_portals where listing_id = l.id and portal = p_portal for update;

  if p_action = 'potvrdit' then
    if l.status not in ('aktivny', 'rezervovany') then raise exception 'Zverejniť sa dá len aktívny inzerát'; end if;
    if cur.state = 'zverejneny' then raise exception 'Inzerát už na portáli je'; end if;
    if l.description is null or l.locality is null or l.property_type is null or (l.price is null and not l.price_on_request)
       or (l.area_m2 is null and l.land_area_m2 is null)
       or not exists (select 1 from crm_listing_photos where listing_id = l.id) then
      raise exception 'Inzerát nie je kompletný';
    end if;
    insert into crm_listing_portals (listing_id, portal, state, confirmed_by, confirmed_at) values (l.id, p_portal, 'caka', auth.uid(), now())
    on conflict (listing_id, portal) do update
      set state = 'caka', confirmed_by = excluded.confirmed_by, confirmed_at = excluded.confirmed_at, last_error = null,
          external_id = null, external_url = null, views = null, views_at = null, updated_at = now();
  elsif p_action = 'zrusit' then
    delete from crm_listing_portals where listing_id = l.id and portal = p_portal and state in ('caka', 'chyba');
  elsif p_action = 'zapisat' then
    host := case p_portal when 'bazos' then 'bazos\.sk' else 'nehnutelnosti\.sk' end;
    if u is null or char_length(u) > 500 or u !~ ('^https://([a-z0-9-]+\.)*' || host || '/[^[:space:]]*$') then raise exception 'Vložte odkaz na inzerát na tomto portáli'; end if;
    if p_views is not null and p_views < 0 then raise exception 'Neplatný počet zobrazení'; end if;
    insert into crm_listing_portals (listing_id, portal, state, external_url, views, views_at)
      values (l.id, p_portal, 'zverejneny', u, p_views, case when p_views is not null then now() end)
    on conflict (listing_id, portal) do update
      set state = 'zverejneny', external_url = excluded.external_url, last_error = null, updated_at = now(),
          views = coalesce(excluded.views, crm_listing_portals.views),
          views_at = case when excluded.views is not null then now() else crm_listing_portals.views_at end;
  elsif p_action = 'stiahnut' then
    update crm_listing_portals set state = 'stiahnuty', updated_at = now() where listing_id = l.id and portal = p_portal and state = 'zverejneny';
  else
    raise exception 'Neplatná akcia';
  end if;
  perform audit('listing.portal', 'crm_listings', l.id::text, jsonb_build_object('portal', p_portal, 'action', p_action));
end $$;
revoke all on function set_listing_portal(uuid, text, text, text, int) from public, anon;
grant execute on function set_listing_portal(uuid, text, text, text, int) to authenticated;

-- ───────── 7. Načítanie z realitynb.sk (admin) ─────────
-- Existujúci inzerát neprepíše (vráti null), takže načítanie sa dá bezpečne zopakovať.
create or replace function import_listing(p_source_id text, p_url text, p_status text, p_data jsonb) returns uuid
  language plpgsql security definer set search_path = public as
$$
declare v_id uuid;
begin
  if not coalesce(app_is_admin(), false) then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_source_id is null or p_source_id !~ '^\d{1,9}$' or p_url is null or p_url !~ '^https://www\.realitynb\.sk/detail/\d+/[a-z0-9-]*/?$'
     or p_status is null or p_status not in ('aktivny', 'rezervovany') then
    raise exception 'Skontrolujte údaje inzerátu';
  end if;
  insert into crm_listings (source, source_id, source_url, status, title) values ('realitynb', p_source_id, p_url, p_status, 'Načítava sa')
    on conflict (source, source_id) where source_id is not null do nothing returning id into v_id;
  if v_id is null then return null; end if;
  perform save_listing(v_id, p_data);
  perform audit('listing.import', 'crm_listings', v_id::text, jsonb_build_object('source_id', p_source_id));
  return v_id;
end $$;
revoke all on function import_listing(text, text, text, jsonb) from public, anon;
grant execute on function import_listing(text, text, text, jsonb) to authenticated;

-- ───────── 8. Nábor → inzerát ─────────
-- Odovzdanie kolegovi presunie aj inzerát, predaj ho označí za predaný, nedohodnutý alebo archivovaný nábor ho stiahne.
-- Anonymizácia navyše zmaže ulicu, popis a fotky.
create or replace function sync_listing_with_mandate() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare v_status text;
begin
  v_status := case when new.status is distinct from old.status then
                case new.status when 'predany' then 'predany' when 'nedohodnuty' then 'stiahnuty' when 'archiv' then 'stiahnuty' end
              end;
  if new.broker_id is distinct from old.broker_id then
    update crm_listings set broker_id = new.broker_id, updated_at = now() where mandate_id = new.id;
  end if;
  if v_status is not null then
    update crm_listings set status = v_status, updated_at = now() where mandate_id = new.id and status is distinct from v_status;
    delete from crm_listing_portals p using crm_listings l where l.id = p.listing_id and l.mandate_id = new.id and p.state = 'caka';
  end if;
  if new.anonymized_at is not null and old.anonymized_at is null then
    delete from crm_listing_photos p using crm_listings l where l.id = p.listing_id and l.mandate_id = new.id;
    update crm_listings set title = 'Anonymizovaný inzerát', street = null, description = null, updated_at = now(),
                            status = case when status = 'predany' then status else 'stiahnuty' end
     where mandate_id = new.id;
  end if;
  return null;
end $$;
revoke all on function sync_listing_with_mandate() from public, anon, authenticated;
drop trigger if exists mandates_sync_listing on mandates;
create trigger mandates_sync_listing after update of broker_id, status, anonymized_at on mandates
  for each row execute function sync_listing_with_mandate();
