-- Rozia CRM – 0033: vlastníci z listu vlastníctva uložení k náboru (na vyplnenie zmlúv).
-- Nadväzuje na 0001 až 0032. Pridáva jednu tabuľku a jednu funkciu, mení jednu triggerovú funkciu. Nič nemaže v existujúcich údajoch.
-- Bezpečné spustiť opakovane.
--
-- Ukladá sa len meno, adresa trvalého pobytu, dátum narodenia a spoluvlastnícky podiel vlastníka, a to len so súhlasom klienta
-- (potvrdenie makléra pri vytváraní náboru). Rodné číslo, číslo dokladu ani iný identifikátor sa NIKDY neukladajú:
-- funkcia odmietne akýkoľvek text, ktorý vyzerá ako rodné číslo, aj neznámy kľúč v JSON.
-- Čítať smie maklér svojho náboru a admin; zápis len cez save_mandate_owners() (audit bez osobných údajov).
-- Pri anonymizácii náboru sa riadky zmažú (rovnako ako údaje z LV), pri zmazaní náboru kaskádou.

create table if not exists mandate_owners (
  mandate_id uuid not null references mandates (id) on delete cascade,
  position smallint not null check (position between 1 and 12),
  full_name text not null check (length(full_name) between 1 and 160),
  address text check (address is null or length(address) <= 300),
  birth_date date check (birth_date is null or (birth_date >= date '1900-01-01' and birth_date <= current_date)),
  share text check (share is null or share ~ '^\d{1,9}/\d{1,9}$'),
  is_client boolean not null default false,
  saved_by uuid references staff (id),
  saved_at timestamptz not null default now(),
  primary key (mandate_id, position)
);
alter table mandate_owners enable row level security;

drop policy if exists "mandate owners read" on mandate_owners;
create policy "mandate owners read" on mandate_owners for select to authenticated
  using (exists (select 1 from mandates m where m.id = mandate_id and (m.broker_id = auth.uid() or app_is_admin())));
revoke insert, update, delete on mandate_owners from anon, authenticated;
revoke all on mandate_owners from anon;

-- Text, ktorý vyzerá ako rodné číslo (6 číslic, lomka, 3 až 4 číslice, alebo 9 až 10 číslic za sebou).
create or replace function looks_like_birth_no(p text) returns boolean
  language sql immutable as
$$ select coalesce(p ~ '\d{6}\s*/\s*\d{3,4}' or p ~ '(^|\D)\d{9,10}(\D|$)', false) $$;

create or replace function save_mandate_owners(p_mandate uuid, p_owners jsonb, p_consent boolean) returns integer
  language plpgsql security definer set search_path = public as
$$
declare
  m mandates;
  o jsonb; k text; i int := 0; n int;
  nm text; ad text; bd date; sh text; cl boolean; clients_n int := 0;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_consent is not true then raise exception 'Chýba súhlas klienta so spracovaním údajov z LV'; end if;
  select * into m from mandates where id = p_mandate;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if app_role() = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
  if m.status <> 'aktivny' or m.anonymized_at is not null then raise exception 'Nábor nie je aktívny'; end if;
  if p_owners is null or jsonb_typeof(p_owners) <> 'array' or jsonb_array_length(p_owners) not between 1 and 12 then
    raise exception 'Neplatný zoznam vlastníkov';
  end if;
  -- najprv overiť všetko, potom zapisovať
  for o in select * from jsonb_array_elements(p_owners) loop
    if jsonb_typeof(o) <> 'object' then raise exception 'Neplatný vlastník'; end if;
    for k in select jsonb_object_keys(o) loop
      if k not in ('name', 'address', 'birthDate', 'share', 'isClient') then raise exception 'Neplatné pole vlastníka'; end if;
    end loop;
    nm := btrim(coalesce(o ->> 'name', ''));
    ad := nullif(btrim(coalesce(o ->> 'address', '')), '');
    if length(nm) not between 1 and 160 or (ad is not null and length(ad) > 300) then raise exception 'Neplatné meno alebo adresa vlastníka'; end if;
    if looks_like_birth_no(nm) or looks_like_birth_no(coalesce(ad, '')) then raise exception 'Údaje obsahujú rodné číslo'; end if;
    if o ->> 'birthDate' is not null and (o ->> 'birthDate') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Neplatný dátum narodenia'; end if;
    if o ->> 'share' is not null and (o ->> 'share') !~ '^\d{1,9}/\d{1,9}$' then raise exception 'Neplatný podiel'; end if;
    if coalesce((o ->> 'isClient')::boolean, false) then clients_n := clients_n + 1; end if;
  end loop;
  if clients_n > 1 then raise exception 'Klientom môže byť len jeden vlastník'; end if;

  delete from mandate_owners where mandate_id = p_mandate;
  for o in select * from jsonb_array_elements(p_owners) loop
    i := i + 1;
    nm := btrim(o ->> 'name');
    ad := nullif(btrim(coalesce(o ->> 'address', '')), '');
    bd := nullif(o ->> 'birthDate', '')::date;
    sh := nullif(o ->> 'share', '');
    cl := coalesce((o ->> 'isClient')::boolean, false);
    insert into mandate_owners (mandate_id, position, full_name, address, birth_date, share, is_client, saved_by)
    values (p_mandate, i, nm, ad, bd, sh, cl, auth.uid());
    -- Klient náboru dostane dátum narodenia a adresu, ak ich ešte nemá (nikdy sa neprepíše údaj zadaný ručne).
    if cl then
      update clients set birth_date = coalesce(birth_date, bd), address = coalesce(nullif(btrim(address), ''), ad), updated_at = now()
       where id = m.client_id;
    end if;
  end loop;
  n := i;
  perform audit('mandate.owners_saved', 'mandates', p_mandate::text, jsonb_build_object('count', n));
  return n;
end $$;
revoke all on function save_mandate_owners(uuid, jsonb, boolean) from public, anon;
grant execute on function save_mandate_owners(uuid, jsonb, boolean) to authenticated;

-- Anonymizácia náboru zmaže aj vlastníkov (rozšírenie funkcie z 0015).
create or replace function wipe_lv_on_anonymize() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if new.anonymized_at is not null and old.anonymized_at is null then
    delete from mandate_lv where mandate_id = new.id;
    delete from mandate_owners where mandate_id = new.id;
  end if;
  return new;
end $$;
revoke all on function wipe_lv_on_anonymize() from public, anon, authenticated;
revoke all on function looks_like_birth_no(text) from public, anon;
