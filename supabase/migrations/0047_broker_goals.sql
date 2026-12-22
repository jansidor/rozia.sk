-- Rozia CRM – 0047: ciele makléra na štvrťrok (stránka Výkon).
-- Nadväzuje na 0002 až 0046. Pridáva tabuľku broker_goals a funkciu set_broker_goal. Bezpečné spustiť opakovane.
-- Cieľ je výplata makléra (€) a počet uzavretých obchodov za kalendárny štvrťrok. Maklér vidí a nastavuje svoj cieľ, admin všetky.
-- Zápis len cez funkciu. Plnenie sa počíta v aplikácii z provízií a náborov (rovnako ako Výkon).

create table if not exists broker_goals (
  id uuid primary key default gen_random_uuid(),
  broker_id uuid not null references staff (id) on delete cascade,
  period_start date not null check (extract(day from period_start) = 1 and extract(month from period_start) in (1, 4, 7, 10)),
  target_payout numeric(12, 2) check (target_payout is null or target_payout > 0),
  target_deals integer check (target_deals is null or target_deals > 0),
  updated_at timestamptz not null default now(),
  unique (broker_id, period_start),
  check (target_payout is not null or target_deals is not null)
);
alter table broker_goals enable row level security;

drop policy if exists "goals read" on broker_goals;
create policy "goals read" on broker_goals for select to authenticated
  using (broker_id = (select auth.uid()) or coalesce((select app_is_admin()), false));
revoke insert, update, delete, truncate on broker_goals from anon, authenticated;
revoke all on broker_goals from anon;

-- Nastavenie cieľa na štvrťrok (p_period = prvý deň štvrťroka). Obe hodnoty prázdne = cieľ sa zruší.
-- Maklér nastavuje len svoj, admin môže zadať makléra (p_broker).
create or replace function set_broker_goal(p_period date, p_payout numeric, p_deals integer, p_broker uuid default null)
  returns void language plpgsql security definer set search_path = public as
$$
declare who uuid := coalesce(p_broker, auth.uid());
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  if who is distinct from auth.uid() and not coalesce(app_is_admin(), false) then raise exception 'Cieľ môžete nastaviť len sebe'; end if;
  if not exists (select 1 from staff where id = who and active and role in ('broker', 'admin')) then raise exception 'Vyberte makléra'; end if;
  if p_period is null or extract(day from p_period) <> 1 or extract(month from p_period) not in (1, 4, 7, 10) then raise exception 'Neplatné obdobie cieľa'; end if;
  if (p_payout is not null and (p_payout <= 0 or p_payout > 100000000)) or (p_deals is not null and (p_deals <= 0 or p_deals > 10000)) then raise exception 'Cieľ musí byť kladné číslo'; end if;
  if p_payout is null and p_deals is null then
    delete from broker_goals where broker_id = who and period_start = p_period;
    perform audit('goal.clear', 'broker_goals', who::text, jsonb_build_object('period', p_period));
    return;
  end if;
  insert into broker_goals (broker_id, period_start, target_payout, target_deals)
    values (who, p_period, p_payout, p_deals)
    on conflict (broker_id, period_start) do update set target_payout = excluded.target_payout, target_deals = excluded.target_deals, updated_at = now();
  perform audit('goal.set', 'broker_goals', who::text, jsonb_build_object('period', p_period));
end $$;
revoke all on function set_broker_goal(date, numeric, integer, uuid) from public, anon;
grant execute on function set_broker_goal(date, numeric, integer, uuid) to authenticated;
