-- Rozia CRM – 0080: automatický záznam pádov (stránka spadla, server vrátil chybu) pre adminov.
-- Nadväzuje na 0072 (issue_reports, „Nahlásiť problém“). Rovnaké chyby sa zlučujú (jeden riadok, počet výskytov).
-- Neukladá sa nič o klientoch ani o používateľovi: len druh, zovšeobecnená cesta (bez id a parametrov), krátky očistený text chyby, digest a čas.
-- Čítať smie len admin. Zápis idú len funkcie nižšie. Bezpečné spustiť opakovane.

create table if not exists error_logs (
  id uuid primary key default gen_random_uuid(),
  fingerprint text not null unique,
  kind text not null check (kind in ('server', 'prehliadac')),
  route text not null check (route ~ '^/[A-Za-z0-9/_\[\]().-]*$' and char_length(route) <= 200),
  message text not null check (char_length(message) <= 300),
  digest text check (digest is null or char_length(digest) <= 40),
  occurrences integer not null default 1,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  status text not null default 'novy' check (status in ('novy', 'vyriesene')),
  resolved_at timestamptz,
  resolved_by uuid references staff (id) on delete set null
);
create index if not exists error_logs_status_idx on error_logs (status, last_seen desc);
alter table error_logs enable row level security;

drop policy if exists "error logs read" on error_logs;
create policy "error logs read" on error_logs for select to authenticated using (app_is_admin());
revoke all on error_logs from anon, authenticated;
grant select on error_logs to authenticated;
grant select on error_logs to service_role;

-- Spoločné jadro: zlúči rovnakú chybu, nová chyba pošle adminom jedno upozornenie (zvonček). Najviac 500 riadkov, staré (90 dní) sa mažú.
create or replace function log_error_core(p_kind text, p_route text, p_message text, p_digest text) returns void
  language plpgsql security definer set search_path = public as
$$
declare
  k text := case when p_kind = 'prehliadac' then 'prehliadac' else 'server' end;
  r text := coalesce(nullif(btrim(p_route), ''), '/');
  m text := left(btrim(coalesce(p_message, '')), 300);
  d text := nullif(left(btrim(coalesce(p_digest, '')), 40), '');
  fp text;
begin
  if r !~ '^/[A-Za-z0-9/_\[\]().-]*$' or char_length(r) > 200 then r := '/'; end if;
  fp := md5(k || '|' || r || '|' || m);
  update error_logs
     set occurrences = occurrences + 1, last_seen = now(), digest = coalesce(d, digest),
         status = case when status = 'vyriesene' then 'novy' else status end,
         resolved_at = case when status = 'vyriesene' then null else resolved_at end,
         resolved_by = case when status = 'vyriesene' then null else resolved_by end
   where fingerprint = fp;
  if found then return; end if;
  delete from error_logs where last_seen < now() - interval '90 days';
  if (select count(*) from error_logs) >= 500 then return; end if;
  insert into error_logs (fingerprint, kind, route, message, digest) values (fp, k, r, m, d) on conflict (fingerprint) do nothing;
  perform notify_staff(null, 'problem', 'Pád Rozie: ' || r, '/crm/hlasenia/');
end $$;
revoke all on function log_error_core(text, text, text, text) from public, anon, authenticated;

-- Zápis zo servera (instrumentation.ts, servisný kľúč).
create or replace function log_error_system(p_kind text, p_route text, p_message text, p_digest text) returns void
  language plpgsql security definer set search_path = public as
$$
begin
  perform log_error_core(p_kind, p_route, p_message, p_digest);
end $$;
revoke all on function log_error_system(text, text, text, text) from public, anon, authenticated;
grant execute on function log_error_system(text, text, text, text) to service_role;

-- Zápis z prehliadača prihláseného zamestnanca (chyba pri vykresľovaní). Osoba sa neukladá, preto je limit celkový:
-- najviac 200 zápisov za hodinu (chráni pred zaplavením tabuľky).
create table if not exists error_log_throttle (bucket timestamptz primary key, n integer not null default 0);
alter table error_log_throttle enable row level security;
revoke all on error_log_throttle from anon, authenticated;

create or replace function log_error(p_route text, p_message text, p_digest text) returns void
  language plpgsql security definer set search_path = public as
$$
declare b timestamptz := date_trunc('hour', now()); c integer;
begin
  if auth.uid() is null or not exists (select 1 from staff where id = auth.uid() and active) then raise exception 'Nemáte oprávnenie'; end if;
  insert into error_log_throttle (bucket, n) values (b, 1) on conflict (bucket) do update set n = error_log_throttle.n + 1 returning n into c;
  delete from error_log_throttle where bucket < now() - interval '1 day';
  if c > 200 then return; end if;
  perform log_error_core('prehliadac', p_route, p_message, p_digest);
end $$;
revoke all on function log_error(text, text, text) from public, anon, authenticated;
grant execute on function log_error(text, text, text) to authenticated;

-- Označenie pádu ako vyriešeného (alebo späť): len admin.
create or replace function resolve_error(p_id uuid, p_resolved boolean) returns void
  language plpgsql security definer set search_path = public as
$$
begin
  if not app_is_admin() then raise exception 'Nemáte oprávnenie'; end if;
  update error_logs
     set status = case when p_resolved then 'vyriesene' else 'novy' end,
         resolved_at = case when p_resolved then now() else null end,
         resolved_by = case when p_resolved then auth.uid() else null end
   where id = p_id;
  if not found then raise exception 'Záznam neexistuje'; end if;
end $$;
revoke all on function resolve_error(uuid, boolean) from public, anon, authenticated;
grant execute on function resolve_error(uuid, boolean) to authenticated;
