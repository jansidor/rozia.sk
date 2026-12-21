-- Rozia CRM – 0043: denná kontrola ponuky na realitynb.sk (modul Inzeráty).
-- Nadväzuje na 0042. Pridáva stĺpce web_* do crm_listings a funkcie. Existujúce údaje inzerátov sa nemenia. Bezpečné spustiť opakovane.
--
-- Denná úloha /api/cron/offer/ (servisný kľúč) načíta nové ponuky a pri známych zapíše, čo je práve na webe.
-- Údaje inzerátu sama neprepíše: ak sa cena alebo stav na webe zmení a líši sa od Rozie, inzerát sa označí (web_changed_at)
-- a maklér inzerátu alebo admin zmenu prevezme, alebo ponechá údaje v Rozii.
-- Prvá kontrola inzerátu len zapamätá cenu z webu (maklér ju mohol medzitým doplniť). Predaná alebo zmiznutá ponuka sa označí vždy.

-- ───────── 1. Stĺpce a druh upozornenia ─────────
alter table crm_listings add column if not exists web_status text check (web_status in ('aktivny', 'rezervovany', 'predany', 'stiahnuty'));
alter table crm_listings add column if not exists web_price numeric(12, 2) check (web_price > 0);
alter table crm_listings add column if not exists web_price_on_request boolean;   -- null = cena na webe nie je známa
alter table crm_listings add column if not exists web_checked_at timestamptz;
alter table crm_listings add column if not exists web_changed_at timestamptz;     -- nevyriešená zmena
create index if not exists crm_listings_web_changed on crm_listings (web_changed_at) where web_changed_at is not null;

alter table notifications drop constraint if exists notifications_kind_check;
alter table notifications add constraint notifications_kind_check
  check (kind in ('dopyt', 'krok', 'provizia', 'dobropis', 'faktura', 'pravnik', 'inzerat'));

-- ───────── 2. Zápis údajov inzerátu (spoločný pre formulár a načítanie) ─────────
create or replace function apply_listing_data(p_id uuid, p_data jsonb) returns void
  language plpgsql security definer set search_path = public as
$$
declare d jsonb := coalesce(p_data, '{}'::jsonb);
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
  where id = p_id;
exception when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range then
  raise exception 'Skontrolujte údaje inzerátu';
end $$;
revoke all on function apply_listing_data(uuid, jsonb) from public, anon, authenticated;

create or replace function save_listing(p_id uuid, p_data jsonb) returns void
  language plpgsql security definer set search_path = public as
$$
declare l crm_listings := editable_listing(p_id);
begin
  perform apply_listing_data(l.id, p_data);
  perform audit('listing.save', 'crm_listings', l.id::text, '{}'::jsonb);
end $$;
revoke all on function save_listing(uuid, jsonb) from public, anon;
grant execute on function save_listing(uuid, jsonb) to authenticated;

-- ───────── 3. Načítanie ponuky (admin v CRM, denná úloha) ─────────
create or replace function insert_web_listing(p_source_id text, p_url text, p_status text, p_data jsonb) returns uuid
  language plpgsql security definer set search_path = public as
$$
declare v_id uuid;
begin
  if p_source_id is null or p_source_id !~ '^\d{1,9}$' or p_url is null or p_url !~ '^https://www\.realitynb\.sk/detail/\d+/[a-z0-9-]*/?$'
     or p_status is null or p_status not in ('aktivny', 'rezervovany') then
    raise exception 'Skontrolujte údaje inzerátu';
  end if;
  insert into crm_listings (source, source_id, source_url, status, title) values ('realitynb', p_source_id, p_url, p_status, 'Načítava sa')
    on conflict (source, source_id) where source_id is not null do nothing returning id into v_id;
  if v_id is null then return null; end if;
  perform apply_listing_data(v_id, p_data);
  update crm_listings set web_status = status, web_price = price, web_checked_at = now(),
         web_price_on_request = case when price is not null or price_on_request then price_on_request end
   where id = v_id;
  perform audit('listing.import', 'crm_listings', v_id::text, jsonb_build_object('source_id', p_source_id));
  return v_id;
