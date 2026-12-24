-- Rozia CRM – 0076: oznamy, spoločný chat a súkromné správy medzi kolegami (bez externej služby).
-- Nadväzuje na 0002 až 0075. Pridáva tabuľky announcements, announcement_reads, chat_messages, chat_reads, direct_messages,
-- funkcie na zápis a čítanie a tri stĺpce druhov upozornení v push_subscriptions. Bezpečné spustiť opakovane.
--
-- Súkromie súkromných správ (direct_messages):
--   * čítať ich smie len odosielateľ a príjemca (politika podľa auth.uid()), nikto iný, ani admin; žiadna výnimka pre admina neexistuje,
--   * zapisuje sa len cez send_direct_message (kontrola, že príjemca je aktívny kolega), priamy insert/update/delete je zakázaný,
--   * servisnému kľúču aplikácie je tabuľka odobraná (aplikácia ju nikdy nečíta serverom), takže ju nevie prečítať ani chyba v aplikácii,
--   * upozornenie do telefónu nikdy nenesie text správy ani meno odosielateľa (rieši aplikácia).
-- Poznámka: správy nie sú šifrované od odosielateľa po príjemcu; k databáze má technicky prístup správca Supabase.
-- Aktualizácia je bez čakania: aplikácia si správy dopytuje, keď je okno otvorené (Realtime sa nepoužíva, Free plán má limit spojení).

