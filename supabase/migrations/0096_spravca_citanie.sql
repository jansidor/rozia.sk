-- Rozia CRM – 0096: úzky prístup len na čítanie pre lokálneho správcu Rozie (program na počítači majiteľa).
-- Správca sa prihlási ako bežný účet (Supabase Auth, e-mail + heslo) a volá dve funkcie nižšie. Nevidí nič iné: žiadne tabuľky, klientov ani dokumenty.
-- Účet musí byť zapísaný v spravca_access (zapíše sa ručne po vytvorení účtu, nie touto migráciou). Bez zápisu funkcie vyhodia chybu.
-- Text hlásenia môže obsahovať mená klientov: v spravca_hlasenia sa priezviská klientov z tabuľky clients nahradia „[klient]“ (pomôcka, nie záruka: nezachytí preklep ani meno, ktoré v Rozii nie je klient).
-- Bezpečné spustiť opakovane.

create table if not exists spravca_access (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table spravca_access enable row level security;          -- bez politík: nikto cez API nič nevidí, zapisuje sa len ručne
revoke all on spravca_access from anon, authenticated;

create or replace function app_is_spravca() returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from spravca_access where user_id = auth.uid()) $$;
revoke all on function app_is_spravca() from public, anon;
grant execute on function app_is_spravca() to authenticated;

-- Nové hlásenia (status 'novy'), najviac 50, s maskovanými priezviskami klientov.
create or replace function spravca_hlasenia(p_limit integer default 20)
  returns table (id uuid, page text, message text, status text, created_at timestamptz, reporter text)
  language plpgsql stable security definer set search_path = public as
$$
declare rx text;
begin
  if not app_is_spravca() then raise exception 'Nemáte oprávnenie'; end if;
  select string_agg('\m' || regexp_replace(stem, '([][\\.^$*+?(){}|-])', '\\\1', 'g') || '[^[:space:][:punct:]]{0,4}(?![^[:space:][:punct:]])', '|')
    into rx
    from (select distinct lower(regexp_replace(w, '[aáyý]$', '')) as stem
            from (select (regexp_split_to_array(btrim(c.full_name), '\s+'))[array_length(regexp_split_to_array(btrim(c.full_name), '\s+'), 1)] as w from clients c) x
           where char_length(w) >= 5) y
   where char_length(stem) >= 4;
  return query
    select r.id, r.page,
           case when rx is null then r.message else regexp_replace(r.message, rx, '[klient]', 'gi') end,
           r.status, r.created_at, coalesce(s.full_name, 'Neznámy')
      from issue_reports r left join staff s on s.id = r.staff_id
     where r.status = 'novy'
     order by r.created_at desc
     limit least(greatest(coalesce(p_limit, 20), 1), 50);
end $$;
revoke all on function spravca_hlasenia(integer) from public, anon;
grant execute on function spravca_hlasenia(integer) to authenticated;

-- Nové pády (error_logs: cesta, krátka správa, počet výskytov). Neobsahujú osobné údaje.
create or replace function spravca_pady(p_limit integer default 20)
  returns table (id uuid, kind text, route text, message text, occurrences integer, first_seen timestamptz, last_seen timestamptz)
  language plpgsql stable security definer set search_path = public as
$$
begin
  if not app_is_spravca() then raise exception 'Nemáte oprávnenie'; end if;
  return query
    select e.id, e.kind, e.route, e.message, e.occurrences, e.first_seen, e.last_seen
      from error_logs e where e.status = 'novy' order by e.last_seen desc limit least(greatest(coalesce(p_limit, 20), 1), 50);
end $$;
revoke all on function spravca_pady(integer) from public, anon;
grant execute on function spravca_pady(integer) to authenticated;
