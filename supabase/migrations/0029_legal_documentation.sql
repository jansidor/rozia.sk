-- Rozia CRM – 0029: Dokumentácia k náboru, rola Právnik a žiadosti o vypracovanie zmlúv.
-- Nadväzuje na 0002 až 0028. Pridáva rolu „lawyer“, tabuľky mandate_files, legal_requests, file_purge_queue a funkcie.
-- Nič nemaže ani nemení v existujúcich údajoch. Bezpečné spustiť opakovane.
--
-- Postup: maklér nahrá k náboru dokumenty a podklady (LV, totožnosť, plnomocenstvo …) a „odošle právnikovi“ s pokynmi
-- na vypracovanie zmluvy. Právnik žiadosť prevezme, nahrá návrh zmluvy a označí ju za vypracovanú, alebo ju vráti s dôvodom.
-- Právnik NEVIDÍ nič iné z CRM: žiadnu tabuľku okrem vlastného záznamu zamestnanca, notifikácií, žiadostí a súborov
-- k náborom, ktoré mu maklér odoslal (nie provízie, faktúry, financovanie, ocenenia, klientov ani nábory bez žiadosti).
-- Súbory ležia v súkromnom bucket-e crm-mandate-files (bez politík: nahráva a podpisuje ich server servisným kľúčom
-- po kontrole roly, cesta musí byť <nábor>/<uuid>.<pdf|docx|jpg|png>). Každé nahratie, stiahnutie a zmazanie ide do auditu.

-- ───────── 1. Rola Právnik ─────────
alter table staff drop constraint if exists staff_role_check;
alter table staff add constraint staff_role_check check (role in ('broker', 'admin', 'finance', 'lawyer'));

create or replace function app_is_lawyer() returns boolean
  language sql stable security definer set search_path = public as
$$ select coalesce(app_role() = 'lawyer', false) $$;
revoke all on function app_is_lawyer() from public, anon;
grant execute on function app_is_lawyer() to authenticated;

-- Pridanie a úprava zamestnanca: nová rola Právnik (bez pobočky, rovnako ako admin a financie).
create or replace function admin_add_staff(p_user uuid, p_full_name text, p_email text, p_role text, p_branch uuid)
  returns void language plpgsql security definer set search_path = public as
$$
begin
  if not app_is_admin() then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_role is null or p_role not in ('broker', 'admin', 'finance', 'lawyer') then raise exception 'Neznáma rola'; end if;
  if p_role = 'broker' and p_branch is null then raise exception 'Maklér musí mať pobočku'; end if;
  if p_branch is not null and not exists (select 1 from branches where id = p_branch and active) then raise exception 'Pobočka neexistuje'; end if;
  if length(trim(coalesce(p_full_name, ''))) = 0 or length(p_full_name) > 120 then raise exception 'Uveďte meno a priezvisko'; end if;
  if not exists (select 1 from auth.users where id = p_user) then raise exception 'Účet neexistuje'; end if;
  if exists (select 1 from staff where id = p_user) then raise exception 'Zamestnanec už existuje'; end if;
  insert into staff (id, branch_id, role, full_name, email)
    values (p_user, p_branch, p_role, trim(p_full_name), lower(trim(coalesce(p_email, (select email from auth.users where id = p_user)))));
  perform audit('staff.add', 'staff', p_user::text, jsonb_build_object('role', p_role, 'branch', p_branch));
end $$;
revoke all on function admin_add_staff(uuid, text, text, text, uuid) from public, anon;
grant execute on function admin_add_staff(uuid, text, text, text, uuid) to authenticated;

create or replace function admin_set_staff(p_staff uuid, p_role text, p_branch uuid, p_active boolean,
                                           p_availability text, p_away_until date default null)
  returns void language plpgsql security definer set search_path = public as
