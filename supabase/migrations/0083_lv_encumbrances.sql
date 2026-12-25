-- Rozia CRM – 0083: LV uložené k náboru smie niesť aj ťarchy z časti C LV (pole `encumbrances`, pole textov), aby ich Rozia vedela doplniť do zmlúv.
-- Nadväzuje na 0073 (0081 a 0082 sú iné migrácie). Mení len kontrolu lv_data_ok: pribudne voliteľné pole encumbrances
-- (pole najviac 12 textov po najviac 400 znakov). Ostatné polia, zákaz rodných čísel a tvar údajov sú rovnaké ako doteraz.
-- Nič nemaže ani nemení v existujúcich údajoch. Bezpečné spustiť opakovane.
-- Najprv staging, potom prod (po novom potvrdení Radovana), až potom zlúčiť PR.

create or replace function lv_data_ok(p jsonb) returns boolean
  language plpgsql immutable set search_path = public as
$$
declare k text; e jsonb; arr text; allowed text[];
begin
  if p is null or jsonb_typeof(p) <> 'object' or pg_column_size(p) > 16384 then return false; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('lvNo', 'district', 'municipality', 'cadastralArea', 'parcels', 'buildings', 'units', 'ownerShare', 'ownerCount', 'landLvNo', 'buildingLvNo', 'landShare', 'buildingShare', 'asOf', 'asOfByLv', 'encumbrances') then return false; end if;
  end loop;
  foreach k in array array['lvNo', 'district', 'municipality', 'cadastralArea', 'landLvNo', 'buildingLvNo'] loop
    if p ? k and jsonb_typeof(p -> k) not in ('string', 'null') then return false; end if;
  end loop;
  if p ? 'ownerShare' and (jsonb_typeof(p -> 'ownerShare') not in ('string', 'null')
     or (jsonb_typeof(p -> 'ownerShare') = 'string' and (p ->> 'ownerShare') !~ '^[0-9]{1,9}/[0-9]{1,9}$')) then return false; end if;
  foreach k in array array['landShare', 'buildingShare'] loop
    if p ? k and (jsonb_typeof(p -> k) not in ('string', 'null')
       or (jsonb_typeof(p -> k) = 'string' and (p ->> k) !~ '^[0-9]{1,9}/[0-9]{1,9}$')) then return false; end if;
  end loop;
  if p ? 'asOf' and (jsonb_typeof(p -> 'asOf') not in ('string', 'null')
     or (jsonb_typeof(p -> 'asOf') = 'string' and (p ->> 'asOf') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')) then return false; end if;
  if p ? 'asOfByLv' then
    if jsonb_typeof(p -> 'asOfByLv') <> 'array' or jsonb_array_length(p -> 'asOfByLv') > 6 then return false; end if;
    for e in select jsonb_array_elements(p -> 'asOfByLv') loop
      if jsonb_typeof(e) <> 'object' then return false; end if;
      for k in select jsonb_object_keys(e) loop
        if k not in ('lvNo', 'asOf') then return false; end if;
      end loop;
      if jsonb_typeof(e -> 'lvNo') <> 'string' or length(e ->> 'lvNo') > 40 then return false; end if;
      if e ? 'asOf' and (jsonb_typeof(e -> 'asOf') not in ('string', 'null')
         or (jsonb_typeof(e -> 'asOf') = 'string' and (e ->> 'asOf') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')) then return false; end if;
    end loop;
  end if;
  if p ? 'encumbrances' then
    if jsonb_typeof(p -> 'encumbrances') <> 'array' or jsonb_array_length(p -> 'encumbrances') > 12 then return false; end if;
    for e in select jsonb_array_elements(p -> 'encumbrances') loop
      if jsonb_typeof(e) <> 'string' or length(e #>> '{}') > 400 then return false; end if;
    end loop;
  end if;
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
