-- Rozia CRM – 0062: šifrovanie dokumentov v úložisku (údaje o šifrovaní súboru).
-- Nadväzuje na 0002 až 0061. Nič nemaže ani nemení v existujúcich údajoch (staré súbory ostávajú bez šifrovania). Bezpečné spustiť opakovane.
--
-- Obsah súboru šifruje server (AES-256-GCM, obálkovo: kľúč súboru zabalený hlavným kľúčom ROZIA_FILE_KEY, lib/crm/file-crypto.ts).
-- V databáze je len verzia hlavného kľúča, zabalený kľúč súboru a IV; hlavný kľúč v databáze nikdy nie je. Súbor bez týchto stĺpcov je nezašifrovaný.
-- Bucket musí pripustiť application/octet-stream (šifrované objekty); typ obsahu kontroluje server pred šifrovaním.

alter table mandate_files add column if not exists enc_key_id text check (enc_key_id is null or enc_key_id ~ '^[A-Za-z0-9_-]{1,16}$');
alter table mandate_files add column if not exists enc_wrapped_dek text check (enc_wrapped_dek is null or enc_wrapped_dek ~ '^[A-Za-z0-9+/]{80}$');
alter table mandate_files add column if not exists enc_iv text check (enc_iv is null or enc_iv ~ '^[A-Za-z0-9+/]{16}$');
alter table mandate_files drop constraint if exists mandate_files_enc_all_or_none;
alter table mandate_files add constraint mandate_files_enc_all_or_none
  check ((enc_key_id is null) = (enc_wrapped_dek is null) and (enc_key_id is null) = (enc_iv is null));

do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    update storage.buckets set allowed_mime_types = array(select distinct unnest(coalesce(allowed_mime_types, '{}'::text[]) || array['application/octet-stream']))
     where id = 'crm-mandate-files' and allowed_mime_types is not null and not ('application/octet-stream' = any (allowed_mime_types));
  end if;
end $$;

-- Zápis nahratého súboru (nová verzia s údajmi o šifrovaní; stará sa nahrádza).
drop function if exists register_mandate_file(uuid, text, text, text, text, int, text);
create or replace function register_mandate_file(p_mandate uuid, p_kind text, p_path text, p_name text, p_mime text, p_size int, p_note text default null,
  p_enc_key_id text default null, p_enc_dek text default null, p_enc_iv text default null)
  returns uuid language plpgsql security definer set search_path = public as
$$
declare
  m mandates; v_role text := app_role(); nt text := nullif(btrim(coalesce(p_note, '')), ''); nm text := btrim(coalesce(p_name, '')); new_id uuid;
  ext text;
begin
  if coalesce(v_role, '') not in ('broker', 'admin', 'lawyer') then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_kind is null or p_kind not in ('lv', 'totoznost', 'podklad', 'plnomocenstvo', 'energeticky_certifikat', 'navrh_zmluvy', 'podpisana_zmluva', 'obchod', 'odmena', 'ine') then
    raise exception 'Neplatný druh dokumentu';
  end if;
  if nm = '' or char_length(nm) > 200 then raise exception 'Neplatný názov súboru'; end if;
  if nt is not null and (char_length(nt) > 300 or note_has_personal_number(nt)) then raise exception 'Do poznámky nezadávajte rodné číslo ani číslo dokladu'; end if;
  if p_size is null or p_size < 1 or p_size > 20971520 then raise exception 'Súbor je väčší ako 20 MB'; end if;
  ext := case p_mime when 'application/pdf' then 'pdf' when 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' then 'docx'
                     when 'image/jpeg' then 'jpg' when 'image/png' then 'png' end;
  if ext is null then raise exception 'Nepodporovaný typ súboru'; end if;
  if p_path is null or p_path !~ ('^' || p_mandate::text || '/[0-9a-f-]{36}\.' || ext || '$') then raise exception 'Neplatný súbor'; end if;
  if (p_enc_key_id is null) <> (p_enc_dek is null) or (p_enc_key_id is null) <> (p_enc_iv is null)
     or (p_enc_key_id is not null and (p_enc_key_id !~ '^[A-Za-z0-9_-]{1,16}$' or p_enc_dek !~ '^[A-Za-z0-9+/]{80}$' or p_enc_iv !~ '^[A-Za-z0-9+/]{16}$')) then
    raise exception 'Neplatné šifrovanie súboru';
  end if;
  select * into m from mandates where id = p_mandate;
  if not found or m.anonymized_at is not null then raise exception 'Nábor neexistuje'; end if;

  if v_role = 'lawyer' then
    if not lawyer_file_kind(p_kind) then raise exception 'Právnik môže nahrať len návrh zmluvy alebo iný dokument'; end if;
    if not exists (select 1 from legal_requests r where r.mandate_id = p_mandate and r.status = 'prevzate' and r.lawyer_id = auth.uid()) then
      raise exception 'Žiadosť musíte najprv prevziať';
    end if;
  else
    if lawyer_file_kind(p_kind) and p_kind = 'navrh_zmluvy' then raise exception 'Návrh zmluvy nahráva právnik'; end if;
    if v_role = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
    if m.status <> 'aktivny' and not (v_role = 'admin' and m.status = 'predany') then raise exception 'Nábor nie je aktívny'; end if;
  end if;
  if (select count(*) from mandate_files where mandate_id = p_mandate) >= 60 then raise exception 'K náboru je už najviac 60 súborov'; end if;

  insert into mandate_files (mandate_id, kind, original_name, storage_path, mime, size_bytes, note, uploaded_by, enc_key_id, enc_wrapped_dek, enc_iv)
    values (p_mandate, p_kind, nm, p_path, p_mime, p_size, nt, auth.uid(), p_enc_key_id, p_enc_dek, p_enc_iv) returning mandate_files.id into new_id;
  perform audit('mandate_file.uploaded', 'mandates', p_mandate::text, jsonb_build_object('file', new_id, 'kind', p_kind, 'size', p_size, 'encrypted', p_enc_key_id is not null));
  return new_id;
