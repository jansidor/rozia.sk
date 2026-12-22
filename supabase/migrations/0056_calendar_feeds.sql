-- Rozia CRM – 0056: odber kalendára makléra (súkromná adresa .ics, ktorú si pridá do Google, Apple alebo Outlook kalendára).
-- Nadväzuje na 0002 až 0055. Pridáva tabuľku calendar_feeds a päť funkcií. Bezpečné spustiť opakovane.
-- Každý maklér má najviac jednu adresu. Dá sa vymeniť (stará hneď prestane fungovať) alebo vypnúť.
-- Adresa funguje bez prihlásenia, preto kódy číta len server so servisným kľúčom (anon ani prihlásený funkcie podľa kódu nevolajú).
-- Funkcie podľa kódu vracia len to, čo je v .ics: názov a dátum úlohy alebo termínu náboru, nič z poznámky ani z údajov klienta.

create table if not exists calendar_feeds (
  staff_id uuid primary key references staff (id) on delete cascade,
  token text not null unique check (token ~ '^[0-9a-f]{48}$'),
  created_at timestamptz not null default now()
);
alter table calendar_feeds enable row level security;
drop policy if exists "calendar feed read own" on calendar_feeds;
create policy "calendar feed read own" on calendar_feeds for select to authenticated using (staff_id = auth.uid());
revoke insert, update, delete, truncate on calendar_feeds from anon, authenticated;
revoke all on calendar_feeds from anon;
grant select on calendar_feeds to service_role;

-- Zapne odber (alebo vráti existujúci kód).
create or replace function enable_calendar_feed() returns text
  language plpgsql security definer set search_path = public, extensions as
$$
declare me uuid := auth.uid(); t text;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select token into t from calendar_feeds where staff_id = me;
  if t is not null then return t; end if;
  t := encode(gen_random_bytes(24), 'hex');
  insert into calendar_feeds (staff_id, token) values (me, t);
  perform audit('calendar_feed.enable', 'staff', me::text, '{}'::jsonb);
  return t;
end $$;
revoke all on function enable_calendar_feed() from public, anon;
grant execute on function enable_calendar_feed() to authenticated;

-- Vymení kód: stará adresa prestane fungovať.
create or replace function rotate_calendar_feed() returns text
  language plpgsql security definer set search_path = public, extensions as
$$
declare me uuid := auth.uid(); t text;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  t := encode(gen_random_bytes(24), 'hex');
  insert into calendar_feeds (staff_id, token) values (me, t)
  on conflict (staff_id) do update set token = excluded.token, created_at = now();
  perform audit('calendar_feed.rotate', 'staff', me::text, '{}'::jsonb);
  return t;
end $$;
revoke all on function rotate_calendar_feed() from public, anon;
grant execute on function rotate_calendar_feed() to authenticated;

-- Vypne odber: adresa prestane fungovať.
create or replace function disable_calendar_feed() returns void
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid();
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  delete from calendar_feeds where staff_id = me;
  perform audit('calendar_feed.disable', 'staff', me::text, '{}'::jsonb);
end $$;
revoke all on function disable_calendar_feed() from public, anon;
grant execute on function disable_calendar_feed() to authenticated;

-- Úlohy majiteľa kódu: nesplnené s termínom, najviac 60 dní po termíne. Len id, názov, dátum, čas.
create or replace function calendar_feed_tasks(p_token text)
  returns table (id uuid, title text, due_date date, due_time time)
  language sql stable security definer set search_path = public as
$$
  select t.id, t.title, t.due_date, t.due_time
    from calendar_feeds f
    join staff s on s.id = f.staff_id and s.active and s.role in ('broker', 'admin')
    join crm_tasks t on t.owner_id = f.staff_id
   where p_token ~ '^[0-9a-f]{48}$' and f.token = p_token
     and t.done_at is null and t.due_date is not null and t.due_date >= current_date - 60
   order by t.due_date, t.due_time nulls first
   limit 1000
$$;
revoke all on function calendar_feed_tasks(text) from public, anon, authenticated;
grant execute on function calendar_feed_tasks(text) to service_role;

-- Termíny aktívnych náborov majiteľa kódu (druh, štítok, názov náboru, dátum).
create or replace function calendar_feed_deadlines(p_token text)
  returns table (id uuid, kind text, label text, due_date date, mandate_title text)
  language sql stable security definer set search_path = public as
$$
  select d.id, d.kind, d.label, d.due_date, m.title
    from calendar_feeds f
    join staff s on s.id = f.staff_id and s.active and s.role in ('broker', 'admin')
    join mandates m on m.broker_id = f.staff_id and m.status = 'aktivny' and m.anonymized_at is null
    join mandate_deadlines d on d.mandate_id = m.id
   where p_token ~ '^[0-9a-f]{48}$' and f.token = p_token
     and d.due_date >= current_date - 60
   order by d.due_date
   limit 1000
$$;
revoke all on function calendar_feed_deadlines(text) from public, anon, authenticated;
grant execute on function calendar_feed_deadlines(text) to service_role;
