-- Rozia CRM – 0095: využitie úložiska (Supabase Free má 1 GB) a upozornenie adminom pri 70 %.
-- Číta sa len súčet veľkostí objektov v schéme storage (žiadne názvy, cesty ani obsah). Bezpečné spustiť opakovane.
-- Limit je konštanta 1 GiB; po prechode na platený plán ju treba zmeniť (limit_bytes nižšie).

-- Pre admina (Rozia zobrazí využitie) a pre servisnú rolu.
create or replace function storage_usage() returns table (used_bytes bigint, limit_bytes bigint)
  language plpgsql stable security definer set search_path = public as
$$
begin
  if not (app_is_admin() or coalesce(auth.role(), '') = 'service_role') then raise exception 'Nemáte oprávnenie'; end if;
  return query select coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint, 1073741824::bigint from storage.objects o;
end $$;
revoke all on function storage_usage() from public, anon;
grant execute on function storage_usage() to authenticated, service_role;

-- Denná údržba (servisný kľúč): od 70 % pošle adminom upozornenie, najviac raz za 7 dní. Vráti zaokrúhlené percentá.
create or replace function check_storage_usage() returns integer
  language plpgsql security definer set search_path = public as
$$
declare used bigint; pct integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Nemáte oprávnenie'; end if;
  select coalesce(sum((o.metadata ->> 'size')::bigint), 0) into used from storage.objects o;
  pct := round(used * 100.0 / 1073741824)::integer;
  if pct >= 70 and not exists (
    select 1 from notifications where kind = 'problem' and title like 'Úložisko Rozie%' and created_at > now() - interval '7 days'
  ) then
    perform notify_staff(null, 'problem', 'Úložisko Rozie je plné na ' || pct || ' % (limit 1 GB)', '/crm/hlasenia/');
  end if;
  return pct;
end $$;
revoke all on function check_storage_usage() from public, anon, authenticated;
grant execute on function check_storage_usage() to service_role;
