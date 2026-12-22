-- Používatelia: karta zamestnanca ako v pôvodnom CRM (osobné a fakturačné údaje) + pozícia v hierarchii, nadriadený a percento.
-- Osobné a fakturačné údaje si vyplní používateľ sám (alebo admin), pozíciu, nadriadeného a percento mení len admin.
-- Percento (1 až 70 %): ak je vyplnené, nahrádza pásma 60/70 % (0018) pri NOVOM zaúčtovaní provízie. Zaúčtované a vyplatené provízie sa
-- nemenia; riadok zaúčtovaný s percentom je označený share_manual a prepočet pásma (recalc_commissions) ho preskočí.
begin;

-- Fotky ležia v súkromnom buckete crm-staff-photos (JPEG, max 2 MB, bez politík: súbory nahráva a podpisuje server po kontrole prístupu).
-- Bucket vytvára scripts/bundle-migrations.mjs (v CI nie je schéma storage), alebo ručne v Supabase: Storage → New bucket.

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
  commission_pct numeric(5, 2) check (commission_pct is null or commission_pct between 1 and 70), -- percento makléra (admin); ak je vyplnené, nahrádza pásma 60/70 % pri NOVOM zaúčtovaní provízie (max 70 % ako v 0018)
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

-- ───────── Percento makléra do výpočtu provízie ─────────
alter table deal_commissions add column if not exists share_manual boolean not null default false;

create or replace function recalc_commissions(p_broker uuid, p_from timestamptz) returns int
  language plpgsql security definer set search_path = public as
$$
declare c deal_commissions; g numeric; s numeric; b numeric; n int := 0;
begin
  for c in select * from deal_commissions where broker_id = p_broker and closed_at >= p_from and status = 'schvalena' and not share_manual
             order by closed_at, mandate_id for update loop
    select coalesce(sum(x.gross), 0) into g from deal_commissions x
      where x.broker_id = p_broker and x.mandate_id <> c.mandate_id
        and x.closed_at < c.closed_at and x.closed_at >= c.closed_at - interval '365 days';
    s := commission_share(g);
    b := round(c.gross * s, 2);
    if g is distinct from c.gci_12m or s is distinct from c.share then
      update deal_commissions set gci_12m = g, share = s, broker_amount = b, company_amount = c.gross - b, updated_at = now()
        where mandate_id = c.mandate_id;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

create or replace function record_commission(p_mandate uuid, p_sale_price numeric, p_gross numeric, p_note text default null)
  returns numeric language plpgsql security definer set search_path = public as
$$
declare m mandates; prev deal_commissions; g numeric; s numeric; b numeric; manual numeric; nt text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not coalesce(app_is_admin(), false) then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_gross is null or p_gross <= 0 or p_gross > 10000000 then raise exception 'Zadajte hrubú províziu'; end if;
  if p_sale_price is not null and (p_sale_price <= 0 or p_sale_price > 1000000000) then raise exception 'Skontrolujte predajnú cenu'; end if;
  if p_sale_price is not null and p_gross > p_sale_price then raise exception 'Provízia je vyššia ako predajná cena'; end if;
  if nt is not null and char_length(nt) > 500 then raise exception 'Poznámka je príliš dlhá'; end if;
  select * into m from mandates where id = p_mandate for share;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if m.status <> 'predany' or m.closed_at is null then raise exception 'Obchod nie je uzavretý'; end if;
  select * into prev from deal_commissions where mandate_id = p_mandate for update;
  if found and prev.status = 'vyplatena' then raise exception 'Vyplatená provízia sa už nemení'; end if;

  select coalesce(sum(x.gross), 0) into g from deal_commissions x
    where x.broker_id = m.broker_id and x.mandate_id <> p_mandate
      and x.closed_at < m.closed_at and x.closed_at >= m.closed_at - interval '365 days';
  select commission_pct into manual from staff_profiles where staff_id = m.broker_id;
  s := coalesce(manual / 100, commission_share(g));
  b := round(p_gross * s, 2);
  insert into deal_commissions (mandate_id, broker_id, closed_at, sale_price, gross, gci_12m, share, share_manual, broker_amount, company_amount, note, created_by)
    values (p_mandate, m.broker_id, m.closed_at, p_sale_price, p_gross, g, s, manual is not null, b, p_gross - b, nt, auth.uid())
  on conflict (mandate_id) do update set
    broker_id = excluded.broker_id, closed_at = excluded.closed_at, sale_price = excluded.sale_price, gross = excluded.gross,
    gci_12m = excluded.gci_12m, share = excluded.share, share_manual = excluded.share_manual, broker_amount = excluded.broker_amount,
    company_amount = excluded.company_amount, note = excluded.note, updated_at = now();
  perform recalc_commissions(m.broker_id, m.closed_at);
  perform audit(case when prev.mandate_id is null then 'commission.recorded' else 'commission.updated' end, 'mandates', p_mandate::text,
    jsonb_build_object('gross', p_gross, 'share', s, 'manual', manual is not null, 'old_gross', prev.gross));
  return s;
end $$;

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