$$
declare s staff; me uuid := auth.uid();
begin
  if not app_is_admin() then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into s from staff where id = p_staff for update;
  if not found then raise exception 'Zamestnanec neexistuje'; end if;
  if p_role is null or p_role not in ('broker', 'admin', 'finance', 'lawyer') then raise exception 'Neznáma rola'; end if;
  if p_availability is null or p_availability not in ('available', 'away', 'inactive') then raise exception 'Neznámy stav dostupnosti'; end if;
  if p_role = 'broker' and p_branch is null then raise exception 'Maklér musí mať pobočku'; end if;
  if p_branch is not null and not exists (select 1 from branches where id = p_branch and active) then raise exception 'Pobočka neexistuje'; end if;
  if p_staff = me and (p_role <> 'admin' or not coalesce(p_active, false)) then raise exception 'Svoju rolu admina ani účet si nemôžete vypnúť'; end if;
  if s.role = 'admin' and s.active and (p_role <> 'admin' or not coalesce(p_active, false))
     and (select count(*) from staff where role = 'admin' and active and id <> p_staff) = 0 then
    raise exception 'V systéme musí ostať aspoň jeden aktívny admin';
  end if;
  update staff set role = p_role, branch_id = p_branch, active = coalesce(p_active, false), availability = p_availability,
                   away_until = case when p_availability = 'away' then p_away_until end
   where id = p_staff;
  perform audit('staff.update', 'staff', p_staff::text, jsonb_build_object(
    'from', jsonb_build_object('role', s.role, 'branch', s.branch_id, 'active', s.active, 'availability', s.availability),
    'to', jsonb_build_object('role', p_role, 'branch', p_branch, 'active', coalesce(p_active, false), 'availability', p_availability)));
end $$;
revoke all on function admin_set_staff(uuid, text, uuid, boolean, text, date) from public, anon;
grant execute on function admin_set_staff(uuid, text, uuid, boolean, text, date) to authenticated;

-- Politiky „app_role() is not null“ (číselníky, nastavenia, šablóny) čítal každý zamestnanec. Právnik ich čítať nemá.
drop policy if exists "staff read branches" on branches;
create policy "staff read branches" on branches for select to authenticated using (app_role() in ('broker', 'admin', 'finance'));
drop policy if exists "templates read" on document_templates;
create policy "templates read" on document_templates for select to authenticated using (app_role() in ('broker', 'admin', 'finance'));
drop policy if exists "rules read" on document_rules;
create policy "rules read" on document_rules for select to authenticated using (app_role() in ('broker', 'admin', 'finance'));
drop policy if exists "staff read settings" on app_settings;
create policy "staff read settings" on app_settings for select to authenticated using (app_role() in ('broker', 'admin', 'finance'));
drop policy if exists "staff read municipalities" on municipalities;
create policy "staff read municipalities" on municipalities for select to authenticated using (app_role() in ('broker', 'admin', 'finance'));
drop policy if exists "staff read branch districts" on branch_districts;
create policy "staff read branch districts" on branch_districts for select to authenticated using (app_role() in ('broker', 'admin', 'finance'));

-- Notifikácie: nový druh „pravnik“.
alter table notifications drop constraint if exists notifications_kind_check;
alter table notifications add constraint notifications_kind_check
  check (kind in ('dopyt', 'krok', 'provizia', 'dobropis', 'faktura', 'pravnik'));

