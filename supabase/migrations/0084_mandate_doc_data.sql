-- Rozia CRM – 0084: údaje zmlúv a dokumentov uložené k náboru (kupujúci, nájomca, dohodnuté údaje).
-- Nadväzuje na 0001 až 0083. Pridáva jednu tabuľku a jednu funkciu, mení jednu triggerovú funkciu. Nič nemaže v existujúcich údajoch.
-- Bezpečné spustiť opakovane.
--
-- Medzi rezerváciou a kúpnou zmluvou ubehnú týždne, preto sa údaje zadané pri vytvorení dokumentu (kupujúci, druhý kupujúci, nájomca,
-- záloha, parcely, ťarchy…) uložia k náboru a ponúknu sa v ďalších dokumentoch. Rodné čísla, čísla dokladov ani IBAN sa NIKDY neukladajú:
-- funkcia odmietne kľúč, ktorý ich označuje, aj hodnotu, ktorá vyzerá ako rodné číslo alebo IBAN. Čítať smie maklér svojho náboru a admin
-- (rovnako ako mandate_owners), zápis len cez save_mandate_doc_data() (audit bez osobných údajov). Pri anonymizácii náboru sa údaje zmažú,
-- pri zmazaní náboru kaskádou.

create table if not exists mandate_doc_data (
  mandate_id uuid primary key references mandates (id) on delete cascade,
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  saved_by uuid references staff (id),
  saved_at timestamptz not null default now()
);
alter table mandate_doc_data enable row level security;

drop policy if exists "mandate doc data read" on mandate_doc_data;
create policy "mandate doc data read" on mandate_doc_data for select to authenticated
  using (exists (select 1 from mandates m where m.id = mandate_id and (m.broker_id = auth.uid() or app_is_admin())));
revoke insert, update, delete, truncate on mandate_doc_data from anon, authenticated;
revoke all on mandate_doc_data from anon;

-- Zlúči nové hodnoty s uloženými: prázdny text kľúč zmaže. Najviac 160 kľúčov, hodnota najviac 400 znakov.
create or replace function save_mandate_doc_data(p_mandate uuid, p_data jsonb) returns integer
  language plpgsql security definer set search_path = public as
$$
declare
  m mandates;
  k text; v jsonb; s text;
  cur jsonb; merged jsonb; n int;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into m from mandates where id = p_mandate;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if app_role() = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
  if m.status <> 'aktivny' or m.anonymized_at is not null then raise exception 'Nábor nie je aktívny'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or (select count(*) from jsonb_object_keys(p_data)) > 160 then
    raise exception 'Neplatné údaje dokumentu';
  end if;
  -- najprv overiť všetko, potom zapisovať
  for k, v in select * from jsonb_each(p_data) loop
    if k !~ '^[a-z][a-z0-9_]{0,48}$' then raise exception 'Neplatný kľúč údaja'; end if;
    if k ~ '(^|_)(rc|doc|iban|rodne|id_no|op)(_|$)' then raise exception 'Rodné číslo, doklad a IBAN sa neukladajú'; end if;
    if jsonb_typeof(v) <> 'string' then raise exception 'Neplatná hodnota údaja'; end if;
    s := v #>> '{}';
    if length(s) > 400 then raise exception 'Hodnota údaja je príliš dlhá'; end if;
    if (k !~ '(phone|tel)' and looks_like_birth_no(s)) or s ~* '[A-Z]{2}\d{2}\s?[A-Z0-9]{4}[A-Z0-9 ]{8,}' then raise exception 'Údaj vyzerá ako rodné číslo alebo IBAN'; end if;
  end loop;

  select coalesce(data, '{}'::jsonb) into cur from mandate_doc_data where mandate_id = p_mandate;
  merged := coalesce(cur, '{}'::jsonb) || p_data;
  -- prázdne hodnoty = zmazať kľúč
  for k in select key from jsonb_each_text(merged) where btrim(value) = '' loop merged := merged - k; end loop;
  select count(*) into n from jsonb_object_keys(merged);
  insert into mandate_doc_data (mandate_id, data, saved_by, saved_at) values (p_mandate, merged, auth.uid(), now())
  on conflict (mandate_id) do update set data = excluded.data, saved_by = excluded.saved_by, saved_at = excluded.saved_at;
  perform audit('mandate.doc_data_saved', 'mandates', p_mandate::text, jsonb_build_object('count', n));
  return n;
end $$;
revoke all on function save_mandate_doc_data(uuid, jsonb) from public, anon;
grant execute on function save_mandate_doc_data(uuid, jsonb) to authenticated;

-- Anonymizácia náboru zmaže aj uložené údaje dokumentov (rozšírenie funkcie z 0033).
create or replace function wipe_lv_on_anonymize() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if new.anonymized_at is not null and old.anonymized_at is null then
    delete from mandate_lv where mandate_id = new.id;
    delete from mandate_owners where mandate_id = new.id;
    delete from mandate_doc_data where mandate_id = new.id;
  end if;
  return new;
end $$;
revoke all on function wipe_lv_on_anonymize() from public, anon, authenticated;
