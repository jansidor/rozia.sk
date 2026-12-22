-- Rozia CRM – 0037: dopyty kupujúcich (import z crm2). Nadväzuje na 0001 až 0036. Pridáva jednu tabuľku, nič nemení v existujúcich údajoch.
-- Bezpečné spustiť opakovane.
--
-- Dopyt = „čo klient hľadá“ (nie ocenenie predávajúceho). Z crm2 sa preberá len väzba na klienta, makléra, stav a kategórie nehnuteľností.
-- Voľný text, kontakty ani iné osobné údaje sa nepreberajú (v crm2 sú pri klientovi). Čítať smie majiteľ klienta a admin;
-- zápis len importným skriptom (service role / SQL Editor), klientské roly nemajú INSERT, UPDATE ani DELETE.
-- Pri zmazaní klienta sa dopyty zmažú kaskádou, pri anonymizácii klienta ich maže trigger.

create table if not exists buyer_inquiries (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients (id) on delete cascade,
  broker_id uuid references staff (id) on delete set null,
  status text not null default 'aktivny' check (status in ('aktivny', 'uzavrety', 'iny')),
  state_label text check (state_label is null or length(state_label) <= 80),
  categories text[] not null default '{}',
  source text not null default 'najbyvanie-import',
  source_id text not null,
  import_batch_id uuid,
  created_at timestamptz not null default now(),
  unique (source, source_id)
);
create index if not exists buyer_inquiries_client on buyer_inquiries (client_id);
create index if not exists buyer_inquiries_batch on buyer_inquiries (import_batch_id) where import_batch_id is not null;

alter table buyer_inquiries enable row level security;
drop policy if exists "buyer inquiries read" on buyer_inquiries;
create policy "buyer inquiries read" on buyer_inquiries for select to authenticated
  using (app_is_admin() or exists (select 1 from clients c where c.id = client_id and c.owner_id = auth.uid()));
revoke insert, update, delete on buyer_inquiries from anon, authenticated;
revoke all on buyer_inquiries from anon;

-- Anonymizovaný klient nemá mať ani jeho dopyty.
create or replace function buyer_inquiries_purge_on_anonymize() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if new.anonymized_at is not null and old.anonymized_at is null then
    delete from buyer_inquiries where client_id = new.id;
  end if;
  return new;
end $$;
revoke all on function buyer_inquiries_purge_on_anonymize() from public, anon, authenticated;

drop trigger if exists buyer_inquiries_purge on clients;
create trigger buyer_inquiries_purge after update of anonymized_at on clients
  for each row execute function buyer_inquiries_purge_on_anonymize();
