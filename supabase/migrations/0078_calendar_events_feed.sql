-- Rozia CRM – 0078: vlastné udalosti Kalendára (0077) aj v odbere .ics a v zápise do Google.
-- Nadväzuje na 0002 až 0077. Rozširuje druhy zdroja v google_calendar_events o 'event' a pridáva dve funkcie len pre servisný kľúč.
-- Súkromie: obe funkcie vrátia len udalosti samotného majiteľa odkazu alebo makléra (nikdy cudzie, ani nesúkromné), bez poznámky.
-- Bezpečné spustiť opakovane.

alter table google_calendar_events drop constraint if exists google_calendar_events_source_kind_check;
alter table google_calendar_events add constraint google_calendar_events_source_kind_check check (source_kind in ('task', 'deadline', 'event'));

-- Udalosti majiteľa kódu odberu (názov, dátumy, čas), posledných 60 dní a ďalej.
create or replace function calendar_feed_events(p_token text)
  returns table (id uuid, title text, start_date date, end_date date, start_time time, end_time time)
  language sql stable security definer set search_path = public as
$$
  select e.id, e.title, e.start_date, e.end_date, e.start_time, e.end_time
    from calendar_feeds f
    join staff s on s.id = f.staff_id and s.active and s.role in ('broker', 'admin')
    join crm_events e on e.owner_id = f.staff_id
   where p_token ~ '^[0-9a-f]{48}$' and f.token = p_token
     and e.end_date >= current_date - 60
   order by e.start_date, e.start_time nulls first
   limit 1000
$$;
revoke all on function calendar_feed_events(text) from public, anon, authenticated;
grant execute on function calendar_feed_events(text) to service_role;

-- Udalosti makléra na zápis do jeho Google kalendára (volá cron so servisným kľúčom).
create or replace function calendar_sync_events(p_staff uuid)
  returns table (id uuid, title text, start_date date, end_date date, start_time time, end_time time)
  language sql stable security definer set search_path = public as
$$
  select e.id, e.title, e.start_date, e.end_date, e.start_time, e.end_time
    from staff s
    join crm_events e on e.owner_id = s.id
   where s.id = p_staff and s.active and s.role in ('broker', 'admin')
     and e.end_date >= current_date - 60
   order by e.start_date, e.start_time nulls first
   limit 1000
$$;
revoke all on function calendar_sync_events(uuid) from public, anon, authenticated;
grant execute on function calendar_sync_events(uuid) to service_role;
