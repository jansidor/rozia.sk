-- Rozia CRM – 0015: údaje z listu vlastníctva uložené k náboru a záznam o vygenerovaní zmluvy o sprostredkovaní.
-- Nadväzuje na 0002 až 0014. Pridáva jednu tabuľku a dve funkcie. Nič nemaže ani nemení v existujúcich údajoch.
-- Bezpečné spustiť opakovane.
--
-- Ukladá sa len popis nehnuteľnosti z LV (číslo LV, okres, obec, k. ú., parcely, stavby, byty a podiely).
-- Vlastníci, rodné čísla ani ťarchy sa sem NEUKLADAJÚ (aplikácia ich do JSON nedáva, funkcia ich odmietne).

-- ───────── 1. Údaje z LV ─────────
create table if not exists mandate_lv (
  mandate_id uuid primary key references mandates (id) on delete cascade,
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 16384),
  updated_by uuid references staff (id),
  updated_at timestamptz not null default now()
);
alter table mandate_lv enable row level security;

-- Čítať: maklér svoj nábor, admin všetko. Zápis len cez save_mandate_lv().
drop policy if exists "mandate lv read" on mandate_lv;
create policy "mandate lv read" on mandate_lv for select to authenticated
  using (exists (select 1 from mandates m where m.id = mandate_id and (m.broker_id = auth.uid() or app_is_admin())));
revoke insert, update, delete on mandate_lv from anon, authenticated;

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
  if p_data is null or jsonb_typeof(p_data) <> 'object' or pg_column_size(p_data) > 16384
     or p_data ? 'owners' or p_data ? 'encumbrances' then
    raise exception 'Neplatné údaje z LV';
  end if;
  insert into mandate_lv (mandate_id, data, updated_by, updated_at)
  values (p_mandate, p_data, auth.uid(), now())
  on conflict (mandate_id) do update set data = excluded.data, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  perform audit('mandate.lv_saved', 'mandates', p_mandate::text, '{}'::jsonb);
end $$;
revoke all on function save_mandate_lv(uuid, jsonb) from public, anon;
grant execute on function save_mandate_lv(uuid, jsonb) to authenticated;

-- ───────── 2. Záznam o vygenerovaní zmluvy ─────────
-- Zmluva obsahuje osobné údaje klienta, preto každé vygenerovanie ide do auditu (kto, kedy, ktorá šablóna).
-- Súbor sa nikde neukladá, vytvorí sa pri stiahnutí.
create or replace function log_contract_generated(p_mandate uuid, p_code text) returns void
  language plpgsql security definer set search_path = public as
$$
declare m mandates;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into m from mandates where id = p_mandate;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if app_role() = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
  if m.anonymized_at is not null then raise exception 'Nábor je anonymizovaný'; end if;
  if p_code is null or p_code !~ '^zmluva-o-sprostredkovani-(predaja|prenajmu)-(mimo-priestorov|v-priestoroch)-(exkluzivna|neexkluzivna)$' then
    raise exception 'Šablóna neexistuje';
  end if;
  perform audit('document.generated', 'mandates', p_mandate::text, jsonb_build_object('template', p_code));
end $$;
revoke all on function log_contract_generated(uuid, text) from public, anon;
grant execute on function log_contract_generated(uuid, text) to authenticated;

-- ───────── 3. Anonymizácia ─────────
create or replace function wipe_lv_on_anonymize() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if new.anonymized_at is not null and old.anonymized_at is null then
    delete from mandate_lv where mandate_id = new.id;
  end if;
  return new;
end $$;
revoke all on function wipe_lv_on_anonymize() from public, anon, authenticated;
drop trigger if exists mandates_wipe_lv on mandates;
create trigger mandates_wipe_lv after update of anonymized_at on mandates
  for each row execute function wipe_lv_on_anonymize();
