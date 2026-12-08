-- Rozia CRM – 0027: modul Klienti (zoznam, detail, poznámky, pridelenie klienta makléra).
-- Nadväzuje na 0002 až 0026. Pridáva tabuľku client_notes a tri funkcie. Tabuľku clients nemení.
-- Bezpečné spustiť opakovane.
--
-- Prístup k samotným klientom sa nemení: maklér vidí svojich, admin všetkých (politika „broker own clients“ z 0002), Financie len cez finance_view_client().
-- Poznámka k nízkemu riziku: poznámky sa kontrolujú na rodné číslo a dlhé čísla (note_has_personal_number z 0024), rodné čísla CRM neukladá.

-- ───────── 1. Poznámky ke klientovi ─────────
create table if not exists client_notes (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients (id) on delete cascade,
  author_id uuid references staff (id) on delete set null,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists client_notes_client_idx on client_notes (client_id, created_at desc);
alter table client_notes enable row level security;

-- Vidí ich ten, kto vidí klienta (RLS tabuľky clients platí aj v poddotaze).
drop policy if exists "client notes read" on client_notes;
create policy "client notes read" on client_notes for select to authenticated
  using (exists (select 1 from clients c where c.id = client_id));
revoke insert, update, delete, truncate on client_notes from anon, authenticated;
revoke all on client_notes from anon;

-- ───────── 2. Pridanie poznámky (maklér klienta, admin) ─────────
create or replace function add_client_note(p_client uuid, p_body text) returns uuid
  language plpgsql security definer set search_path = public as
$$
declare c clients; b text := btrim(coalesce(p_body, '')); nid uuid;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  if b = '' then raise exception 'Napíšte poznámku'; end if;
  if char_length(b) > 1000 then raise exception 'Poznámka je príliš dlhá'; end if;
  if note_has_personal_number(b) then raise exception 'Do poznámky nezadávajte rodné číslo ani číslo dokladu'; end if;
  select * into c from clients where id = p_client;
  if not found then raise exception 'Klient neexistuje'; end if;
  if c.anonymized_at is not null then raise exception 'Klient je anonymizovaný'; end if;
  if app_role() = 'broker' and c.owner_id is distinct from auth.uid() then raise exception 'Klient nie je váš'; end if;
  insert into client_notes (client_id, author_id, body) values (p_client, auth.uid(), b) returning id into nid;
  perform audit('client.note_add', 'clients', p_client::text, jsonb_build_object('note', nid));
  return nid;
end $$;
revoke all on function add_client_note(uuid, text) from public, anon;
grant execute on function add_client_note(uuid, text) to authenticated;

-- ───────── 3. Zmazanie poznámky (autor, admin) ─────────
create or replace function delete_client_note(p_id uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare n client_notes;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into n from client_notes where id = p_id for update;
  if not found then raise exception 'Poznámka neexistuje'; end if;
  if not app_is_admin() and n.author_id is distinct from auth.uid() then raise exception 'Poznámka nie je vaša'; end if;
  delete from client_notes where id = p_id;
  perform audit('client.note_delete', 'clients', n.client_id::text, jsonb_build_object('note', p_id));
end $$;
revoke all on function delete_client_note(uuid) from public, anon;
grant execute on function delete_client_note(uuid) to authenticated;

-- ───────── 4. Pridelenie klienta maklérovi (len admin) ─────────
-- Zmení majiteľa a pobočku klienta. Nábory a ocenenia klienta sa nemenia (tie sa odovzdávajú samostatne).
create or replace function assign_client(p_client uuid, p_owner uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare c clients; t staff;
begin
  if not coalesce(app_is_admin(), false) then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into c from clients where id = p_client for update;
  if not found then raise exception 'Klient neexistuje'; end if;
  if c.anonymized_at is not null then raise exception 'Klient je anonymizovaný'; end if;
  select * into t from staff where id = p_owner and active and role in ('broker', 'admin');
  if not found then raise exception 'Vyberte makléra'; end if;
  update clients set owner_id = t.id, branch_id = t.branch_id, updated_at = now() where id = p_client;
  perform audit('client.assigned', 'clients', p_client::text, jsonb_build_object('from', c.owner_id, 'to', t.id));
end $$;
revoke all on function assign_client(uuid, uuid) from public, anon;
grant execute on function assign_client(uuid, uuid) to authenticated;
