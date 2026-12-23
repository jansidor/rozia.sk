-- Rozia CRM – 0070: zápis termínov z Rozie do Google kalendára makléra (jednosmerne, Rozia → Google).
-- Nadväzuje na 0002 až 0069. Pridáva tabuľky google_calendar_links a google_calendar_events a funkciu disconnect_google_calendar. Bezpečné spustiť opakovane.
-- Obnovovací token (refresh token) je zašifrovaný aplikáciou (AES-256-GCM, kľúč ROZIA_FILE_KEY) a prihlásený používateľ ho nikdy nečíta:
-- stĺpec enc_token nemá prístup pre anon ani authenticated. Zápis do oboch tabuliek robí len server so servisným kľúčom.
-- Prihlásený vidí len stav svojho prepojenia (kedy sa naposledy synchronizovalo, prípadná chyba) a odpojiť sa môže kedykoľvek.

create table if not exists google_calendar_links (
  staff_id uuid primary key references staff (id) on delete cascade,
  enc_token text not null check (char_length(enc_token) between 20 and 2000),
  calendar_id text not null default 'primary' check (char_length(calendar_id) <= 200),
  created_at timestamptz not null default now(),
  last_sync_at timestamptz,
  last_error text check (last_error is null or char_length(last_error) <= 300)
);
alter table google_calendar_links enable row level security;
drop policy if exists "google link read own" on google_calendar_links;
create policy "google link read own" on google_calendar_links for select to authenticated using (staff_id = auth.uid());
revoke all on google_calendar_links from anon, authenticated;
grant select (staff_id, calendar_id, created_at, last_sync_at, last_error) on google_calendar_links to authenticated;
grant select, insert, update, delete on google_calendar_links to service_role;

-- Ktorá udalosť v Google patrí ktorej úlohe alebo termínu (aby sa dala zmeniť alebo zmazať, keď úloha zanikne).
create table if not exists google_calendar_events (
  staff_id uuid not null references staff (id) on delete cascade,
  source_kind text not null check (source_kind in ('task', 'deadline')),
  source_id uuid not null,
  google_event_id text not null check (char_length(google_event_id) <= 200),
  content_hash text not null check (char_length(content_hash) <= 100),
  primary key (staff_id, source_kind, source_id)
);
alter table google_calendar_events enable row level security;
revoke all on google_calendar_events from anon, authenticated;
grant select, insert, update, delete on google_calendar_events to service_role;

-- Odpojenie: zmaže prepojenie a väzby udalostí. Udalosti, ktoré už sú v Google kalendári, tam ostanú (maklér ich zmaže sám).
-- Zrušenie prístupu v Google robí server pred volaním tejto funkcie.
create or replace function disconnect_google_calendar() returns void
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid();
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  delete from google_calendar_events where staff_id = me;
  delete from google_calendar_links where staff_id = me;
  perform audit('google_calendar.disconnect', 'staff', me::text, '{}'::jsonb);
end $$;
revoke all on function disconnect_google_calendar() from public, anon;
grant execute on function disconnect_google_calendar() to authenticated;
