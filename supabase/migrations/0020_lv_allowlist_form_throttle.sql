-- Rozia CRM – 0020: poistky z auditu 5. 12. 2026.
-- Nadväzuje na 0001 až 0019. Mení save_mandate_lv (z 0015) a pridáva jednu tabuľku a funkciu pre limit formulárov webu.
-- Nič nemaže ani nemení v existujúcich údajoch. Bezpečné spustiť opakovane.
--
-- 1. Údaje z LV: databáza už neodmieta len kľúče „owners“ a „encumbrances“, ale prijme LEN známe polia popisu nehnuteľnosti
--    (rovnaké ako aplikácia, lib/crm/lv.ts storedLvSchema) a odmietne čokoľvek, čo vyzerá ako rodné číslo.
--    Aplikácia to kontroluje tiež; toto je poistka pre prípad chyby v aplikácii alebo priameho volania funkcie.
-- 2. Formuláre webu (ocenenie, kontakt, kariéra, dopyt): limit odoslaní z jednej IP adresy. Server ukladá len HMAC IP adresy
--    (nie adresu samotnú), záznamy staršie ako 1 deň sa mažú pri ďalšom odoslaní. Volá len server servisným kľúčom.

-- ───────── 1. Údaje z LV: zoznam povolených polí ─────────
create or replace function lv_data_ok(p jsonb) returns boolean
  language plpgsql immutable set search_path = public as
$$
declare k text; e jsonb; arr text; allowed text[];
begin
  if p is null or jsonb_typeof(p) <> 'object' or pg_column_size(p) > 16384 then return false; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('lvNo', 'district', 'municipality', 'cadastralArea', 'parcels', 'buildings', 'units') then return false; end if;
  end loop;
  foreach k in array array['lvNo', 'district', 'municipality', 'cadastralArea'] loop
    if p ? k and jsonb_typeof(p -> k) not in ('string', 'null') then return false; end if;
  end loop;
  foreach arr in array array['parcels', 'buildings', 'units'] loop
    if not p ? arr then continue; end if;
    if jsonb_typeof(p -> arr) <> 'array' then return false; end if;
    allowed := case arr
      when 'parcels' then array['register', 'number', 'areaM2', 'kind']
      when 'buildings' then array['supisne', 'parcel', 'description']
      else array['entrance', 'floor', 'number', 'commonShare'] end;
    for e in select jsonb_array_elements(p -> arr) loop
      if jsonb_typeof(e) <> 'object' then return false; end if;
      for k in select jsonb_object_keys(e) loop
        if not (k = any (allowed)) then return false; end if;
        if jsonb_typeof(e -> k) not in ('string', 'number', 'null') then return false; end if;
      end loop;
    end loop;
  end loop;
  -- Rodné číslo (RRMMDD/XXXX, aj s medzerami pri lomke): mesiac 01–12 alebo 51–62 (ženy), deň 01–31.
  if p::text ~ '(^|[^0-9])[0-9]{2}(0[1-9]|1[0-2]|5[1-9]|6[0-2])(0[1-9]|[12][0-9]|3[01]) ?/ ?[0-9]{3,4}([^0-9]|$)' then return false; end if;
  return true;
end $$;
revoke all on function lv_data_ok(jsonb) from public, anon, authenticated;

create or replace function save_mandate_lv(p_mandate uuid, p_data jsonb) returns void
  language plpgsql security definer set search_path = public as
$$
declare m mandates;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into m from mandates where id = p_mandate;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if app_role() = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
  if m.status <> 'aktivny' then raise exception 'Nábor nie je aktívny'; end if;
  if not lv_data_ok(p_data) then raise exception 'Neplatné údaje z LV'; end if;
  insert into mandate_lv (mandate_id, data, updated_by, updated_at)
  values (p_mandate, p_data, auth.uid(), now())
  on conflict (mandate_id) do update set data = excluded.data, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  perform audit('mandate.lv_saved', 'mandates', p_mandate::text, '{}'::jsonb);
end $$;
revoke all on function save_mandate_lv(uuid, jsonb) from public, anon;
grant execute on function save_mandate_lv(uuid, jsonb) to authenticated;

-- ───────── 2. Limit odoslaní formulárov webu ─────────
create table if not exists form_throttle (
  id bigint generated always as identity primary key,
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  at timestamptz not null default now()
);
create index if not exists form_throttle_key on form_throttle (key_hash, at);
create index if not exists form_throttle_at on form_throttle (at);
alter table form_throttle enable row level security; -- žiadna policy = len service role
revoke all on form_throttle from anon, authenticated;

-- Zaznamená odoslanie a vráti true, ak je v limite (najviac p_per_10min za 10 minút a p_per_day za 24 hodín z jedného kľúča).
-- Odoslanie nad limit sa nezaznamená, aby sa blokovanie samo nepredlžovalo.
create or replace function form_throttle_hit(p_key text, p_per_10min int default 5, p_per_day int default 30)
  returns boolean language plpgsql security definer set search_path = public as
$$
declare n10 int; nday int;
begin
  if coalesce(auth.role(), 'service_role') <> 'service_role' then raise exception 'Len server'; end if;
  if p_key is null or p_key !~ '^[0-9a-f]{64}$' then raise exception 'Neplatný kľúč'; end if;
  perform pg_advisory_xact_lock(hashtext('form_throttle:' || p_key));
  delete from form_throttle where at < now() - interval '1 day';
  select count(*) filter (where at >= now() - interval '10 minutes'), count(*) into n10, nday
    from form_throttle where key_hash = p_key;
  if n10 >= greatest(p_per_10min, 1) or nday >= greatest(p_per_day, 1) then return false; end if;
  insert into form_throttle (key_hash) values (p_key);
  return true;
end $$;
revoke all on function form_throttle_hit(text, int, int) from public, anon, authenticated;
grant execute on function form_throttle_hit(text, int, int) to service_role;
