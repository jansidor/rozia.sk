-- Rozia CRM – 0060: Dokumentácia náboru v štyroch blokoch ako v pôvodnom CRM a súbory do 20 MB.
-- Nadväzuje na 0002 až 0059. Nič nemaže ani nemení v existujúcich údajoch. Bezpečné spustiť opakovane.
--
-- Bloky: 1 Podklady k právnej požiadavke (lv, totoznost, podklad, plnomocenstvo, energeticky_certifikat, ine),
--        2 Vypracovaná právna požiadavka (navrh_zmluvy od právnika), 3 Podklady k uplatneniu realitného obchodu (podpisana_zmluva, obchod),
--        4 Podklady k vyplateniu odmeny (odmena). Už nahrané súbory ostávajú vo svojich druhoch a len sa zaradia do bloku.
-- Podklady k odmene (odmena) nevidí právnik (ani v zozname, ani pri stiahnutí); vidí ich maklér náboru a admin.
-- Limit súboru je 20 MB (bol 4 MB, súbory idú priamo do úložiska). Žiadosť právnikovi odošle maklér len ak má podklad z bloku 1.

alter table mandate_files drop constraint if exists mandate_files_kind_check;
alter table mandate_files add constraint mandate_files_kind_check
  check (kind in ('lv', 'totoznost', 'podklad', 'plnomocenstvo', 'energeticky_certifikat', 'navrh_zmluvy', 'podpisana_zmluva', 'obchod', 'odmena', 'ine'));
alter table mandate_files drop constraint if exists mandate_files_size_bytes_check;
alter table mandate_files add constraint mandate_files_size_bytes_check check (size_bytes between 1 and 20971520);

-- Bucket: limit 20 MB (v CI nie je schéma storage, preto len ak existuje).
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    update storage.buckets set file_size_limit = 20971520 where id = 'crm-mandate-files';
  end if;
end $$;

-- Podklady k odmene právnik nevidí.
drop policy if exists "mandate files read" on mandate_files;
create policy "mandate files read" on mandate_files for select to authenticated
  using (mandate_file_visible(mandate_id) and (kind <> 'odmena' or not coalesce(app_is_lawyer(), false)));

create or replace function register_mandate_file(p_mandate uuid, p_kind text, p_path text, p_name text, p_mime text, p_size int, p_note text default null)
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

  insert into mandate_files (mandate_id, kind, original_name, storage_path, mime, size_bytes, note, uploaded_by)
    values (p_mandate, p_kind, nm, p_path, p_mime, p_size, nt, auth.uid()) returning mandate_files.id into new_id;
  perform audit('mandate_file.uploaded', 'mandates', p_mandate::text, jsonb_build_object('file', new_id, 'kind', p_kind, 'size', p_size));
  return new_id;
end $$;
revoke all on function register_mandate_file(uuid, text, text, text, text, int, text) from public, anon;
grant execute on function register_mandate_file(uuid, text, text, text, text, int, text) to authenticated;

drop function if exists open_mandate_file(uuid); -- 0062 mení návratový typ; opakované spustenie migrácií musí prejsť
create or replace function open_mandate_file(p_id uuid) returns table (storage_path text, original_name text)
  language plpgsql security definer set search_path = public as
$$
declare f mandate_files;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin', 'lawyer') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into f from mandate_files where id = p_id;
  if not found or not mandate_file_visible(f.mandate_id) or (f.kind = 'odmena' and coalesce(app_is_lawyer(), false)) then raise exception 'Súbor neexistuje'; end if;
  perform audit('mandate_file.downloaded', 'mandates', f.mandate_id::text, jsonb_build_object('file', p_id));
  return query select f.storage_path, f.original_name;
end $$;
revoke all on function open_mandate_file(uuid) from public, anon;
grant execute on function open_mandate_file(uuid) to authenticated;

create or replace function send_to_legal(p_mandate uuid, p_kind text, p_instructions text default null) returns uuid
  language plpgsql security definer set search_path = public as
$$
declare m mandates; v_role text := app_role(); ins text := nullif(btrim(coalesce(p_instructions, '')), ''); new_id uuid;
begin
  if coalesce(v_role, '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_kind is null or p_kind not in ('kupna', 'sprostredkovatelska', 'najomna', 'rezervacna', 'ine') then raise exception 'Vyberte druh zmluvy'; end if;
  if ins is not null and char_length(ins) > 2000 then raise exception 'Pokyny sú príliš dlhé'; end if;
  if ins is not null and note_has_personal_number(ins) then raise exception 'Do poznámky nezadávajte rodné číslo ani číslo dokladu'; end if;
  select * into m from mandates where id = p_mandate for share;
  if not found or m.anonymized_at is not null then raise exception 'Nábor neexistuje'; end if;
  if v_role = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
  if m.status <> 'aktivny' then raise exception 'Nábor nie je aktívny'; end if;
  if not exists (select 1 from mandate_files where mandate_id = p_mandate and kind in ('lv', 'totoznost', 'podklad', 'plnomocenstvo', 'energeticky_certifikat', 'ine')) then raise exception 'Najprv nahrajte aspoň jeden podklad'; end if;
  if not exists (select 1 from staff where role = 'lawyer' and active) then raise exception 'V systéme nie je aktívny právnik'; end if;
  if exists (select 1 from legal_requests where mandate_id = p_mandate and contract_kind = p_kind and status in ('odoslane', 'prevzate', 'vratene')) then
    raise exception 'Pre tento druh zmluvy už žiadosť beží';
  end if;
  insert into legal_requests (mandate_id, contract_kind, instructions, requested_by)
    values (p_mandate, p_kind, ins, auth.uid()) returning legal_requests.id into new_id;
  perform audit('legal.sent', 'mandates', p_mandate::text, jsonb_build_object('request', new_id, 'kind', p_kind));
  perform notify_lawyers('Nová žiadosť o zmluvu: „' || left(coalesce(m.title, 'bez názvu'), 80) || '“', '/crm/pravnik/' || new_id || '/');
  return new_id;
end $$;
revoke all on function send_to_legal(uuid, text, text) from public, anon;
grant execute on function send_to_legal(uuid, text, text) to authenticated;