-- ───────── 1. Oznamy ─────────
create table if not exists announcements (
  id uuid primary key default gen_random_uuid(),
  author_id uuid references staff (id) on delete set null,
  title text not null check (char_length(title) between 1 and 120),
  body text not null check (char_length(body) between 1 and 4000),
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists announcements_created_idx on announcements (created_at desc) where deleted_at is null;
alter table announcements enable row level security;
drop policy if exists "announcements read staff" on announcements;
create policy "announcements read staff" on announcements for select to authenticated using (deleted_at is null and app_role() is not null);
revoke all on announcements from anon, authenticated;
grant select on announcements to authenticated;
grant select on announcements to service_role;

create table if not exists announcement_reads (
  announcement_id uuid not null references announcements (id) on delete cascade,
  staff_id uuid not null references staff (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (announcement_id, staff_id)
);
create index if not exists announcement_reads_staff_idx on announcement_reads (staff_id);
alter table announcement_reads enable row level security;
drop policy if exists "announcement reads own" on announcement_reads;
create policy "announcement reads own" on announcement_reads for select to authenticated using (staff_id = auth.uid());
revoke all on announcement_reads from anon, authenticated;
grant select on announcement_reads to authenticated;

-- ───────── 2. Spoločný chat ─────────
create table if not exists chat_messages (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references staff (id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (deleted_at is not null or char_length(body) between 1 and 2000)
);
create index if not exists chat_messages_created_idx on chat_messages (created_at desc) where deleted_at is null;
create index if not exists chat_messages_author_idx on chat_messages (author_id, created_at desc);
alter table chat_messages enable row level security;
drop policy if exists "chat read staff" on chat_messages;
create policy "chat read staff" on chat_messages for select to authenticated using (deleted_at is null and app_role() is not null);
revoke all on chat_messages from anon, authenticated;
grant select on chat_messages to authenticated;

create table if not exists chat_reads (
  staff_id uuid primary key references staff (id) on delete cascade,
  read_at timestamptz not null default now()
);
alter table chat_reads enable row level security;
drop policy if exists "chat reads own" on chat_reads;
create policy "chat reads own" on chat_reads for select to authenticated using (staff_id = auth.uid());
revoke all on chat_reads from anon, authenticated;
grant select on chat_reads to authenticated;

-- ───────── 3. Súkromné správy ─────────
create table if not exists direct_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references staff (id) on delete cascade,
  recipient_id uuid not null references staff (id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  deleted_at timestamptz,
  check (sender_id <> recipient_id),
  check (deleted_at is not null or char_length(body) between 1 and 2000)
);
create index if not exists direct_messages_pair_idx on direct_messages (recipient_id, sender_id, created_at desc);
create index if not exists direct_messages_sender_idx on direct_messages (sender_id, recipient_id, created_at desc);
create index if not exists direct_messages_unread_idx on direct_messages (recipient_id) where read_at is null and deleted_at is null;
alter table direct_messages enable row level security;
drop policy if exists "direct read participants" on direct_messages;
create policy "direct read participants" on direct_messages for select to authenticated
  using (deleted_at is null and (sender_id = auth.uid() or recipient_id = auth.uid()));
revoke all on direct_messages from anon, authenticated, service_role;
grant select on direct_messages to authenticated;

-- ───────── 4. Zápis (vždy cez funkciu) ─────────
create or replace function chat_actor() returns uuid
  language plpgsql stable security definer set search_path = public as
$$
begin
  if auth.uid() is null or not exists (select 1 from staff where id = auth.uid() and active) then raise exception 'Nedostatočné oprávnenie'; end if;
  return auth.uid();
end $$;
revoke all on function chat_actor() from public, anon, authenticated;

create or replace function post_announcement(p_title text, p_body text, p_pinned boolean default false) returns uuid
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); t text := btrim(coalesce(p_title, '')); b text := btrim(coalesce(p_body, '')); new_id uuid;
begin
  if not app_is_admin() then raise exception 'Nedostatočné oprávnenie'; end if;
  if char_length(t) < 1 or char_length(t) > 120 then raise exception 'Nadpis oznamu má mať 1 až 120 znakov'; end if;
  if char_length(b) < 1 or char_length(b) > 4000 then raise exception 'Oznam má mať 1 až 4000 znakov'; end if;
  if (select count(*) from announcements where author_id = me and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Za poslednú hodinu ste poslali priveľa oznamov';
  end if;
  insert into announcements (author_id, title, body, pinned) values (me, t, b, coalesce(p_pinned, false)) returning id into new_id;
  -- Autor oznam nemusí „prečítať“: označí sa mu ako prečítaný.
  insert into announcement_reads (announcement_id, staff_id) values (new_id, me) on conflict do nothing;
  return new_id;
end $$;
revoke all on function post_announcement(text, text, boolean) from public, anon, authenticated;
grant execute on function post_announcement(text, text, boolean) to authenticated;

create or replace function delete_announcement(p_id uuid) returns void
  language plpgsql security definer set search_path = public as
$$
begin
  if not app_is_admin() then raise exception 'Nedostatočné oprávnenie'; end if;
  update announcements set deleted_at = now() where id = p_id and deleted_at is null;
  if not found then raise exception 'Oznam neexistuje'; end if;
end $$;
revoke all on function delete_announcement(uuid) from public, anon, authenticated;
grant execute on function delete_announcement(uuid) to authenticated;

-- Označenie oznamov ako prečítaných (zoznam id; neexistujúce a zmazané sa ticho preskočia).
create or replace function mark_announcements_read(p_ids uuid[]) returns void
  language plpgsql security definer set search_path = public as
$$
declare me uuid := chat_actor();
begin
  insert into announcement_reads (announcement_id, staff_id)
    select a.id, me from announcements a where a.id = any (coalesce(p_ids, '{}')) and a.deleted_at is null
  on conflict do nothing;
end $$;
revoke all on function mark_announcements_read(uuid[]) from public, anon, authenticated;
grant execute on function mark_announcements_read(uuid[]) to authenticated;

-- Kto čo prečítal: len admin. Riadok je za každého aktívneho zamestnanca a každý zadaný oznam; read_at je null, ak ešte neprečítal.
create or replace function announcement_readers(p_ids uuid[])
  returns table (announcement_id uuid, staff_id uuid, full_name text, read_at timestamptz)
  language plpgsql stable security definer set search_path = public as
$$
begin
  if not app_is_admin() then raise exception 'Nedostatočné oprávnenie'; end if;
  return query
    select a.id, s.id, s.full_name, r.read_at
      from announcements a
      cross join staff s
      left join announcement_reads r on r.announcement_id = a.id and r.staff_id = s.id
     where a.id = any (coalesce(p_ids, '{}')) and a.deleted_at is null and s.active
     order by a.created_at desc, s.full_name;
end $$;
revoke all on function announcement_readers(uuid[]) from public, anon, authenticated;
grant execute on function announcement_readers(uuid[]) to authenticated;

create or replace function send_chat_message(p_body text) returns uuid
  language plpgsql security definer set search_path = public as
$$
declare me uuid := chat_actor(); b text := btrim(coalesce(p_body, '')); new_id uuid;
begin
  if char_length(b) < 1 then raise exception 'Napíšte správu'; end if;
  if char_length(b) > 2000 then raise exception 'Správa je príliš dlhá'; end if;
  if (select count(*) from chat_messages where author_id = me and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'Píšete príliš rýchlo, chvíľu počkajte';
  end if;
  insert into chat_messages (author_id, body) values (me, b) returning id into new_id;
  insert into chat_reads (staff_id) values (me) on conflict (staff_id) do update set read_at = now();
  return new_id;
end $$;
revoke all on function send_chat_message(text) from public, anon, authenticated;
grant execute on function send_chat_message(text) to authenticated;

-- Zmazať správu v spoločnom chate smie jej autor alebo admin (text sa zo záznamu odstráni).
create or replace function delete_chat_message(p_id uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare me uuid := chat_actor();
begin
  update chat_messages set deleted_at = now(), body = ''
   where id = p_id and deleted_at is null and (author_id = me or app_is_admin());
  if not found then raise exception 'Správa neexistuje'; end if;
end $$;
revoke all on function delete_chat_message(uuid) from public, anon, authenticated;
grant execute on function delete_chat_message(uuid) to authenticated;

create or replace function mark_chat_read() returns void
  language plpgsql security definer set search_path = public as
$$
declare me uuid := chat_actor();
begin
  insert into chat_reads (staff_id) values (me) on conflict (staff_id) do update set read_at = now();
end $$;
revoke all on function mark_chat_read() from public, anon, authenticated;
grant execute on function mark_chat_read() to authenticated;

create or replace function send_direct_message(p_to uuid, p_body text) returns uuid
  language plpgsql security definer set search_path = public as
$$
declare me uuid := chat_actor(); b text := btrim(coalesce(p_body, '')); new_id uuid;
begin
  if p_to is null or p_to = me or not exists (select 1 from staff where id = p_to and active) then raise exception 'Kolega neexistuje'; end if;
  if char_length(b) < 1 then raise exception 'Napíšte správu'; end if;
  if char_length(b) > 2000 then raise exception 'Správa je príliš dlhá'; end if;
  if (select count(*) from direct_messages where sender_id = me and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'Píšete príliš rýchlo, chvíľu počkajte';
  end if;
  insert into direct_messages (sender_id, recipient_id, body) values (me, p_to, b) returning id into new_id;
  return new_id;
end $$;
revoke all on function send_direct_message(uuid, text) from public, anon, authenticated;
grant execute on function send_direct_message(uuid, text) to authenticated;

-- Odosielateľ zmaže svoju správu (text sa odstráni aj z príjemcovho zobrazenia).
create or replace function delete_direct_message(p_id uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare me uuid := chat_actor();
begin
  update direct_messages set deleted_at = now(), body = '' where id = p_id and sender_id = me and deleted_at is null;
  if not found then raise exception 'Správa neexistuje'; end if;
end $$;
revoke all on function delete_direct_message(uuid) from public, anon, authenticated;
grant execute on function delete_direct_message(uuid) to authenticated;

-- Označí správy od jedného kolegu ako prečítané (len moje prijaté).
create or replace function mark_direct_read(p_peer uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare me uuid := chat_actor();
begin
  update direct_messages set read_at = now() where recipient_id = me and sender_id = p_peer and read_at is null and deleted_at is null;
end $$;
revoke all on function mark_direct_read(uuid) from public, anon, authenticated;
grant execute on function mark_direct_read(uuid) to authenticated;

-- ───────── 5. Čítanie pomocných údajov ─────────
-- Kolegovia, s ktorými sa dá písať (bez e-mailov a telefónov): meno, rola, počet neprečítaných správ od nich a čas poslednej správy v rozhovore.
create or replace function chat_people()
  returns table (id uuid, full_name text, role text, unread int, last_at timestamptz)
  language plpgsql stable security definer set search_path = public as
$$
declare me uuid := chat_actor();
begin
  return query
    select s.id, s.full_name, s.role,
           (select count(*)::int from direct_messages d where d.recipient_id = me and d.sender_id = s.id and d.read_at is null and d.deleted_at is null),
           (select max(d.created_at) from direct_messages d where d.deleted_at is null and ((d.sender_id = me and d.recipient_id = s.id) or (d.sender_id = s.id and d.recipient_id = me)))
      from staff s where s.active and s.id <> me
     order by 5 desc nulls last, s.full_name;
end $$;
revoke all on function chat_people() from public, anon, authenticated;
grant execute on function chat_people() to authenticated;

-- Počty pre menu a Prehľad: neprečítané súkromné správy, nové správy v spoločnom chate (od posledného otvorenia, najviac za 7 dní)
-- a neprečítané oznamy (najviac za 30 dní).
create or replace function chat_unread()
  returns table (dm int, chat int, announce int)
  language plpgsql stable security definer set search_path = public as
$$
declare me uuid := auth.uid(); seen timestamptz;
begin
  if me is null or not exists (select 1 from staff where id = me and active) then return query select 0, 0, 0; return; end if;
  select r.read_at into seen from chat_reads r where r.staff_id = me;
  return query select
    (select count(*)::int from direct_messages d where d.recipient_id = me and d.read_at is null and d.deleted_at is null),
    (select count(*)::int from chat_messages c where c.deleted_at is null and c.author_id <> me and c.created_at > greatest(coalesce(seen, now() - interval '7 days'), now() - interval '7 days')),
    (select count(*)::int from announcements a where a.deleted_at is null and a.created_at > now() - interval '30 days'
        and not exists (select 1 from announcement_reads x where x.announcement_id = a.id and x.staff_id = me));
end $$;
revoke all on function chat_unread() from public, anon;
grant execute on function chat_unread() to authenticated;

-- ───────── 6. Upozornenia do telefónu ─────────
-- Tri nové druhy: súkromná správa a oznam (predvolene zapnuté), spoločný chat (predvolene vypnutý, aby nerušil).
alter table push_subscriptions add column if not exists on_dm boolean not null default true;
alter table push_subscriptions add column if not exists on_announce boolean not null default true;
alter table push_subscriptions add column if not exists on_chat boolean not null default false;

drop function if exists set_push_kinds(text, boolean, boolean, boolean);
create or replace function set_push_kinds(p_endpoint text, p_lead boolean, p_match boolean, p_morning boolean default null,
                                          p_dm boolean default null, p_announce boolean default null, p_chat boolean default null) returns void
  language plpgsql security definer set search_path = public as
$$
begin
  update push_subscriptions
     set on_lead = coalesce(p_lead, false),
         on_match = coalesce(p_match, false),
         on_morning = coalesce(p_morning, on_morning),
         on_dm = coalesce(p_dm, on_dm),
         on_announce = coalesce(p_announce, on_announce),
         on_chat = coalesce(p_chat, on_chat)
   where endpoint = p_endpoint and staff_id = auth.uid();
end $$;
revoke all on function set_push_kinds(text, boolean, boolean, boolean, boolean, boolean, boolean) from public, anon;
grant execute on function set_push_kinds(text, boolean, boolean, boolean, boolean, boolean, boolean) to authenticated;
