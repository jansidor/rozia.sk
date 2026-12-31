-- Rozia CRM – 0092: druh udalosti „Obhliadka“ s nepovinnou väzbou na klienta a nábor.
-- Nadväzuje na 0002 až 0091. Rozširuje crm_events (0077) o druh 'viewing' a stĺpce client_id, mandate_id.
-- Súkromie: väzba (meno klienta, názov náboru) sa vráti len majiteľovi udalosti. Kolegovia vidia ako doteraz len názov, dátum a čas.
-- Odber .ics a zápis do Google (0078) čítajú len názov a čas, takže sa tam nedostane nič o klientovi ani náboroch.
-- Existujúce udalosti sa nemenia (nové stĺpce sú prázdne). Bezpečné spustiť opakovane.
-- Vrátenie: drop function save_crm_event(uuid, text, text, date, date, time, time, text, uuid, uuid); drop function crm_events_between(date, date);
--   potom znova vytvoriť obe funkcie z 0077; update crm_events set category = 'work' where category = 'viewing';
--   alter table crm_events drop column client_id, drop column mandate_id; a vrátiť check druhov na štyri pôvodné.

alter table crm_events add column if not exists client_id uuid references clients (id) on delete set null;
alter table crm_events add column if not exists mandate_id uuid references mandates (id) on delete set null;
create index if not exists crm_events_client_idx on crm_events (client_id) where client_id is not null;
create index if not exists crm_events_mandate_idx on crm_events (mandate_id) where mandate_id is not null;

alter table crm_events drop constraint if exists crm_events_category_check;
alter table crm_events add constraint crm_events_category_check check (category in ('private', 'work', 'vacation', 'other', 'viewing'));

drop function if exists crm_events_between(date, date);
create function crm_events_between(p_from date, p_to date)
  returns table (id uuid, owner_id uuid, owner_name text, mine boolean, title text, note text, category text,
                 start_date date, end_date date, start_time time, end_time time,
                 client_id uuid, client_name text, mandate_id uuid, mandate_title text)
  language plpgsql stable security definer set search_path = public as
$$
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  return query
    select e.id, e.owner_id, s.full_name, e.owner_id = auth.uid(), e.title,
           case when e.owner_id = auth.uid() then e.note else null end,
           e.category, e.start_date, e.end_date, e.start_time, e.end_time,
           case when e.owner_id = auth.uid() then e.client_id else null end,
           case when e.owner_id = auth.uid() then c.full_name else null end,
           case when e.owner_id = auth.uid() then e.mandate_id else null end,
           case when e.owner_id = auth.uid() then m.title else null end
      from crm_events e
      join staff s on s.id = e.owner_id
      left join clients c on c.id = e.client_id and c.anonymized_at is null
      left join mandates m on m.id = e.mandate_id
     where e.start_date < p_to and e.end_date >= p_from
       and (e.owner_id = auth.uid() or e.category <> 'private')
     order by e.start_date, e.start_time nulls first, e.title
     limit 1000;
end $$;
revoke all on function crm_events_between(date, date) from public, anon;
grant execute on function crm_events_between(date, date) to authenticated;

drop function if exists save_crm_event(uuid, text, text, date, date, time, time, text);
create or replace function save_crm_event(p_id uuid, p_title text, p_category text, p_start date, p_end date,
                               p_start_time time default null, p_end_time time default null, p_note text default null,
                               p_client uuid default null, p_mandate uuid default null)
  returns uuid language plpgsql security definer set search_path = public as
$$
declare t text := btrim(coalesce(p_title, '')); n text := nullif(btrim(coalesce(p_note, '')), ''); nid uuid; c clients; m mandates;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  if t = '' then raise exception 'Napíšte názov udalosti'; end if;
  if char_length(t) > 200 then raise exception 'Názov udalosti je príliš dlhý'; end if;
  if n is not null and char_length(n) > 1000 then raise exception 'Poznámka je príliš dlhá'; end if;
  if p_category not in ('private', 'work', 'vacation', 'other', 'viewing') then raise exception 'Neplatný druh udalosti'; end if;
  if p_start is null or p_end is null or p_end < p_start or p_end > p_start + 366 then raise exception 'Skontrolujte dátum udalosti'; end if;
  if p_end_time is not null and p_start_time is null then raise exception 'Skontrolujte čas udalosti'; end if;
  if p_start_time is not null and p_end_time is not null and p_start = p_end and p_end_time < p_start_time then raise exception 'Skontrolujte čas udalosti'; end if;
  if note_has_personal_number(t) or (n is not null and note_has_personal_number(n)) then
    raise exception 'Do udalosti nezadávajte rodné číslo ani číslo dokladu';
  end if;
  if p_client is not null then
    select * into c from clients where id = p_client;
    if not found then raise exception 'Klient neexistuje'; end if;
    if c.anonymized_at is not null then raise exception 'Klient je anonymizovaný'; end if;
    if not coalesce(app_is_admin(), false) and c.owner_id is distinct from auth.uid() then raise exception 'Klient nie je váš'; end if;
  end if;
  if p_mandate is not null then
    select * into m from mandates where id = p_mandate;
    if not found then raise exception 'Nábor neexistuje'; end if;
    if not coalesce(app_is_admin(), false) and m.broker_id is distinct from auth.uid() then raise exception 'Nábor nie je váš'; end if;
  end if;
  if p_id is null then
    insert into crm_events (owner_id, title, note, category, start_date, end_date, start_time, end_time, client_id, mandate_id)
      values (auth.uid(), t, n, p_category, p_start, p_end, p_start_time, p_end_time, p_client, p_mandate) returning id into nid;
  else
    update crm_events set title = t, note = n, category = p_category, start_date = p_start, end_date = p_end,
           start_time = p_start_time, end_time = p_end_time,
           client_id = coalesce(p_client, client_id), mandate_id = coalesce(p_mandate, mandate_id)
     where id = p_id and owner_id = auth.uid() returning id into nid;
    if nid is null then raise exception 'Udalosť nie je vaša'; end if;
  end if;
  return nid;
end $$;
revoke all on function save_crm_event(uuid, text, text, date, date, time, time, text, uuid, uuid) from public, anon;
grant execute on function save_crm_event(uuid, text, text, date, date, time, time, text, uuid, uuid) to authenticated;
