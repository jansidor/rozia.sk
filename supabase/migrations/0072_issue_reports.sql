-- Rozia CRM – 0072: tlačidlo „Nahlásiť problém“ (hlásenia od makléra pre adminov).
-- Nadväzuje na 0002 až 0071. Pridáva tabuľku issue_reports, funkcie report_issue a resolve_issue a druh upozornenia 'problem'.
-- Bezpečné spustiť opakovane. Hlásenie obsahuje len to, čo používateľ napísal, stránku a čas; nič iné sa neukladá automaticky.

create table if not exists issue_reports (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references staff (id) on delete cascade,
  page text not null check (page ~ '^/crm/[a-z0-9/_-]*$' and char_length(page) <= 300),
  message text not null check (char_length(message) between 5 and 2000),
  status text not null default 'novy' check (status in ('novy', 'vyriesene')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references staff (id) on delete set null
);
create index if not exists issue_reports_status_idx on issue_reports (status, created_at desc);
create index if not exists issue_reports_staff_idx on issue_reports (staff_id, created_at desc);
alter table issue_reports enable row level security;

drop policy if exists "issue reports read" on issue_reports;
create policy "issue reports read" on issue_reports for select to authenticated using (staff_id = auth.uid() or app_is_admin());
revoke all on issue_reports from anon, authenticated;
grant select on issue_reports to authenticated;
grant select on issue_reports to service_role;

alter table notifications drop constraint if exists notifications_kind_check;
alter table notifications add constraint notifications_kind_check
  check (kind in ('dopyt', 'krok', 'provizia', 'dobropis', 'faktura', 'pravnik', 'inzerat', 'zhoda', 'sprava', 'problem'));

-- Zápis hlásenia: ktorýkoľvek aktívny zamestnanec, najviac 10 za hodinu. Admini dostanú upozornenie (zvonček).
create or replace function report_issue(p_page text, p_message text) returns uuid
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); m text := btrim(coalesce(p_message, '')); pg text := coalesce(nullif(btrim(p_page), ''), '/crm/'); who text; new_id uuid;
begin
  if me is null or not exists (select 1 from staff where id = me and active) then raise exception 'Nemáte oprávnenie'; end if;
  if char_length(m) < 5 then raise exception 'Opíšte problém aspoň niekoľkými slovami'; end if;
  if char_length(m) > 2000 then raise exception 'Hlásenie je príliš dlhé'; end if;
  if pg !~ '^/crm/[a-z0-9/_-]*$' or char_length(pg) > 300 then pg := '/crm/'; end if;
  if (select count(*) from issue_reports where staff_id = me and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Za poslednú hodinu ste poslali priveľa hlásení';
  end if;
  insert into issue_reports (staff_id, page, message) values (me, pg, m) returning id into new_id;
  select full_name into who from staff where id = me;
  perform notify_staff(null, 'problem', 'Problém: ' || coalesce(who, 'používateľ') || ' (' || pg || ')', '/crm/hlasenia/');
  return new_id;
end $$;
revoke all on function report_issue(text, text) from public, anon, authenticated;
grant execute on function report_issue(text, text) to authenticated;

-- Označenie hlásenia ako vyriešeného (alebo späť): len admin.
create or replace function resolve_issue(p_id uuid, p_resolved boolean) returns void
  language plpgsql security definer set search_path = public as
$$
begin
  if not app_is_admin() then raise exception 'Nemáte oprávnenie'; end if;
  update issue_reports
     set status = case when p_resolved then 'vyriesene' else 'novy' end,
         resolved_at = case when p_resolved then now() else null end,
         resolved_by = case when p_resolved then auth.uid() else null end
   where id = p_id;
  if not found then raise exception 'Hlásenie neexistuje'; end if;
end $$;
revoke all on function resolve_issue(uuid, boolean) from public, anon, authenticated;
grant execute on function resolve_issue(uuid, boolean) to authenticated;
