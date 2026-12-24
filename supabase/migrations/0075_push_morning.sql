-- Rozia CRM – 0075: ranný prehľad do telefónu (tretí druh upozornenia vedľa „dopyt“ a „zhoda“).
-- Nadväzuje na 0054. Pridáva stĺpec on_morning (predvolene zapnuté, maklér si ho vypne v Účte) a rozširuje set_push_kinds.
-- Bezpečné spustiť opakovane. Text upozornenia neobsahuje osobné údaje, len počty (rieši aplikácia).

alter table push_subscriptions add column if not exists on_morning boolean not null default true;

-- Nová verzia so štvrtým parametrom (null = nemeniť). Stará trojparametrová sa zruší, aby volanie nebolo nejednoznačné.
drop function if exists set_push_kinds(text, boolean, boolean);
create or replace function set_push_kinds(p_endpoint text, p_lead boolean, p_match boolean, p_morning boolean default null) returns void
  language plpgsql security definer set search_path = public as
$$
begin
  update push_subscriptions
     set on_lead = coalesce(p_lead, false),
         on_match = coalesce(p_match, false),
         on_morning = coalesce(p_morning, on_morning)
   where endpoint = p_endpoint and staff_id = auth.uid();
end $$;
revoke all on function set_push_kinds(text, boolean, boolean, boolean) from public, anon;
grant execute on function set_push_kinds(text, boolean, boolean, boolean) to authenticated;
