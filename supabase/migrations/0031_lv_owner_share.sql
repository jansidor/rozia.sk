-- 0031: LV uložené k náboru smie mať aj podiel klienta (ownerShare, napr. 1/2) a počet vlastníkov (ownerCount), bez mien.
-- Slúži na vyplnenie „v podiele“ a „podielový spoluvlastník“ v rezervačnej dohode. Rodné čísla sa naďalej odmietajú.
create or replace function lv_data_ok(p jsonb) returns boolean
  language plpgsql immutable set search_path = public as
$$
declare k text; e jsonb; arr text; allowed text[];
begin
  if p is null or jsonb_typeof(p) <> 'object' or pg_column_size(p) > 16384 then return false; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('lvNo', 'district', 'municipality', 'cadastralArea', 'parcels', 'buildings', 'units', 'ownerShare', 'ownerCount') then return false; end if;
  end loop;
  foreach k in array array['lvNo', 'district', 'municipality', 'cadastralArea'] loop
    if p ? k and jsonb_typeof(p -> k) not in ('string', 'null') then return false; end if;
  end loop;
  if p ? 'ownerShare' and (jsonb_typeof(p -> 'ownerShare') not in ('string', 'null')
     or (jsonb_typeof(p -> 'ownerShare') = 'string' and (p ->> 'ownerShare') !~ '^[0-9]{1,9}/[0-9]{1,9}$')) then return false; end if;
  if p ? 'ownerCount' and (jsonb_typeof(p -> 'ownerCount') not in ('number', 'null')
     or (jsonb_typeof(p -> 'ownerCount') = 'number' and ((p ->> 'ownerCount') !~ '^[0-9]{1,2}$'))) then return false; end if;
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

-- Audit vygenerovania rezervačnej dohody a preberacieho protokolu (rovnako ako log_contract_generated pri zmluve o sprostredkovaní).
create or replace function log_document_generated(p_mandate uuid, p_code text) returns void
  language plpgsql security definer set search_path = public as
$$
declare m mandates;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into m from mandates where id = p_mandate;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if app_role() = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
  if m.anonymized_at is not null then raise exception 'Nábor je anonymizovaný'; end if;
  if p_code is null or p_code !~ '^((trojdohoda|express-dohoda)-(byt|dom|pozemok|stavba)|preberaci-protokol-predaj)$' then
    raise exception 'Šablóna neexistuje';
  end if;
  perform audit('document.generated', 'mandates', p_mandate::text, jsonb_build_object('template', p_code));
end $$;
revoke all on function log_document_generated(uuid, text) from public, anon;
grant execute on function log_document_generated(uuid, text) to authenticated;
