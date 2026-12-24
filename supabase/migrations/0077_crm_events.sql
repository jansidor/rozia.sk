-- Rozia CRM – 0077: vlastné udalosti v Kalendári (Súkromné, Pracovné, Dovolenka, Nezaradené).
-- Nadväzuje na 0002 až 0076. Pridáva tabuľku crm_events a tri funkcie. Bezpečné spustiť opakovane.
-- Súkromie: súkromnú udalosť vidí len jej majiteľ (ani admin). Ostatné druhy vidia kolegovia (maklér, admin).
-- Tabuľka nemá priamy prístup pre aplikáciu: čítanie ide cez crm_events_between, zápis cez save_crm_event a delete_crm_event.
-- Text sa kontroluje na rodné číslo a dlhé čísla (note_has_personal_number z 0024).

create table if not exists crm_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references staff (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  note text check (note is null or char_length(note) <= 1000),
  category text not null default 'other' check (category in ('private', 'work', 'vacation', 'other')),
  start_date date not null,
  end_date date not null,
  start_time time,
  end_time time,
  created_at timestamptz not null default now(),
  check (end_date >= start_date and end_date <= start_date + 366),
  check (end_time is null or start_time is not null)
);
create index if not exists crm_events_owner_idx on crm_events (owner_id, start_date);
create index if not exists crm_events_range_idx on crm_events (start_date, end_date);
alter table crm_events enable row level security;
revoke all on crm_events from anon, authenticated, service_role;

create or replace function crm_events_between(p_from date, p_to date)
  returns table (id uuid, owner_id uuid, owner_name text, mine boolean, title text, note text, category text,
                 start_date date, end_date date, start_time time, end_time time)
  language plpgsql stable security definer set search_path = public as
$$
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  return query
    select e.id, e.owner_id, s.full_name, e.owner_id = auth.uid(), e.title,
           case when e.owner_id = auth.uid() then e.note else null end,
           e.category, e.start_date, e.end_date, e.start_time, e.end_time
      from crm_events e join staff s on s.id = e.owner_id
     where e.start_date < p_to and e.end_date >= p_from
       and (e.owner_id = auth.uid() or e.category <> 'private')
     order by e.start_date, e.start_time nulls first, e.title
     limit 1000;
end $$;
revoke all on function crm_events_between(date, date) from public, anon;
grant execute on function crm_events_between(date, date) to authenticated;

-- Pridanie (p_id null) alebo úprava vlastnej udalosti.
create or replace function save_crm_event(p_id uuid, p_title text, p_category text, p_start date, p_end date,
                                          p_start_time time default null, p_end_time time default null, p_note text default null)
  returns uuid language plpgsql security definer set search_path = public as
$$
declare t text := btrim(coalesce(p_title, '')); n text := nullif(btrim(coalesce(p_note, '')), ''); nid uuid;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  if t = '' then raise exception 'Napíšte názov udalosti'; end if;
  if char_length(t) > 200 then raise exception 'Názov udalosti je príliš dlhý'; end if;
  if n is not null and char_length(n) > 1000 then raise exception 'Poznámka je príliš dlhá'; end if;
  if p_category not in ('private', 'work', 'vacation', 'other') then raise exception 'Neplatný druh udalosti'; end if;
  if p_start is null or p_end is null or p_end < p_start or p_end > p_start + 366 then raise exception 'Skontrolujte dátum udalosti'; end if;
  if p_end_time is not null and p_start_time is null then raise exception 'Skontrolujte čas udalosti'; end if;
  if p_start_time is not null and p_end_time is not null and p_start = p_end and p_end_time < p_start_time then raise exception 'Skontrolujte čas udalosti'; end if;
  if note_has_personal_number(t) or (n is not null and note_has_personal_number(n)) then
    raise exception 'Do udalosti nezadávajte rodné číslo ani číslo dokladu';
  end if;
  if p_id is null then
    insert into crm_events (owner_id, title, note, category, start_date, end_date, start_time, end_time)
      values (auth.uid(), t, n, p_category, p_start, p_end, p_start_time, p_end_time) returning id into nid;
  else
    update crm_events set title = t, note = n, category = p_category, start_date = p_start, end_date = p_end,
           start_time = p_start_time, end_time = p_end_time
     where id = p_id and owner_id = auth.uid() returning id into nid;
    if nid is null then raise exception 'Udalosť nie je vaša'; end if;
  end if;
  return nid;
end $$;
revoke all on function save_crm_event(uuid, text, text, date, date, time, time, text) from public, anon;
grant execute on function save_crm_event(uuid, text, text, date, date, time, time, text) to authenticated;

create or replace function delete_crm_event(p_id uuid) returns void
  language plpgsql security definer set search_path = public as
$$
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  delete from crm_events where id = p_id and owner_id = auth.uid();
  if not found then raise exception 'Udalosť nie je vaša'; end if;
end $$;
revoke all on function delete_crm_event(uuid) from public, anon;
grant execute on function delete_crm_event(uuid) to authenticated;
