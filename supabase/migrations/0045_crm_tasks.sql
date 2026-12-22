-- Rozia CRM – 0045: modul Úlohy (pripomienky a ďalšie kroky makléra).
-- Nadväzuje na 0002 až 0044. Pridáva tabuľku crm_tasks a tri funkcie. Bezpečné spustiť opakovane.
-- Maklér vidí svoje úlohy, admin všetky. Zápis len cez funkcie. Úloha môže odkazovať na klienta alebo nábor, ktorý vidí jej majiteľ.
-- Text sa kontroluje na rodné číslo a dlhé čísla (note_has_personal_number z 0024).

create table if not exists crm_tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references staff (id) on delete cascade,
  created_by uuid references staff (id) on delete set null,
  title text not null check (char_length(title) between 1 and 200),
  note text check (note is null or char_length(note) <= 1000),
  due_date date,
  done_at timestamptz,
  client_id uuid references clients (id) on delete cascade,
  mandate_id uuid references mandates (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists crm_tasks_owner_idx on crm_tasks (owner_id, done_at, due_date);
create index if not exists crm_tasks_client_idx on crm_tasks (client_id) where client_id is not null;
create index if not exists crm_tasks_mandate_idx on crm_tasks (mandate_id) where mandate_id is not null;
create index if not exists crm_tasks_created_by_idx on crm_tasks (created_by) where created_by is not null;
alter table crm_tasks enable row level security;

drop policy if exists "tasks read" on crm_tasks;
create policy "tasks read" on crm_tasks for select to authenticated
  using (owner_id = (select auth.uid()) or coalesce((select app_is_admin()), false));
revoke insert, update, delete, truncate on crm_tasks from anon, authenticated;
revoke all on crm_tasks from anon;

-- Pridanie úlohy. Maklér si ju pridá sám sebe, admin môže zadať makléra (p_owner).
create or replace function add_crm_task(p_title text, p_due date default null, p_note text default null,
                                        p_client uuid default null, p_mandate uuid default null, p_owner uuid default null)
  returns uuid language plpgsql security definer set search_path = public as
$$
declare t text := btrim(coalesce(p_title, '')); n text := nullif(btrim(coalesce(p_note, '')), ''); who uuid; nid uuid; c clients; m mandates;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  if t = '' then raise exception 'Napíšte úlohu'; end if;
  if char_length(t) > 200 then raise exception 'Úloha je príliš dlhá'; end if;
  if n is not null and char_length(n) > 1000 then raise exception 'Poznámka je príliš dlhá'; end if;
  if note_has_personal_number(t) or (n is not null and note_has_personal_number(n)) then
    raise exception 'Do úlohy nezadávajte rodné číslo ani číslo dokladu';
  end if;
  who := coalesce(p_owner, auth.uid());
  if who is distinct from auth.uid() and not coalesce(app_is_admin(), false) then raise exception 'Úlohu môžete pridať len sebe'; end if;
  if not exists (select 1 from staff where id = who and active and role in ('broker', 'admin')) then raise exception 'Vyberte makléra'; end if;
  if p_client is not null then
    select * into c from clients where id = p_client;
    if not found then raise exception 'Klient neexistuje'; end if;
    if not coalesce(app_is_admin(), false) and c.owner_id is distinct from who then raise exception 'Klient nie je váš'; end if;
  end if;
  if p_mandate is not null then
    select * into m from mandates where id = p_mandate;
    if not found then raise exception 'Nábor neexistuje'; end if;
    if not coalesce(app_is_admin(), false) and m.broker_id is distinct from who then raise exception 'Nábor nie je váš'; end if;
  end if;
  insert into crm_tasks (owner_id, created_by, title, note, due_date, client_id, mandate_id)
    values (who, auth.uid(), t, n, p_due, p_client, p_mandate) returning id into nid;
  perform audit('task.add', 'crm_tasks', nid::text, jsonb_build_object('owner', who));
  return nid;
end $$;
revoke all on function add_crm_task(text, date, text, uuid, uuid, uuid) from public, anon;
grant execute on function add_crm_task(text, date, text, uuid, uuid, uuid) to authenticated;

-- Splnenie alebo opätovné otvorenie úlohy (majiteľ alebo admin).
create or replace function set_crm_task_done(p_id uuid, p_done boolean) returns void
  language plpgsql security definer set search_path = public as
$$
declare t crm_tasks;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into t from crm_tasks where id = p_id for update;
  if not found then raise exception 'Úloha neexistuje'; end if;
  if not coalesce(app_is_admin(), false) and t.owner_id is distinct from auth.uid() then raise exception 'Úloha nie je vaša'; end if;
  update crm_tasks set done_at = case when p_done then now() else null end where id = p_id;
  perform audit(case when p_done then 'task.done' else 'task.reopen' end, 'crm_tasks', p_id::text, '{}'::jsonb);
end $$;
revoke all on function set_crm_task_done(uuid, boolean) from public, anon;
grant execute on function set_crm_task_done(uuid, boolean) to authenticated;

-- Zmazanie úlohy (majiteľ alebo admin).
create or replace function delete_crm_task(p_id uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare t crm_tasks;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into t from crm_tasks where id = p_id for update;
  if not found then raise exception 'Úloha neexistuje'; end if;
  if not coalesce(app_is_admin(), false) and t.owner_id is distinct from auth.uid() then raise exception 'Úloha nie je vaša'; end if;
  delete from crm_tasks where id = p_id;
  perform audit('task.delete', 'crm_tasks', p_id::text, '{}'::jsonb);
end $$;
revoke all on function delete_crm_task(uuid) from public, anon;
grant execute on function delete_crm_task(uuid) to authenticated;
