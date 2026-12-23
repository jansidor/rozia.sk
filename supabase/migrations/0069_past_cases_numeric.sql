-- Rozia CRM – 0069: staff_profiles.past_closed_cases môže byť desatinné (čiastočný predaj = 0,5 obchodu).
-- Nadväzuje na 0058 (staff_profiles, zápisové funkcie), 0065, 0067 a 0068 (počítanie úrovne a provízie už pracuje s numeric).
-- Bezpečné spustiť opakovane.

alter table staff_profiles alter column past_closed_cases type numeric(8, 1);
alter table staff_profiles drop constraint if exists staff_profiles_past_closed_cases_check;
alter table staff_profiles add constraint staff_profiles_past_closed_cases_check check (past_closed_cases between 0 and 100000);

-- Zápisové funkcie berú p_past ako numeric (zmena typu parametra = nový podpis, preto drop starých).
drop function if exists admin_set_staff_profile(uuid, text, text, date, text, text, text, text, text, text, text, int, text, uuid, numeric);
drop function if exists set_my_profile(text, text, date, text, text, text, text, text, text, text, int);
drop function if exists staff_profile_write(uuid, text, text, date, text, text, text, text, text, text, text, int);

create or replace function staff_profile_write(
  p_staff uuid, p_full_name text, p_phone text, p_birth date, p_billing_name text, p_ico text, p_dic text, p_ic_dph text,
  p_address text, p_zip text, p_city text, p_past numeric)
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
revoke all on function staff_profile_write(uuid, text, text, date, text, text, text, text, text, text, text, numeric) from public, anon, authenticated;

create or replace function set_my_profile(
  p_full_name text, p_phone text, p_birth date, p_billing_name text, p_ico text, p_dic text, p_ic_dph text,
  p_address text, p_zip text, p_city text, p_past numeric)
  returns void language plpgsql security definer set search_path = public as
$$
begin
  if not exists (select 1 from staff where id = auth.uid() and active) then raise exception 'Nedostatočné oprávnenie'; end if;
  perform staff_profile_write(auth.uid(), p_full_name, p_phone, p_birth, p_billing_name, p_ico, p_dic, p_ic_dph, p_address, p_zip, p_city, p_past);
  perform audit('staff.profile', 'staff', auth.uid()::text, jsonb_build_object('by', 'self'));
end $$;
revoke all on function set_my_profile(text, text, date, text, text, text, text, text, text, text, numeric) from public, anon;
grant execute on function set_my_profile(text, text, date, text, text, text, text, text, text, text, numeric) to authenticated;

create or replace function admin_set_staff_profile(
  p_staff uuid, p_full_name text, p_phone text, p_birth date, p_billing_name text, p_ico text, p_dic text, p_ic_dph text,
  p_address text, p_zip text, p_city text, p_past numeric, p_position text, p_supervisor uuid, p_pct numeric)
  returns void language plpgsql security definer set search_path = public as
$$
declare cur uuid := p_supervisor; depth int := 0;
begin
  if not app_is_admin() then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_supervisor is not null then
    if p_supervisor = p_staff then raise exception 'Používateľ nemôže byť sám sebe nadriadený'; end if;
    if not exists (select 1 from staff where id = p_supervisor) then raise exception 'Nadriadený neexistuje'; end if;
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
revoke all on function admin_set_staff_profile(uuid, text, text, date, text, text, text, text, text, text, text, numeric, text, uuid, numeric) from public, anon;
grant execute on function admin_set_staff_profile(uuid, text, text, date, text, text, text, text, text, text, text, numeric, text, uuid, numeric) to authenticated;
