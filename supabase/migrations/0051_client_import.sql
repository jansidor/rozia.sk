-- 0051: import klientov z CSV s kontrolou duplicít.
-- Maklér vidí len svojich klientov (RLS), ale duplicitu treba hľadať v celej kancelárii. Preto kontrolu robia funkcie
-- security definer, ktoré o cudzom klientovi prezradia len to, že kontakt už existuje: nikdy meno, majiteľa ani údaje.
begin;

create or replace function norm_email(p text) returns text language sql immutable as
$$ select case when position('@' in btrim(coalesce(p, ''))) > 1 then lower(btrim(p)) end $$;

-- Telefón: len číslice, bez predvoľby 00/421 a úvodnej 0; platné je aspoň 7 číslic.
create or replace function norm_phone(p text) returns text language sql immutable as
$$ select case when length(d) >= 7 then d end
   from (select regexp_replace(regexp_replace(regexp_replace(regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g'),
         '^00', ''), '^421', ''), '^0', '') as d) s $$;

create index if not exists clients_norm_email on clients (norm_email(email)) where anonymized_at is null;
create index if not exists clients_norm_phone on clients (norm_phone(phone)) where anonymized_at is null;

-- Zaradí riadky: new | own (klient už je váš, vráti sa id) | other (kontakt má iný maklér, bez údajov)
-- | file (duplicita v tom istom súbore) | invalid (chýba meno alebo e-mail aj telefón).
create or replace function classify_client_rows(p_rows jsonb)
  returns table (idx int, status text, client_id uuid, full_name text, phone text, email text, address text)
  language plpgsql security definer set search_path = public as
$$
declare
  r jsonb; i int := 0; n text; ph text; em text; ad text; ne text; np text;
  seen_e text[] := '{}'; seen_p text[] := '{}';
  c clients; st text; cid uuid;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'Súbor neobsahuje žiadnych klientov'; end if;
  if jsonb_array_length(p_rows) > 500 then raise exception 'Naraz sa dá importovať najviac 500 klientov'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1; cid := null;
    n := left(btrim(coalesce(r ->> 'full_name', '')), 200);
    ph := nullif(left(btrim(coalesce(r ->> 'phone', '')), 40), '');
    em := nullif(left(btrim(coalesce(r ->> 'email', '')), 254), '');
    ad := nullif(left(btrim(coalesce(r ->> 'address', '')), 300), '');
    ne := norm_email(em); np := norm_phone(ph);
    if n = '' or (ne is null and np is null) then st := 'invalid';
    elsif (ne is not null and ne = any (seen_e)) or (np is not null and np = any (seen_p)) then st := 'file';
    else
      select * into c from clients k
        where k.anonymized_at is null and ((ne is not null and norm_email(k.email) = ne) or (np is not null and norm_phone(k.phone) = np))
        order by (k.owner_id = auth.uid()) desc nulls last, k.created_at limit 1;
      if not found then st := 'new';
      elsif c.owner_id = auth.uid() or app_is_admin() then st := 'own'; cid := c.id;
      else st := 'other';
      end if;
    end if;
    if st <> 'invalid' then
      if ne is not null then seen_e := seen_e || ne; end if;
      if np is not null then seen_p := seen_p || np; end if;
    end if;
    idx := i; status := st; client_id := cid; full_name := n; phone := ph; email := em; address := ad;
    return next;
  end loop;
end $$;
revoke all on function classify_client_rows(jsonb) from public, anon, authenticated;

-- Náhľad: nič sa nezapisuje. Pri cudzom klientovi sa nevracia id ani žiadny údaj.
create or replace function preview_client_import(p_rows jsonb) returns jsonb
  language sql security definer set search_path = public as
$$ select coalesce(jsonb_agg(jsonb_build_object('idx', idx, 'status', status, 'client_id', client_id) order by idx), '[]'::jsonb)
   from classify_client_rows(p_rows) $$;
revoke all on function preview_client_import(jsonb) from public, anon;
grant execute on function preview_client_import(jsonb) to authenticated;

-- Import: vloží len nových klientov (kontrola sa zopakuje v databáze, nedá sa obísť upraveným náhľadom).
create or replace function import_clients(p_rows jsonb) returns jsonb
  language plpgsql security definer set search_path = public as
$$
declare
  batch uuid := gen_random_uuid(); br uuid; res jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('client_import'));
  select branch_id into br from staff where id = auth.uid();
  with c as (select * from classify_client_rows(p_rows)),
  ins as (
    insert into clients (owner_id, branch_id, full_name, phone, email, address, source, import_batch_id)
      select auth.uid(), br, c.full_name, c.phone, c.email, c.address, 'csv-import', batch from c where c.status = 'new' order by c.idx
      returning 1)
  select jsonb_build_object(
    'imported', (select count(*) from ins), 'own', count(*) filter (where status = 'own'),
    'other', count(*) filter (where status = 'other'), 'file', count(*) filter (where status = 'file'),
    'invalid', count(*) filter (where status = 'invalid')) into res from c;
  perform audit('clients.import', 'clients', batch::text, res);
  return res;
end $$;
revoke all on function import_clients(jsonb) from public, anon;
grant execute on function import_clients(jsonb) to authenticated;

commit;