-- ───────── 2. Žiadosti o vypracovanie zmluvy ─────────
create table if not exists legal_requests (
  id uuid primary key default gen_random_uuid(),
  mandate_id uuid not null references mandates (id) on delete cascade,
  contract_kind text not null check (contract_kind in ('kupna', 'sprostredkovatelska', 'najomna', 'rezervacna', 'ine')),
  instructions text check (instructions is null or char_length(instructions) <= 2000),
  status text not null default 'odoslane' check (status in ('odoslane', 'prevzate', 'vratene', 'vypracovane', 'zrusene')),
  requested_by uuid not null references staff (id),
  lawyer_id uuid references staff (id),
  lawyer_note text check (lawyer_note is null or char_length(lawyer_note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  taken_at timestamptz,
  done_at timestamptz
);
-- Na jeden nábor a druh zmluvy naraz jedna otvorená žiadosť.
create unique index if not exists legal_requests_one_open on legal_requests (mandate_id, contract_kind)
  where status in ('odoslane', 'prevzate', 'vratene');
create index if not exists legal_requests_status on legal_requests (status, created_at);
alter table legal_requests enable row level security;
revoke insert, update, delete, truncate on legal_requests from anon, authenticated;
revoke all on legal_requests from anon;

-- Nábor je pre právnika viditeľný, ak má nezrušenú žiadosť a nie je archivovaný ani anonymizovaný.
create or replace function legal_can_access(p_mandate uuid) returns boolean
  language sql stable security definer set search_path = public as
$$
  select coalesce(app_role() = 'lawyer', false)
     and exists (select 1 from legal_requests r join mandates m on m.id = r.mandate_id
                  where r.mandate_id = p_mandate and r.status <> 'zrusene'
                    and m.status in ('aktivny', 'predany') and m.anonymized_at is null)
$$;
revoke all on function legal_can_access(uuid) from public, anon;
grant execute on function legal_can_access(uuid) to authenticated;

-- Súbory náboru vidí vlastník (maklér), admin a právnik s otvorenou žiadosťou. Financie nie.
create or replace function mandate_file_visible(p_mandate uuid) returns boolean
  language sql stable security definer set search_path = public as
$$
  select coalesce(app_is_admin(), false)
      or exists (select 1 from mandates m where m.id = p_mandate and m.broker_id = auth.uid() and coalesce(app_role() = 'broker', false))
      or legal_can_access(p_mandate)
$$;
revoke all on function mandate_file_visible(uuid) from public, anon;
grant execute on function mandate_file_visible(uuid) to authenticated;

drop policy if exists "legal requests read" on legal_requests;
create policy "legal requests read" on legal_requests for select to authenticated
  using (app_is_admin()
         or (app_role() = 'broker' and exists (select 1 from mandates m where m.id = mandate_id and m.broker_id = auth.uid()))
         or (app_role() = 'lawyer' and status <> 'zrusene' and legal_can_access(mandate_id)));

-- ───────── 3. Súbory náboru ─────────
create table if not exists mandate_files (
  id uuid primary key default gen_random_uuid(),
  mandate_id uuid not null references mandates (id) on delete cascade,
  kind text not null check (kind in ('lv', 'totoznost', 'podklad', 'plnomocenstvo', 'energeticky_certifikat', 'navrh_zmluvy', 'podpisana_zmluva', 'ine')),
  original_name text not null check (char_length(original_name) between 1 and 200),
  storage_path text not null unique,
  mime text not null check (mime in ('application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/jpeg', 'image/png')),
  size_bytes integer not null check (size_bytes between 1 and 4194304),
  note text check (note is null or char_length(note) <= 300),
  uploaded_by uuid not null references staff (id),
  created_at timestamptz not null default now()
);
create index if not exists mandate_files_mandate on mandate_files (mandate_id, created_at);
alter table mandate_files enable row level security;
revoke insert, update, delete, truncate on mandate_files from anon, authenticated;
revoke all on mandate_files from anon;
drop policy if exists "mandate files read" on mandate_files;
create policy "mandate files read" on mandate_files for select to authenticated using (mandate_file_visible(mandate_id));

-- Fronta na zmazanie objektov z úložiska (SQL nemôže mazať v Storage; denná údržba /api/cron/retention ju vyprázdni).
create table if not exists file_purge_queue (
  id bigint generated always as identity primary key,
  bucket text not null,
  path text not null,
  created_at timestamptz not null default now()
);
alter table file_purge_queue enable row level security;
revoke all on file_purge_queue from anon, authenticated;

create or replace function queue_file_purge() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  insert into file_purge_queue (bucket, path) values ('crm-mandate-files', old.storage_path);
  return old;
end $$;
revoke all on function queue_file_purge() from public, anon, authenticated;
drop trigger if exists mandate_files_purge on mandate_files;
create trigger mandate_files_purge after delete on mandate_files for each row execute function queue_file_purge();

-- Dávka na zmazanie a potvrdenie (len servisný kľúč).
create or replace function take_file_purge_batch(p_limit int default 50) returns table (id bigint, bucket text, path text)
  language sql stable security definer set search_path = public as
$$ select q.id, q.bucket, q.path from file_purge_queue q order by q.id limit greatest(1, least(coalesce(p_limit, 50), 200)) $$;
revoke all on function take_file_purge_batch(int) from public, anon, authenticated;
grant execute on function take_file_purge_batch(int) to service_role;

create or replace function done_file_purge(p_ids bigint[]) returns int
  language plpgsql security definer set search_path = public as
$$
declare n int;
begin
  delete from file_purge_queue where id = any(p_ids);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function done_file_purge(bigint[]) from public, anon, authenticated;
grant execute on function done_file_purge(bigint[]) to service_role;

-- Nedohodnutý nábor (archív) a anonymizácia: súbory sa zmažú, žiadosti o zmluvu sa zrušia.
create or replace function wipe_mandate_files() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if (new.status = 'nedohodnuty' and old.status is distinct from 'nedohodnuty') or (new.anonymized_at is not null and old.anonymized_at is null) then
    delete from mandate_files where mandate_id = new.id;
    update legal_requests set status = 'zrusene', updated_at = now() where mandate_id = new.id and status in ('odoslane', 'prevzate', 'vratene');
  end if;
  return new;
end $$;
revoke all on function wipe_mandate_files() from public, anon, authenticated;
drop trigger if exists mandates_wipe_files on mandates;
create trigger mandates_wipe_files after update of status, anonymized_at on mandates
  for each row execute function wipe_mandate_files();

-- Druhy súborov, ktoré smie nahrať právnik (ostatné nahráva maklér alebo admin).
create or replace function lawyer_file_kind(p_kind text) returns boolean language sql immutable set search_path = public as
$$ select p_kind in ('navrh_zmluvy', 'ine') $$;
revoke all on function lawyer_file_kind(text) from public, anon, authenticated;

-- Zápis nahratého súboru (súbor už leží v bucket-e; cestu kontroluje tvar a nábor).
create or replace function register_mandate_file(p_mandate uuid, p_kind text, p_path text, p_name text, p_mime text, p_size int, p_note text default null)
  returns uuid language plpgsql security definer set search_path = public as
$$
declare
  m mandates; v_role text := app_role(); nt text := nullif(btrim(coalesce(p_note, '')), ''); nm text := btrim(coalesce(p_name, '')); new_id uuid;
  ext text;
begin
  if coalesce(v_role, '') not in ('broker', 'admin', 'lawyer') then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_kind is null or p_kind not in ('lv', 'totoznost', 'podklad', 'plnomocenstvo', 'energeticky_certifikat', 'navrh_zmluvy', 'podpisana_zmluva', 'ine') then
    raise exception 'Neplatný druh dokumentu';
  end if;
  if nm = '' or char_length(nm) > 200 then raise exception 'Neplatný názov súboru'; end if;
  if nt is not null and (char_length(nt) > 300 or note_has_personal_number(nt)) then raise exception 'Do poznámky nezadávajte rodné číslo ani číslo dokladu'; end if;
  if p_size is null or p_size < 1 or p_size > 4194304 then raise exception 'Súbor je väčší ako 4 MB'; end if;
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

-- Zmazanie súboru: nahrávateľ alebo admin; maklér nesmie mazať súbory, kým ich právnik spracúva. Vráti cestu na zmazanie objektu.
create or replace function delete_mandate_file(p_id uuid) returns text
  language plpgsql security definer set search_path = public as
$$
declare f mandate_files; m mandates; v_role text := app_role();
begin
  if coalesce(v_role, '') not in ('broker', 'admin', 'lawyer') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into f from mandate_files where id = p_id for update;
  if not found or not mandate_file_visible(f.mandate_id) then raise exception 'Súbor neexistuje'; end if;
  if v_role <> 'admin' and f.uploaded_by <> auth.uid() then raise exception 'Súbor môže zmazať len ten, kto ho nahral'; end if;
  select * into m from mandates where id = f.mandate_id;
  if v_role <> 'admin' and m.status <> 'aktivny' then raise exception 'Nábor nie je aktívny'; end if;
  if v_role = 'broker' and exists (select 1 from legal_requests r where r.mandate_id = f.mandate_id and r.status = 'prevzate') then
    raise exception 'Súbory sú u právnika v spracovaní';
  end if;
  delete from mandate_files where id = p_id;
  perform audit('mandate_file.deleted', 'mandates', f.mandate_id::text, jsonb_build_object('file', p_id, 'kind', f.kind));
  return f.storage_path;
end $$;
revoke all on function delete_mandate_file(uuid) from public, anon;
grant execute on function delete_mandate_file(uuid) to authenticated;

-- Stiahnutie: server najprv overí prístup touto funkciou (zapíše audit) a až potom podpíše odkaz.
drop function if exists open_mandate_file(uuid); -- 0062 mení návratový typ; opakované spustenie migrácií musí prejsť
create or replace function open_mandate_file(p_id uuid) returns table (storage_path text, original_name text)
  language plpgsql security definer set search_path = public as
$$
declare f mandate_files;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin', 'lawyer') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into f from mandate_files where id = p_id;
  if not found or not mandate_file_visible(f.mandate_id) then raise exception 'Súbor neexistuje'; end if;
  perform audit('mandate_file.downloaded', 'mandates', f.mandate_id::text, jsonb_build_object('file', p_id));
  return query select f.storage_path, f.original_name;
end $$;
revoke all on function open_mandate_file(uuid) from public, anon;
grant execute on function open_mandate_file(uuid) to authenticated;

-- ───────── 4. Odoslanie právnikovi a jeho kroky ─────────
create or replace function notify_lawyers(p_title text, p_link text) returns void
  language plpgsql security definer set search_path = public as
$$
declare r record;
begin
  for r in select id from staff where role = 'lawyer' and active loop
    perform notify_staff(r.id, 'pravnik', p_title, p_link);
  end loop;
end $$;
revoke all on function notify_lawyers(text, text) from public, anon, authenticated;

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
  if not exists (select 1 from mandate_files where mandate_id = p_mandate and kind <> 'navrh_zmluvy') then raise exception 'Najprv nahrajte aspoň jeden podklad'; end if;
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

-- Jednotný prechod stavu. p_action: take, return, complete, resubmit, cancel.
create or replace function legal_step(p_id uuid, p_action text, p_note text default null) returns void
  language plpgsql security definer set search_path = public as
$$
declare r legal_requests; m mandates; v_role text := app_role(); nt text := nullif(btrim(coalesce(p_note, '')), ''); t text;
begin
  if coalesce(v_role, '') not in ('broker', 'admin', 'lawyer') then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_action is null or p_action not in ('take', 'return', 'complete', 'resubmit', 'cancel') then raise exception 'Neplatná akcia'; end if;
  if nt is not null and (char_length(nt) > 2000 or note_has_personal_number(nt)) then raise exception 'Do poznámky nezadávajte rodné číslo ani číslo dokladu'; end if;
  select * into r from legal_requests where id = p_id for update;
  if not found then raise exception 'Žiadosť neexistuje'; end if;
  select * into m from mandates where id = r.mandate_id;
  t := left(coalesce(m.title, 'bez názvu'), 80);

  if p_action in ('take', 'return', 'complete') then
    if v_role <> 'lawyer' then raise exception 'Nedostatočné oprávnenie'; end if;
    if not legal_can_access(r.mandate_id) or r.status = 'zrusene' then raise exception 'Žiadosť neexistuje'; end if;
    if p_action = 'take' then
      if r.status <> 'odoslane' then raise exception 'Žiadosť už nie je voľná'; end if;
      update legal_requests set status = 'prevzate', lawyer_id = auth.uid(), taken_at = now(), updated_at = now() where id = p_id;
    else
      if r.status <> 'prevzate' or r.lawyer_id is distinct from auth.uid() then raise exception 'Žiadosť nemáte prevzatú'; end if;
      if p_action = 'return' then
        if nt is null then raise exception 'Napíšte, čo chýba'; end if;
        update legal_requests set status = 'vratene', lawyer_note = nt, updated_at = now() where id = p_id;
        perform notify_staff(r.requested_by, 'pravnik', 'Právnik vrátil žiadosť: „' || t || '“', '/crm/nabory/' || r.mandate_id || '/');
      else
        if not exists (select 1 from mandate_files where mandate_id = r.mandate_id and kind = 'navrh_zmluvy' and uploaded_by = auth.uid()) then
          raise exception 'Najprv nahrajte návrh zmluvy';
        end if;
        update legal_requests set status = 'vypracovane', lawyer_note = coalesce(nt, lawyer_note), done_at = now(), updated_at = now() where id = p_id;
        perform notify_staff(r.requested_by, 'pravnik', 'Zmluva je vypracovaná: „' || t || '“', '/crm/nabory/' || r.mandate_id || '/');
      end if;
    end if;
  else
    if v_role = 'lawyer' then raise exception 'Nedostatočné oprávnenie'; end if;
    if v_role = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
    if p_action = 'resubmit' then
      if r.status <> 'vratene' then raise exception 'Žiadosť nie je vrátená'; end if;
      if m.status <> 'aktivny' then raise exception 'Nábor nie je aktívny'; end if;
      update legal_requests set status = 'odoslane', instructions = coalesce(nt, instructions), updated_at = now() where id = p_id;
      if r.lawyer_id is not null then perform notify_staff(r.lawyer_id, 'pravnik', 'Doplnené podklady: „' || t || '“', '/crm/pravnik/' || p_id || '/');
      else perform notify_lawyers('Doplnené podklady: „' || t || '“', '/crm/pravnik/' || p_id || '/'); end if;
    else
      if r.status = 'prevzate' and v_role <> 'admin' then raise exception 'Žiadosť už spracúva právnik'; end if;
      if r.status in ('vypracovane', 'zrusene') then raise exception 'Žiadosť je už vybavená'; end if;
      update legal_requests set status = 'zrusene', updated_at = now() where id = p_id;
      if r.lawyer_id is not null then perform notify_staff(r.lawyer_id, 'pravnik', 'Žiadosť bola zrušená: „' || t || '“', '/crm/pravnik/'); end if;
    end if;
  end if;
  perform audit('legal.' || p_action, 'mandates', r.mandate_id::text, jsonb_build_object('request', p_id));
end $$;
revoke all on function legal_step(uuid, text, text) from public, anon;
grant execute on function legal_step(uuid, text, text) to authenticated;

-- ───────── 5. Čo vidí právnik o náboru ─────────
-- Len údaje potrebné na zmluvu: názov, adresa, parcela, LV, typ, transakcia, cena, meno klienta a makléra.
-- Bez provízie, financovania, kontaktov klienta a ostatných údajov CRM.
drop function if exists legal_inbox();
create function legal_inbox()
  returns table (request_id uuid, mandate_id uuid, title text, address text, property_type text, transaction text, contract_kind text,
                 status text, broker_name text, created_at timestamptz, updated_at timestamptz, file_count int)
  language plpgsql stable security definer set search_path = public as
$$
begin
  if coalesce(app_role(), '') not in ('lawyer', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  return query
    select r.id, m.id, m.title, m.address, m.property_type, m.transaction, r.contract_kind, r.status,
           (select s.full_name from staff s where s.id = m.broker_id), r.created_at, r.updated_at,
           (select count(*)::int from mandate_files f where f.mandate_id = m.id)
      from legal_requests r join mandates m on m.id = r.mandate_id
     where r.status <> 'zrusene' and m.status in ('aktivny', 'predany') and m.anonymized_at is null
     order by case r.status when 'odoslane' then 0 when 'prevzate' then 1 when 'vratene' then 2 else 3 end, r.created_at desc
     limit 300;
end $$;
revoke all on function legal_inbox() from public, anon;
grant execute on function legal_inbox() to authenticated;

drop function if exists legal_detail(uuid);
create function legal_detail(p_id uuid)
  returns table (request_id uuid, mandate_id uuid, title text, address text, parcel_no text, lv_no text, property_type text, transaction text,
                 asking_price numeric, client_name text, broker_name text, contract_kind text, instructions text, status text,
                 lawyer_id uuid, lawyer_note text, created_at timestamptz, updated_at timestamptz)
  language plpgsql stable security definer set search_path = public as
$$
declare r legal_requests;
begin
  if coalesce(app_role(), '') not in ('lawyer', 'admin', 'broker') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into r from legal_requests where id = p_id;
  if not found then raise exception 'Žiadosť neexistuje'; end if;
  if app_role() = 'lawyer' and (r.status = 'zrusene' or not legal_can_access(r.mandate_id)) then raise exception 'Žiadosť neexistuje'; end if;
  if app_role() = 'broker' and not exists (select 1 from mandates x where x.id = r.mandate_id and x.broker_id = auth.uid()) then raise exception 'Žiadosť neexistuje'; end if;
  return query
    select r.id, m.id, m.title, m.address, m.parcel_no, m.lv_no, m.property_type, m.transaction, m.asking_price,
           (select c.full_name from clients c where c.id = m.client_id),
           (select s.full_name from staff s where s.id = m.broker_id), r.contract_kind, r.instructions, r.status,
           r.lawyer_id, r.lawyer_note, r.created_at, r.updated_at
      from mandates m where m.id = r.mandate_id;
end $$;
revoke all on function legal_detail(uuid) from public, anon;
grant execute on function legal_detail(uuid) to authenticated;

-- ───────── 6. Limit hlasových prepisov ─────────
-- Prepis hlasu a vyplnenie pracovného listu volá platené externé služby. Pred každým použitím server zavolá túto funkciu:
-- overí makléra (vlastný aktívny nábor) alebo admina, zapíše audit „voice.used“ (bez obsahu nahrávky) a odmietne viac ako 30 použití za 24 hodín.
create or replace function voice_quota(p_mandate uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare m mandates; v_role text := app_role(); n int;
begin
  if coalesce(v_role, '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into m from mandates where id = p_mandate;
  if not found or m.anonymized_at is not null then raise exception 'Nábor neexistuje'; end if;
  if v_role = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
  if m.status <> 'aktivny' then raise exception 'Nábor nie je aktívny'; end if;
  select count(*) into n from audit_log where actor = auth.uid() and action = 'voice.used' and at > now() - interval '24 hours';
  if n >= 30 then raise exception 'Denný limit hlasových prepisov je vyčerpaný'; end if;
  perform audit('voice.used', 'mandates', p_mandate::text, '{}'::jsonb);
end $$;
revoke all on function voice_quota(uuid) from public, anon;
grant execute on function voice_quota(uuid) to authenticated;
