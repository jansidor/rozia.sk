-- Používatelia: karta zamestnanca ako v pôvodnom CRM (osobné a fakturačné údaje) + pozícia v hierarchii, nadriadený a percento.
-- Osobné a fakturačné údaje si vyplní používateľ sám (alebo admin), pozíciu, nadriadeného a percento mení len admin.
-- Percento je len evidencia: výpočet provízií (0018, pásma 60/70 %) sa tu nemení.
begin;

-- Súkromný bucket na fotky používateľov (max 2 MB, len JPEG). Bez politík: súbory nahráva a podpisuje server po kontrole prístupu.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('crm-staff-photos', 'crm-staff-photos', false, 2097152, array['image/jpeg']) on conflict (id) do nothing;

create table staff_profiles (
  staff_id uuid primary key references staff (id) on delete cascade,
  phone text check (phone is null or char_length(phone) <= 40),
  birth_date date check (birth_date is null or birth_date >= date '1900-01-01'),
  billing_name text check (billing_name is null or char_length(billing_name) <= 160),
  ico text check (ico is null or ico ~ '^[0-9]{6,10}$'),
  dic text check (dic is null or dic ~ '^[0-9]{8,12}$'),
  ic_dph text check (ic_dph is null or ic_dph ~ '^[A-Z]{2}[0-9A-Z]{2,12}$'),
  address text check (address is null or char_length(address) <= 200),
  zip text check (zip is null or char_length(zip) <= 12),
  city text check (city is null or char_length(city) <= 100),
  past_closed_cases int not null default 0 check (past_closed_cases between 0 and 100000),
  photo_path text check (photo_path is null or photo_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'), -- fotka v buckete crm-staff-photos
  position text check (position is null or char_length(position) <= 80),   -- pozícia v hierarchii (admin)
  supervisor_id uuid references staff (id) on delete set null,               -- nadriadený (admin)
  commission_pct numeric(5, 2) check (commission_pct is null or commission_pct between 0 and 100), -- percento (admin), len evidencia
  updated_at timestamptz not null default now(),
  check (supervisor_id is null or supervisor_id <> staff_id)
);
create index staff_profiles_supervisor on staff_profiles (supervisor_id);

alter table staff_profiles enable row level security;
-- Čítať môže len používateľ sám a admin. Zápis ide výhradne cez funkcie nižšie (s auditom).
create policy "read own or admin profile" on staff_profiles for select to authenticated
  using (staff_id = auth.uid() or app_is_admin());
revoke all on staff_profiles from anon, authenticated;
grant select on staff_profiles to authenticated;

-- Spoločné jadro zápisu. Nie je dostupné zvonka, volajú ho len funkcie nižšie, ktoré overia oprávnenie.
create function staff_profile_write(
  p_staff uuid, p_full_name text, p_phone text, p_birth date, p_billing_name text, p_ico text, p_dic text, p_ic_dph text,
  p_address text, p_zip text, p_city text, p_past int)
  returns void language plpgsql security definer set search_path = public as
$$
declare n text := nullif(trim(coalesce(p_full_name, '')), '');
begin
  if not exists (select 1 from staff where id = p_staff) then raise exception 'Zamestnanec neexistuje'; end if;
  if n is not null then
    if char_length(n) > 120 then raise exception 'Meno je príliš dlhé'; end if;
    update staff set full_name = n where id = p_staff;
  end if;
  insert into staff_profiles (staff_id, phone, birth_date, billing_name, ico, dic, ic_dph, address, zip, city, past_closed_cases)
  values (p_staff, nullif(trim(p_phone), ''), p_birth, nullif(trim(p_billing_name), ''), nullif(trim(p_ico), ''), nullif(trim(p_dic), ''),
          nullif(upper(trim(p_ic_dph)), ''), nullif(trim(p_address), ''), nullif(trim(p_zip), ''), nullif(trim(p_city), ''), coalesce(p_past, 0))
  on conflict (staff_id) do update set
    phone = excluded.phone, birth_date = excluded.birth_date, billing_name = excluded.billing_name, ico = excluded.ico, dic = excluded.dic,
    ic_dph = excluded.ic_dph, address = excluded.address, zip = excluded.zip, city = excluded.city,
    past_closed_cases = excluded.past_closed_cases, updated_at = now();
end $$;
revoke all on function staff_profile_write(uuid, text, text, date, text, text, text, text, text, text, text, int) from public, anon, authenticated;

-- Používateľ upraví svoju kartu (osobné a fakturačné údaje).
create function set_my_profile(
  p_full_name text, p_phone text, p_birth date, p_billing_name text, p_ico text, p_dic text, p_ic_dph text,
  p_address text, p_zip text, p_city text, p_past int)
  returns void language plpgsql security definer set search_path = public as
$$
begin
  if not exists (select 1 from staff where id = auth.uid() and active) then raise exception 'Nedostatočné oprávnenie'; end if;
  perform staff_profile_write(auth.uid(), p_full_name, p_phone, p_birth, p_billing_name, p_ico, p_dic, p_ic_dph, p_address, p_zip, p_city, p_past);
  perform audit('staff.profile', 'staff', auth.uid()::text, jsonb_build_object('by', 'self'));
end $$;
revoke all on function set_my_profile(text, text, date, text, text, text, text, text, text, text, int) from public, anon;
grant execute on function set_my_profile(text, text, date, text, text, text, text, text, text, text, int) to authenticated;

-- Admin doplní kartu ktoréhokoľvek používateľa vrátane pozície, nadriadeného a percenta.
create function admin_set_staff_profile(
  p_staff uuid, p_full_name text, p_phone text, p_birth date, p_billing_name text, p_ico text, p_dic text, p_ic_dph text,
  p_address text, p_zip text, p_city text, p_past int, p_position text, p_supervisor uuid, p_pct numeric)
  returns void language plpgsql security definer set search_path = public as
$$
declare cur uuid := p_supervisor; depth int := 0;
begin
  if not app_is_admin() then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_supervisor is not null then
    if p_supervisor = p_staff then raise exception 'Používateľ nemôže byť sám sebe nadriadený'; end if;
    if not exists (select 1 from staff where id = p_supervisor) then raise exception 'Nadriadený neexistuje'; end if;
    -- Kruh: nadriadený nesmie byť (nepriamo) podriadeným tohto používateľa.
    while cur is not null and depth < 50 loop
      if cur = p_staff then raise exception 'Hierarchia nesmie tvoriť kruh'; end if;
      select supervisor_id into cur from staff_profiles where staff_id = cur;
      depth := depth + 1;
    end loop;
  end if;
  perform staff_profile_write(p_staff, p_full_name, p_phone, p_birth, p_billing_name, p_ico, p_dic, p_ic_dph, p_address, p_zip, p_city, p_past);
  update staff_profiles set position = nullif(trim(p_position), ''), supervisor_id = p_supervisor, commission_pct = p_pct where staff_id = p_staff;
  perform audit('staff.profile', 'staff', p_staff::text, jsonb_build_object('by', 'admin', 'position', nullif(trim(p_position), ''),
    'supervisor', p_supervisor, 'pct', p_pct));
end $$;
revoke all on function admin_set_staff_profile(uuid, text, text, date, text, text, text, text, text, text, text, int, text, uuid, numeric) from public, anon;
grant execute on function admin_set_staff_profile(uuid, text, text, date, text, text, text, text, text, text, text, int, text, uuid, numeric) to authenticated;

-- Fotka: používateľ svoju, admin ktorúkoľvek. Predchádzajúci súbor ide do fronty na zmazanie (0029). NULL fotku odstráni.
create function set_staff_photo(p_staff uuid, p_path text) returns void language plpgsql security definer set search_path = public as
$$
declare old text;
begin
  if not exists (select 1 from staff where id = auth.uid() and active) then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_staff <> auth.uid() and not app_is_admin() then raise exception 'Nedostatočné oprávnenie'; end if;
  if not exists (select 1 from staff where id = p_staff) then raise exception 'Zamestnanec neexistuje'; end if;
  if p_path is not null and p_path !~ ('^' || p_staff::text || '/[0-9a-f-]{36}\.jpg$') then raise exception 'Neplatná fotka'; end if;
  select photo_path into old from staff_profiles where staff_id = p_staff;
  insert into staff_profiles (staff_id, photo_path) values (p_staff, p_path)
    on conflict (staff_id) do update set photo_path = excluded.photo_path, updated_at = now();
  if old is not null and old is distinct from p_path then
    insert into file_purge_queue (bucket, path) values ('crm-staff-photos', old);
  end if;
  perform audit('staff.photo', 'staff', p_staff::text, jsonb_build_object('removed', p_path is null));
end $$;
revoke all on function set_staff_photo(uuid, text) from public, anon;
grant execute on function set_staff_photo(uuid, text) to authenticated;

commit;
