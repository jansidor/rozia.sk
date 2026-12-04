-- Rozia CRM – 0014: 7-krokový postup obchodu v detaile náboru (od náboru po uzavretie) a checklist dokladov ku krokom.
-- Nadväzuje na 0002 až 0013. Pridáva dva stĺpce do mandates, jednu tabuľku a dve funkcie. Nič nemaže ani nemení v údajoch.
-- Bezpečné spustiť opakovane.
--
-- Kroky (popis a položky checklistu sú v aplikácii, lib/crm/deal.ts):
--   1 Predaj – základné údaje, 2 Rezervačná zmluva, 3 Úhrada rezervácie, 4 Kúpna zmluva,
--   5 Kataster – vklad, 6 Odovzdanie a prepis energií, 7 Obchod uzavretý.
-- Krok aj checklist mení len vlastník náboru alebo admin, len cez funkcie (stĺpce stráži guard_mandate_columns z 0009).

-- ───────── 1. Aktuálny krok ─────────
alter table mandates add column if not exists deal_step smallint not null default 1;
alter table mandates add column if not exists deal_step_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'mandates_deal_step_range') then
    alter table mandates add constraint mandates_deal_step_range check (deal_step between 1 and 7);
  end if;
end $$;

-- ───────── 2. Checklist dokladov ─────────
create table if not exists deal_checks (
  mandate_id uuid not null references mandates (id) on delete cascade,
  item text not null check (item ~ '^[a-z0-9_]{1,40}$'),
  step smallint not null check (step between 1 and 7),
  done_by uuid references staff (id),
  done_at timestamptz not null default now(),
  primary key (mandate_id, item)
);
alter table deal_checks enable row level security;

drop policy if exists "deal checks read" on deal_checks;
create policy "deal checks read" on deal_checks for select to authenticated
  using (exists (select 1 from mandates m where m.id = mandate_id and (m.broker_id = auth.uid() or app_is_admin())));
revoke insert, update, delete on deal_checks from anon, authenticated;

-- ───────── 3. Funkcie ─────────
-- Maklér posúva krok len o jeden dopredu alebo dozadu (Predchádzajúci / Ďalší krok); admin smie nastaviť ľubovoľný.
create or replace function set_deal_step(p_mandate uuid, p_step int) returns void
  language plpgsql security definer set search_path = public as
$$
declare m mandates; checked int;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_step is null or p_step < 1 or p_step > 7 then raise exception 'Neplatný krok obchodu'; end if;
  select * into m from mandates where id = p_mandate for update;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if app_role() = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
  if m.status <> 'aktivny' then raise exception 'Nábor nie je aktívny'; end if;
  if m.deal_step = p_step then return; end if;
  if app_role() = 'broker' and abs(p_step - m.deal_step) <> 1 then raise exception 'Krok sa mení len o jeden'; end if;
  select count(*) into checked from deal_checks where mandate_id = p_mandate and step = m.deal_step;
  update mandates set deal_step = p_step, deal_step_at = now(), updated_at = now() where id = p_mandate;
  perform audit('deal.step', 'mandates', p_mandate::text,
    jsonb_build_object('from', m.deal_step, 'to', p_step, 'checked_in_from_step', checked));
end $$;
revoke all on function set_deal_step(uuid, int) from public, anon;
grant execute on function set_deal_step(uuid, int) to authenticated;

create or replace function set_deal_check(p_mandate uuid, p_step int, p_item text, p_done boolean) returns void
  language plpgsql security definer set search_path = public as
$$
declare m mandates;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_step is null or p_step < 1 or p_step > 7 then raise exception 'Neplatný krok obchodu'; end if;
  if p_item is null or p_item !~ '^[a-z0-9_]{1,40}$' then raise exception 'Neplatná položka'; end if;
  select * into m from mandates where id = p_mandate;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if app_role() = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
  if m.status <> 'aktivny' then raise exception 'Nábor nie je aktívny'; end if;
  if coalesce(p_done, false) then
    insert into deal_checks (mandate_id, item, step, done_by) values (p_mandate, p_item, p_step, auth.uid())
    on conflict (mandate_id, item) do nothing;
  else
    delete from deal_checks where mandate_id = p_mandate and item = p_item;
  end if;
  perform audit('deal.check', 'mandates', p_mandate::text, jsonb_build_object('step', p_step, 'item', p_item, 'done', coalesce(p_done, false)));
end $$;
revoke all on function set_deal_check(uuid, int, text, boolean) from public, anon;
grant execute on function set_deal_check(uuid, int, text, boolean) to authenticated;
