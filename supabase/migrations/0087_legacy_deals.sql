-- Rozia CRM – 0087: história ukončených obchodov zo starého CRM (len na zobrazenie).
-- Nadväzuje na 0002 (mandates, staff). Pridáva tabuľku legacy_deals. Nič nemení v existujúcich údajoch. Bezpečné spustiť opakovane.
--
-- Riadok = jeden riadok obchodu zo starého CRM (provízia, mentorstvo, bonus pobočky, bonus regiónu) s dátumom ukončenia predaja.
-- Starý CRM nemá údaj o vyplatení, preto tu žiadny taký príznak nie je. Tabuľka sa NEPOČÍTA do kariérnych úrovní, do pohybov
-- provízií ani do výplat: úrovne berú predané nábory a staff_profiles.past_closed_cases (ručné čísla), takže sa nič nerátá dvakrát.
-- Zapisuje ju len import (servisný prístup); maklér vidí svoje riadky, admin všetky.

create table if not exists legacy_deals (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  source_id text not null,
  property_source_id text,
  mandate_id uuid references mandates (id) on delete set null,
  broker_id uuid not null references staff (id),
  kind text not null check (kind in ('provizia', 'mentorstvo', 'bonus_pobocky', 'bonus_regionu', 'ine')),
  title text,
  amount numeric(12, 2) not null,
  share numeric(5, 4),
  sale_count numeric(4, 1) not null default 0,
  closed_at date not null,
  import_batch_id uuid,
  created_at timestamptz not null default now(),
  unique (source, source_id)
);
create index if not exists legacy_deals_broker on legacy_deals (broker_id, closed_at desc);
create index if not exists legacy_deals_mandate on legacy_deals (mandate_id) where mandate_id is not null;
alter table legacy_deals enable row level security;

drop policy if exists "legacy deals read" on legacy_deals;
create policy "legacy deals read" on legacy_deals for select to authenticated
  using (broker_id = (select auth.uid()) or (select app_is_admin()));
revoke all on legacy_deals from anon;
revoke insert, update, delete, truncate on legacy_deals from authenticated;
