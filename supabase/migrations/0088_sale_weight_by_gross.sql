-- Rozia CRM – 0088: počet predajov do kariérnej úrovne podľa hrubej odmeny, ako v starom CRM.
-- Nadväzuje na 0002 až 0087 (najmä 0065, 0067, 0068, 0075). Bezpečné spustiť opakovane. Nič nemaže.
-- Pravidlo starého CRM (overené na zálohe z 24. 12. 2026, riadky Provízia uzavretých obchodov):
--   hrubá odmena od 4 000 € = 1 predaj, od 2 000 € do 3 999,99 € = 0,5, pod 2 000 € = 0.
--   Spolupráca predaj nekráti (predtým v Rozii 0,5). Predaj bez zadanej hrubej provízie (record_commission) sa počíta ako 1.
-- Mení sa len výpočet počtu predajov (broker_deals_before, career_status, career_status_many). Zapísané provízie sa
-- nemenia, kým sa neprepočítajú (recalc_commissions pri ďalšom zápise). Na rozia-prod bolo k 26. 12. 2026 0 predaných náborov a 0 provízií.
-- Manuálne past_closed_cases ostávajú ako sú.

-- Váha jedného predaja podľa hrubej odmeny (null = odmena ešte nezadaná, počíta sa ako celý predaj).
create or replace function sale_weight(p_gross numeric) returns numeric
  language sql immutable set search_path = public as
$$ select case when p_gross is null then 1::numeric when p_gross >= 4000 then 1::numeric when p_gross >= 2000 then 0.5::numeric else 0::numeric end $$;
revoke all on function sale_weight(numeric) from public, anon, authenticated;

-- Súčet váh predaných náborov makléra, voliteľne len uzavretých pred dátumom a bez jedného náboru.
create or replace function broker_sales(p_broker uuid, p_before timestamptz, p_exclude uuid) returns numeric
  language sql stable security definer set search_path = public as
$$
  select coalesce(sum(sale_weight(dc.gross)), 0)
    from mandates m left join deal_commissions dc on dc.mandate_id = m.id
   where m.broker_id = p_broker and m.status = 'predany' and m.anonymized_at is null
     and (p_before is null or m.closed_at < p_before) and m.id is distinct from p_exclude
$$;
revoke all on function broker_sales(uuid, timestamptz, uuid) from public, anon, authenticated;

create or replace function broker_deals_before(p_broker uuid, p_before timestamptz, p_exclude uuid) returns numeric
  language sql stable set search_path = public as
$$
  select broker_sales(p_broker, p_before, p_exclude)
       + coalesce((select past_closed_cases from staff_profiles where staff_id = p_broker), 0)
$$;
revoke all on function broker_deals_before(uuid, timestamptz, uuid) from public, anon, authenticated;

create or replace function career_status(p_staff uuid)
  returns table (deals numeric, level_name text, level_min int, next_name text, next_min int, level_coef numeric, next_coef numeric)
  language plpgsql stable security definer set search_path = public as
$$
declare total numeric;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_staff is distinct from auth.uid() and not app_is_admin() then raise exception 'Nedostatočné oprávnenie'; end if;
  total := broker_sales(p_staff, null, null) + coalesce((select past_closed_cases from staff_profiles where staff_id = p_staff), 0);
  return query
  select total,
         (select l.name from career_levels l where l.min_deals <= total order by l.min_deals desc limit 1),
         (select l.min_deals from career_levels l where l.min_deals <= total order by l.min_deals desc limit 1),
         (select l.name from career_levels l where l.min_deals > total order by l.min_deals limit 1),
         (select l.min_deals from career_levels l where l.min_deals > total order by l.min_deals limit 1),
         (select l.coefficient from career_levels l where l.min_deals <= total order by l.min_deals desc limit 1),
         (select l.coefficient from career_levels l where l.min_deals > total order by l.min_deals limit 1);
end $$;
revoke all on function career_status(uuid) from public, anon, authenticated;
grant execute on function career_status(uuid) to authenticated;

create or replace function career_status_many(p_staff uuid[])
  returns table (staff_id uuid, deals numeric, level_name text, level_min int, next_name text, next_min int, level_coef numeric, next_coef numeric)
  language plpgsql stable security definer set search_path = public as
$$
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  if not app_is_admin() and exists (select 1 from unnest(coalesce(p_staff, '{}'::uuid[])) as x(id) where x.id is distinct from auth.uid()) then
    raise exception 'Nedostatočné oprávnenie';
  end if;
  return query
  with ids as (select distinct x.id from unnest(coalesce(p_staff, '{}'::uuid[])) as x(id)),
  tot as (
    select i.id as sid,
           broker_sales(i.id, null, null) + coalesce((select p.past_closed_cases from staff_profiles p where p.staff_id = i.id), 0) as total
      from ids i
  )
  select t.sid, t.total,
         (select l.name from career_levels l where l.min_deals <= t.total order by l.min_deals desc limit 1),
         (select l.min_deals from career_levels l where l.min_deals <= t.total order by l.min_deals desc limit 1),
         (select l.name from career_levels l where l.min_deals > t.total order by l.min_deals limit 1),
         (select l.min_deals from career_levels l where l.min_deals > t.total order by l.min_deals limit 1),
         (select l.coefficient from career_levels l where l.min_deals <= t.total order by l.min_deals desc limit 1),
         (select l.coefficient from career_levels l where l.min_deals > t.total order by l.min_deals limit 1)
    from tot t;
end $$;
revoke all on function career_status_many(uuid[]) from public, anon, authenticated;
grant execute on function career_status_many(uuid[]) to authenticated;
