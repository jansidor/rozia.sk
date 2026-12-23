-- Rozia CRM – 0067: Prehľad podľa starého CRM (karta pozície, počet nehnuteľností).
-- Nadväzuje na 0002 až 0066. Nič nemaže, údaje ostávajú. Bezpečné spustiť opakovane.
-- Koeficient úrovne je len na zobrazenie (napr. 0.4 → 0.45 ako v starom CRM). Províziu a pásma 60/70 % (0018) nemení.

alter table career_levels add column if not exists coefficient numeric(4, 3) check (coefficient is null or (coefficient > 0 and coefficient <= 1));

-- Úroveň s koeficientom: nová verzia funkcie nahrádza starú (3 parametre).
drop function if exists save_career_level(uuid, text, int);
create or replace function save_career_level(p_id uuid, p_name text, p_min int, p_coef numeric default null) returns uuid
  language plpgsql security definer set search_path = public as
$$
declare n text := btrim(coalesce(p_name, '')); new_id uuid := p_id;
begin
  if not app_is_admin() then raise exception 'Nedostatočné oprávnenie'; end if;
  if char_length(n) < 2 or char_length(n) > 60 then raise exception 'Názov úrovne má mať 2 až 60 znakov'; end if;
  if p_min is null or p_min < 0 or p_min > 100000 then raise exception 'Neplatná hranica úrovne'; end if;
  if p_coef is not null and (p_coef <= 0 or p_coef > 1) then raise exception 'Koeficient má byť väčší ako 0 a najviac 1'; end if;
  if exists (select 1 from career_levels where lower(name) = lower(n) and id is distinct from p_id) then raise exception 'Úroveň s týmto názvom už existuje'; end if;
  if exists (select 1 from career_levels where min_deals = p_min and id is distinct from p_id) then raise exception 'Úroveň s touto hranicou už existuje'; end if;
  if p_id is null then
    insert into career_levels (name, min_deals, coefficient) values (n, p_min, p_coef) returning id into new_id;
  else
    update career_levels set name = n, min_deals = p_min, coefficient = p_coef where id = p_id;
    if not found then raise exception 'Úroveň neexistuje'; end if;
  end if;
  perform audit('career.level_saved', 'career_levels', new_id::text, jsonb_build_object('name', n, 'min', p_min, 'coef', p_coef));
  return new_id;
end $$;
revoke all on function save_career_level(uuid, text, int, numeric) from public, anon, authenticated;
grant execute on function save_career_level(uuid, text, int, numeric) to authenticated;

-- Kariérny stav aj s koeficientmi (zmenil sa návratový typ, preto drop).
drop function if exists career_status(uuid);
create or replace function career_status(p_staff uuid)
  returns table (deals numeric, level_name text, level_min int, next_name text, next_min int, level_coef numeric, next_coef numeric)
  language plpgsql stable security definer set search_path = public as
$$
declare total numeric;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_staff is distinct from auth.uid() and not app_is_admin() then raise exception 'Nedostatočné oprávnenie'; end if;
  -- Predaj so spoluprácou makléra s iným maklérom (mandates.cooperation) sa počíta ako 0,5 obchodu, ostatné ako 1.
  total := coalesce((select sum(case when cooperation then 0.5 else 1 end) from mandates where broker_id = p_staff and status = 'predany' and anonymized_at is null), 0)
         + coalesce((select past_closed_cases from staff_profiles where staff_id = p_staff), 0);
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

-- Celkový počet aktívnych náborov v kancelárii: len číslo, maklér nevidí cudzie nábory.
create or replace function office_active_mandates() returns int
  language plpgsql stable security definer set search_path = public as
$$
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  return (select count(*) from mandates where status = 'aktivny' and anonymized_at is null)::int;
end $$;
revoke all on function office_active_mandates() from public, anon, authenticated;
grant execute on function office_active_mandates() to authenticated;

-- Rebríček maklérov na Prehľade (karta so záložkami Nabraté / Predané / Netto / Brutto / Očakávané provízie).
-- Poradie počíta databáza nad všetkými maklérmi a adminmi s aktivitou v období; maklér dostane späť LEN svoj riadok (cudzie sumy mu nepríjdu ani v odpovedi),
-- admin všetky riadky (rovnako ako stránka Výkon). Financie a právnik nič.
-- Nabraté = nábory vytvorené v období; Predané = nábory v stave predaný s uzavretím v období; Netto/Brutto = zaúčtované provízie (deal_commissions) s uzavretím v období
-- (netto = podiel makléra, brutto = hrubá provízia kancelárie); Očakávané = cena × provízia % aktívnych náborov (len tam, kde sú oba údaje);
-- Ratio = predané / nabraté (0 až 1); Spolupráce = nábory vytvorené v období so zapnutou spoluprácou (mandates.cooperation).
create or replace function broker_ranking(p_metric text, p_days int default 90)
  returns table (pos int, staff_id uuid, full_name text, photo_path text, acquired int, sold int, net numeric, gross numeric, expected numeric, ratio numeric, collabs int)
  language plpgsql stable security definer set search_path = public as
$$
declare d int := least(greatest(coalesce(p_days, 90), 1), 800); since timestamptz := now() - make_interval(days => d); m text := coalesce(p_metric, 'nabrate');
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  if m not in ('nabrate', 'predane', 'netto', 'brutto', 'ocakavane') then raise exception 'Neplatný údaj rebríčka'; end if;
  return query
  with base as (
    select s.id as sid, s.full_name as nm, p.photo_path as ph,
      (select count(*) from mandates x where x.broker_id = s.id and x.created_at >= since and x.anonymized_at is null)::int as acq,
      (select count(*) from mandates x where x.broker_id = s.id and x.status = 'predany' and x.closed_at >= since and x.anonymized_at is null)::int as sld,
      coalesce((select sum(c.broker_amount) from deal_commissions c where c.broker_id = s.id and c.closed_at >= since), 0) as nt,
      coalesce((select sum(c.gross) from deal_commissions c where c.broker_id = s.id and c.closed_at >= since), 0) as gr,
      coalesce((select sum(x.asking_price * x.commission_pct / 100) from mandates x where x.broker_id = s.id and x.status = 'aktivny' and x.anonymized_at is null and x.asking_price is not null and x.commission_pct is not null), 0) as ex,
      (select count(*) from mandates x where x.broker_id = s.id and x.cooperation and x.created_at >= since and x.anonymized_at is null)::int as col
    from staff s left join staff_profiles p on p.staff_id = s.id
    where s.active and s.role in ('broker', 'admin')
  ), act as (
    select * from base where acq > 0 or sld > 0 or nt > 0 or gr > 0 or ex > 0 or col > 0 or sid = auth.uid()
  ), ranked as (
    select a.*, rank() over (order by case m when 'nabrate' then a.acq::numeric when 'predane' then a.sld::numeric when 'netto' then a.nt when 'brutto' then a.gr else a.ex end desc) as rk
      from act a
  )
  select r.rk::int, r.sid, r.nm, r.ph, r.acq, r.sld, round(r.nt, 2), round(r.gr, 2), round(r.ex, 2),
         case when r.acq > 0 then least(round(r.sld::numeric / r.acq, 4), 1) else 0 end, r.col
    from ranked r
   where app_is_admin() or r.sid = auth.uid()
   order by r.rk, r.nm;
end $$;
revoke all on function broker_ranking(text, int) from public, anon, authenticated;
grant execute on function broker_ranking(text, int) to authenticated;