end $$;
revoke all on function insert_web_listing(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function insert_web_listing(text, text, text, jsonb) to service_role;

create or replace function import_listing(p_source_id text, p_url text, p_status text, p_data jsonb) returns uuid
  language plpgsql security definer set search_path = public as
$$
begin
  if not coalesce(app_is_admin(), false) then raise exception 'Nedostatočné oprávnenie'; end if;
  return insert_web_listing(p_source_id, p_url, p_status, p_data);
end $$;
revoke all on function import_listing(text, text, text, jsonb) from public, anon;
grant execute on function import_listing(text, text, text, jsonb) to authenticated;

-- Fotka načítaná dennou úlohou. Len ponuka z webu, ktorú ešte nikto neprevzal.
create or replace function add_web_listing_photo(p_id uuid, p_path text, p_position int) returns void
  language plpgsql security definer set search_path = public as
$$
begin
  perform 1 from crm_listings where id = p_id and source = 'realitynb' and broker_id is null for update;
  if not found then raise exception 'Inzerát neexistuje'; end if;
  if p_path is null or p_path !~ ('^' || p_id::text || '/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jpg$') then raise exception 'Neplatný súbor'; end if;
  if (select count(*) from crm_listing_photos where listing_id = p_id) >= 30 then raise exception 'Inzerát má už 30 fotiek'; end if;
  insert into crm_listing_photos (listing_id, storage_path, position) values (p_id, p_path, p_position);
end $$;
revoke all on function add_web_listing_photo(uuid, text, int) from public, anon, authenticated;
grant execute on function add_web_listing_photo(uuid, text, int) to service_role;

-- ───────── 4. Zápis dennej kontroly ─────────
-- p_items: [{"id": "428", "status": "aktivny", "price": 199900, "on_request": false}]; on_request null = cenu sa nepodarilo zistiť.
-- p_complete: zoznam z webu je dôveryhodný, takže ponuka, ktorá v ňom chýba, už na webe nie je.
-- p_new: počet práve načítaných nových ponúk (jedno upozornenie pre adminov).
create or replace function sync_web_listings(p_items jsonb, p_complete boolean, p_new int default 0) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare
  l crm_listings; i jsonb; v_status text; v_price numeric; v_req boolean; v_known boolean; v_news boolean; v_differs boolean;
  n_checked int := 0; n_changed int := 0;
  closed constant text[] := array['predany', 'stiahnuty'];
begin
  for l in select * from crm_listings where source = 'realitynb' order by id for update loop
    select x into i from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) x where x ->> 'id' = l.source_id limit 1;
    if i is null and not coalesce(p_complete, false) then continue; end if;
    v_status := coalesce(i ->> 'status', 'stiahnuty');
    v_known := (i ->> 'on_request') is not null;
    v_price := case when v_known then (i ->> 'price')::numeric else l.web_price end;
    v_req := case when v_known then (i ->> 'on_request')::boolean else l.web_price_on_request end;

    v_news := case when l.web_checked_at is null then v_status = any (closed)
                   else v_status is distinct from l.web_status
                     or (l.web_price_on_request is not null and (v_price is distinct from l.web_price or v_req is distinct from l.web_price_on_request)) end;
    -- Predaný a stiahnutý je pre Roziu to isté (ponuka skončila); cena sa pri skončenej ponuke neporovnáva.
    v_differs := case when v_status = any (closed) or l.status = any (closed) then not (v_status = any (closed) and l.status = any (closed))
                      else v_status <> l.status or (v_req is not null and (v_price is distinct from l.price or v_req <> l.price_on_request)) end;

    update crm_listings set web_status = v_status, web_price = v_price, web_price_on_request = v_req, web_checked_at = now(),
           web_changed_at = case when not v_differs then null when v_news then now() else web_changed_at end
     where id = l.id;
    n_checked := n_checked + 1;
    if v_news and v_differs then
      n_changed := n_changed + 1;
      perform notify_staff(l.broker_id, 'inzerat', 'Zmena na webe: ' || left(l.title, 150), '/crm/inzeraty/' || l.id || '/');
    end if;
  end loop;
  if p_new > 0 then
    perform notify_staff(null, 'inzerat', 'Nové ponuky z realitynb.sk: ' || p_new || '. Priraďte im maklérov.', '/crm/inzeraty/');
  end if;
  return jsonb_build_object('checked', n_checked, 'changed', n_changed);
end $$;
revoke all on function sync_web_listings(jsonb, boolean, int) from public, anon, authenticated;
grant execute on function sync_web_listings(jsonb, boolean, int) to service_role;

-- ───────── 5. Vyriešenie zmeny (maklér inzerátu, admin) ─────────
-- p_take: true = prevziať cenu a stav z webu, false = ponechať údaje v Rozii.
create or replace function resolve_web_change(p_id uuid, p_take boolean) returns void
  language plpgsql security definer set search_path = public as
$$
declare l crm_listings := editable_listing(p_id);
begin
  if l.web_changed_at is null then return; end if;
  if coalesce(p_take, false) then
    if l.web_status in ('aktivny', 'rezervovany') and l.web_price_on_request is not null then
      update crm_listings set price = web_price, price_on_request = web_price_on_request, updated_at = now() where id = l.id;
    end if;
    perform set_listing_status(l.id, l.web_status);
  end if;
  update crm_listings set web_changed_at = null where id = l.id;
  perform audit('listing.web_change', 'crm_listings', l.id::text,
                jsonb_build_object('take', coalesce(p_take, false), 'web_status', l.web_status, 'web_price', l.web_price, 'price', l.price));
end $$;
revoke all on function resolve_web_change(uuid, boolean) from public, anon;
grant execute on function resolve_web_change(uuid, boolean) to authenticated;
