-- Hromadný kariérny stav: jeden dotaz namiesto jedného career_status na každého zamestnanca (stránka Používatelia).
-- Oprávnenia a výpočet sú rovnaké ako pri career_status(uuid): roly broker a admin, cudzie id len admin.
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
           coalesce((select sum(case when m.cooperation then 0.5 else 1 end) from mandates m where m.broker_id = i.id and m.status = 'predany' and m.anonymized_at is null), 0)
         + coalesce((select p.past_closed_cases from staff_profiles p where p.staff_id = i.id), 0) as total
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
