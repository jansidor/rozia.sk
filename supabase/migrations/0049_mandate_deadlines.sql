-- Rozia CRM – 0049: termíny náboru (koniec rezervácie, koniec zmluvy o sprostredkovaní, kúpna zmluva) pre Kalendár.
-- Nadväzuje na 0002 až 0048. Pridáva tabuľku mandate_deadlines a dve funkcie. Bezpečné spustiť opakovane.
-- Termín vidí ten, kto vidí nábor (maklér náboru, admin). Zápis len cez funkcie. Termíny sa dopĺňajú aj automaticky
-- pri vygenerovaní rezervačnej dohody a zmluvy o sprostredkovaní (z dátumu, ktorý maklér zadal). Štítok sa kontroluje na rodné číslo.

create table if not exists mandate_deadlines (
  id uuid primary key default gen_random_uuid(),
  mandate_id uuid not null references mandates (id) on delete cascade,
  kind text not null check (kind in ('rezervacia', 'sprostredkovanie', 'kupna', 'ine')),
  due_date date not null,
  label text check (label is null or char_length(label) <= 100),
  created_by uuid references staff (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists mandate_deadlines_kind_uq on mandate_deadlines (mandate_id, kind) where kind <> 'ine';
create index if not exists mandate_deadlines_mandate_idx on mandate_deadlines (mandate_id, due_date);
create index if not exists mandate_deadlines_created_by_idx on mandate_deadlines (created_by) where created_by is not null;
alter table mandate_deadlines enable row level security;

drop policy if exists "deadlines read" on mandate_deadlines;
create policy "deadlines read" on mandate_deadlines for select to authenticated
  using (exists (select 1 from mandates m where m.id = mandate_id));
revoke insert, update, delete, truncate on mandate_deadlines from anon, authenticated;
revoke all on mandate_deadlines from anon;

-- Nastaví termín náboru. Pre druh rezervacia, sprostredkovanie a kupna je jeden termín na nábor (prepíše sa), druh ine ich môže byť viac.
-- p_date null zruší termín daného druhu (len pre druhy s jedným termínom).
create or replace function set_mandate_deadline(p_mandate uuid, p_kind text, p_date date, p_label text default null)
  returns void language plpgsql security definer set search_path = public as
$$
declare m mandates; v_role text := app_role(); lab text := nullif(btrim(coalesce(p_label, '')), '');
begin
  if coalesce(v_role, '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into m from mandates where id = p_mandate;
  if not found or m.anonymized_at is not null then raise exception 'Nábor neexistuje'; end if;
  if v_role = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
  if p_kind not in ('rezervacia', 'sprostredkovanie', 'kupna', 'ine') then raise exception 'Neplatný druh termínu'; end if;
  if lab is not null and (char_length(lab) > 100 or note_has_personal_number(lab)) then raise exception 'Neplatný popis termínu'; end if;
  if p_date is null then
    if p_kind = 'ine' then raise exception 'Zadajte dátum termínu'; end if;
    delete from mandate_deadlines where mandate_id = p_mandate and kind = p_kind;
    perform audit('deadline.clear', 'mandates', p_mandate::text, jsonb_build_object('kind', p_kind));
    return;
  end if;
  if p_date < current_date - 365 or p_date > current_date + 3650 then raise exception 'Neplatný dátum termínu'; end if;
  if p_kind = 'ine' then
    insert into mandate_deadlines (mandate_id, kind, due_date, label, created_by) values (p_mandate, p_kind, p_date, lab, auth.uid());
  else
    insert into mandate_deadlines (mandate_id, kind, due_date, label, created_by) values (p_mandate, p_kind, p_date, lab, auth.uid())
      on conflict (mandate_id, kind) where kind <> 'ine' do update set due_date = excluded.due_date, label = excluded.label;
  end if;
  perform audit('deadline.set', 'mandates', p_mandate::text, jsonb_build_object('kind', p_kind, 'date', p_date));
end $$;
revoke all on function set_mandate_deadline(uuid, text, date, text) from public, anon;
grant execute on function set_mandate_deadline(uuid, text, date, text) to authenticated;

-- Zmazanie termínu (maklér náboru alebo admin).
create or replace function delete_mandate_deadline(p_id uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare d mandate_deadlines; m mandates; v_role text := app_role();
begin
  if coalesce(v_role, '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into d from mandate_deadlines where id = p_id for update;
  if not found then raise exception 'Termín neexistuje'; end if;
  select * into m from mandates where id = d.mandate_id;
  if v_role = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
  delete from mandate_deadlines where id = p_id;
  perform audit('deadline.delete', 'mandates', d.mandate_id::text, jsonb_build_object('kind', d.kind));
end $$;
revoke all on function delete_mandate_deadline(uuid) from public, anon;
grant execute on function delete_mandate_deadline(uuid) to authenticated;