end $$;
revoke all on function register_mandate_file(uuid, text, text, text, text, int, text, text, text, text) from public, anon;
grant execute on function register_mandate_file(uuid, text, text, text, text, int, text, text, text, text) to authenticated;

-- Stiahnutie: okrem cesty a názvu vráti aj typ a údaje o šifrovaní, aby server vedel súbor dešifrovať.
drop function if exists open_mandate_file(uuid);
create function open_mandate_file(p_id uuid)
  returns table (storage_path text, original_name text, mime text, enc_key_id text, enc_wrapped_dek text, enc_iv text)
  language plpgsql security definer set search_path = public as
$$
declare f mandate_files;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin', 'lawyer') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into f from mandate_files where id = p_id;
  if not found or not mandate_file_visible(f.mandate_id) or (f.kind = 'odmena' and coalesce(app_is_lawyer(), false)) then raise exception 'Súbor neexistuje'; end if;
  perform audit('mandate_file.downloaded', 'mandates', f.mandate_id::text, jsonb_build_object('file', p_id));
  return query select f.storage_path, f.original_name, f.mime, f.enc_key_id, f.enc_wrapped_dek, f.enc_iv;
end $$;
revoke all on function open_mandate_file(uuid) from public, anon;
grant execute on function open_mandate_file(uuid) to authenticated;

-- Prebalenie kľúča súboru novým hlavným kľúčom (výmena kľúča). Len servisný kľúč (skript scripts/file-key.mjs); mení sa jediný stĺpec
-- a len ak súbor stále používa pôvodný kľúč. Súbor v úložisku ostáva.
create or replace function rewrap_mandate_file(p_id uuid, p_old_key text, p_key_id text, p_wrapped text) returns boolean
  language plpgsql security definer set search_path = public as
$$
declare n int;
begin
  if p_key_id is null or p_key_id !~ '^[A-Za-z0-9_-]{1,16}$' or p_wrapped is null or p_wrapped !~ '^[A-Za-z0-9+/]{80}$' then raise exception 'Neplatné šifrovanie súboru'; end if;
  update mandate_files set enc_key_id = p_key_id, enc_wrapped_dek = p_wrapped where id = p_id and enc_key_id = p_old_key;
  get diagnostics n = row_count;
  if n = 1 then perform audit('mandate_file.rewrapped', 'mandate_files', p_id::text, jsonb_build_object('from', p_old_key, 'to', p_key_id)); end if;
  return n = 1;
end $$;
revoke all on function rewrap_mandate_file(uuid, text, text, text) from public, anon, authenticated;
grant execute on function rewrap_mandate_file(uuid, text, text, text) to service_role;
