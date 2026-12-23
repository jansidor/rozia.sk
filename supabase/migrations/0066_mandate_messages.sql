-- Rozia CRM – 0066: komunikačné kanály pri obchodnom prípade: maklér–manažér, maklér–právnik, maklér–účtovník.
-- Nadväzuje na 0002 až 0065. Správy sú interné (v CRM), upozornenie druhej strane ide do zvončeka Notifikácie, e-mail nie.
-- Manažér = admin (ako v mapovaní crm2, kým nie je samostatná rola). Účtovník = rola Financie. Právnik vidí len nábory s otvorenou žiadosťou.
-- Do správy nepatrí rodné číslo ani číslo dokladu (ako pri poznámkach). Tabuľka nemá priame práva, čítanie a zápis idú cez funkcie.
-- Bezpečné spustiť opakovane.

alter table notifications drop constraint if exists notifications_kind_check;
alter table notifications add constraint notifications_kind_check
  check (kind in ('dopyt', 'krok', 'provizia', 'dobropis', 'faktura', 'pravnik', 'inzerat', 'zhoda', 'sprava'));

create table if not exists mandate_messages (
  id uuid primary key default gen_random_uuid(),
  mandate_id uuid not null references mandates (id) on delete cascade,
  channel text not null check (channel in ('manazer', 'pravnik', 'uctovnik')),
  author_id uuid references staff (id) on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists mandate_messages_idx on mandate_messages (mandate_id, channel, created_at);
create index if not exists mandate_messages_author_idx on mandate_messages (author_id) where author_id is not null;
alter table mandate_messages enable row level security;
revoke all on mandate_messages from anon, authenticated;

-- Kto smie čítať a písať do kanála: admin všetky, maklér svoje nábory, právnik kanál právnika, účtovník kanál účtovníka.
create or replace function message_channel_ok(p_mandate uuid, p_channel text) returns boolean
  language plpgsql stable security definer set search_path = public as
$$
declare r text := app_role();
begin
  if p_channel is null or p_channel not in ('manazer', 'pravnik', 'uctovnik') then return false; end if;
  if r = 'admin' then return exists (select 1 from mandates where id = p_mandate and anonymized_at is null); end if;
  if r = 'broker' then return exists (select 1 from mandates where id = p_mandate and broker_id = auth.uid() and anonymized_at is null); end if;
  if r = 'lawyer' then return p_channel = 'pravnik' and legal_can_access(p_mandate); end if;
  if r = 'finance' then return p_channel = 'uctovnik' and exists (select 1 from mandates where id = p_mandate and anonymized_at is null); end if;
  return false;
end $$;
revoke all on function message_channel_ok(uuid, text) from public, anon, authenticated;

create or replace function list_mandate_messages(p_mandate uuid, p_channel text)
  returns table (id uuid, author_name text, author_role text, body text, created_at timestamptz, mine boolean)
  language plpgsql stable security definer set search_path = public as
$$
begin
  if not message_channel_ok(p_mandate, p_channel) then raise exception 'Nábor neexistuje'; end if;
  return query
  select m.id, coalesce(s.full_name, 'Bývalý používateľ'), coalesce(s.role, ''), m.body, m.created_at, m.author_id = auth.uid()
    from mandate_messages m left join staff s on s.id = m.author_id
   where m.mandate_id = p_mandate and m.channel = p_channel
   order by m.created_at desc limit 100;
end $$;
revoke all on function list_mandate_messages(uuid, text) from public, anon, authenticated;
grant execute on function list_mandate_messages(uuid, text) to authenticated;

create or replace function post_mandate_message(p_mandate uuid, p_channel text, p_body text) returns uuid
  language plpgsql security definer set search_path = public as
$$
declare b text := btrim(coalesce(p_body, '')); m mandates; new_id uuid; r text := app_role(); t text;
begin
  if not message_channel_ok(p_mandate, p_channel) then raise exception 'Nábor neexistuje'; end if;
  if char_length(b) = 0 then raise exception 'Napíšte správu'; end if;
  if char_length(b) > 2000 or note_has_personal_number(b) then raise exception 'Do správy nezadávajte rodné číslo ani číslo dokladu'; end if;
  select * into m from mandates where id = p_mandate;
  insert into mandate_messages (mandate_id, channel, author_id, body, created_at) values (p_mandate, p_channel, auth.uid(), b, clock_timestamp()) returning mandate_messages.id into new_id;
  t := 'Nová správa k nehnuteľnosti: „' || left(coalesce(m.title, 'bez názvu'), 80) || '“';
  if r in ('lawyer', 'finance') or (r = 'admin' and m.broker_id is distinct from auth.uid()) then
    -- Píše protistrana: upozorní sa maklér náboru.
    perform notify_staff(m.broker_id, 'sprava', t, '/crm/nabory/' || p_mandate || '/');
  else
    -- Píše maklér: upozorní sa druhá strana kanála.
    if p_channel = 'manazer' then
      perform notify_staff(null, 'sprava', t, '/crm/nabory/' || p_mandate || '/');
    elsif p_channel = 'pravnik' then
      perform notify_role('lawyer', t, '/crm/pravnik/');
    else
      perform notify_role('finance', t, '/crm/financovanie/' || p_mandate || '/');
    end if;
  end if;
  return new_id;
end $$;
revoke all on function post_mandate_message(uuid, text, text) from public, anon, authenticated;
grant execute on function post_mandate_message(uuid, text, text) to authenticated;

create or replace function notify_role(p_role text, p_title text, p_link text) returns void
  language plpgsql security definer set search_path = public as
$$
declare r record;
begin
  for r in select id from staff where role = p_role and active loop
    perform notify_staff(r.id, 'sprava', p_title, p_link);
  end loop;
end $$;
revoke all on function notify_role(text, text, text) from public, anon, authenticated;
