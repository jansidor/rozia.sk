-- Rozia CRM – 0013: interaktívne pracovné listy k náboru a päť typov nehnuteľnosti pri novom nábore.
-- Nadväzuje na 0002 až 0012. Pridáva tabuľku a funkcie, funkcie z 0012 nahrádza (create or replace) s rovnakými parametrami.
-- Nič nemaže ani nemení v existujúcich údajoch. Bezpečné spustiť opakovane.
--
-- Typy: byt, dom (vila, chata), pozemok, komerčný priestor, stavba. Hodnoty sedia s pravidlami v seed/document_rules_default.sql
-- (pracovny-list-komercny-priestor má ["komercnypriestor","komercnepriestory"], pracovny-list-stavba ["stavba","stavby"]).
-- Pracovný list = jeden JSON k náboru a druhu listu; tvar polí je v aplikácii (lib/crm/worksheets.ts), databáza stráži prístup a veľkosť.

-- ───────── 1. Päť typov ─────────
create or replace function manual_property_type(t text) returns text language sql immutable as
$$ select case norm_property_type(t)
     when 'byty' then 'byty' when 'domy' then 'domy' when 'chaty' then 'domy' when 'pozemky' then 'pozemky'
     when 'komercnypriestor' then 'komercnepriestory' when 'komercnepriestory' then 'komercnepriestory'
     when 'stavba' then 'stavby' when 'stavby' then 'stavby' end $$;
revoke all on function manual_property_type(text) from public, anon, authenticated;

create or replace function property_type_title(t text) returns text language sql immutable as
$$ select case t when 'byty' then 'Byt' when 'domy' then 'Dom' when 'pozemky' then 'Pozemok'
     when 'komercnepriestory' then 'Komerčný priestor' when 'stavby' then 'Stavba' else 'Nehnuteľnosť' end $$;
revoke all on function property_type_title(text) from public, anon, authenticated;

create or replace function create_mandate_manual(
  p_property_type text, p_transaction text, p_full_name text,
  p_phone text default null, p_email text default null, p_address text default null
) returns uuid
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); my_branch uuid; ptype text; c_id uuid; m_id uuid; nm text; ph text; em text; adr text; ttl text;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nábor môže vytvoriť len maklér'; end if;
  ptype := manual_property_type(p_property_type);
  if ptype is null then raise exception 'Vyberte typ nehnuteľnosti'; end if;
  if p_transaction is null or p_transaction not in ('predaj', 'prenajom') then raise exception 'Vyberte predaj alebo prenájom'; end if;
  nm := btrim(coalesce(p_full_name, ''));
  if length(nm) = 0 or length(nm) > 120 then raise exception 'Uveďte meno a priezvisko'; end if;
  ph := nullif(btrim(coalesce(p_phone, '')), '');
  em := nullif(lower(btrim(coalesce(p_email, ''))), '');
  adr := nullif(btrim(coalesce(p_address, '')), '');
  if (ph is not null and length(ph) > 40) or (em is not null and (length(em) > 200 or em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')) or (adr is not null and length(adr) > 300) then
    raise exception 'Skontrolujte telefón, e-mail a adresu';
  end if;

  my_branch := app_branch();

  select c.id into c_id from clients c
   where c.owner_id = me
     and ((ph is not null and norm_phone(ph) is not null and norm_phone(c.phone) = norm_phone(ph))
       or (em is not null and lower(c.email) = em))
   order by c.created_at desc limit 1;
  if c_id is null then
    insert into clients (owner_id, branch_id, full_name, phone, email, source)
    values (me, my_branch, nm, ph, em, 'manual')
    returning id into c_id;
  end if;

  ttl := concat_ws(', ', property_type_title(ptype), adr);
  insert into mandates (client_id, broker_id, branch_id, title, transaction, property_type, address)
  values (c_id, me, my_branch, ttl, p_transaction, ptype, adr)
  returning id into m_id;

  perform audit('mandate.created', 'mandates', m_id::text,
    jsonb_build_object('manual', true, 'property_type', ptype, 'transaction', p_transaction, 'by', me));
  return m_id;
end $$;
revoke all on function create_mandate_manual(text, text, text, text, text, text) from public, anon;
grant execute on function create_mandate_manual(text, text, text, text, text, text) to authenticated;

create or replace function set_mandate_type(p_mandate uuid, p_property_type text, p_transaction text) returns void
  language plpgsql security definer set search_path = public as
$$
declare m mandates; ptype text;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into m from mandates where id = p_mandate for update;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if app_role() = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
  if m.status <> 'aktivny' then raise exception 'Nábor nie je aktívny'; end if;
  ptype := manual_property_type(p_property_type);
  if ptype is null then raise exception 'Vyberte typ nehnuteľnosti'; end if;
  if p_transaction is null or p_transaction not in ('predaj', 'prenajom') then raise exception 'Vyberte predaj alebo prenájom'; end if;
  if norm_property_type(m.property_type) is not distinct from ptype and m.transaction = p_transaction then return; end if;
  update mandates set property_type = ptype, transaction = p_transaction, updated_at = now() where id = p_mandate;
  perform audit('mandate.type_changed', 'mandates', p_mandate::text,
    jsonb_build_object('from', jsonb_build_object('property_type', m.property_type, 'transaction', m.transaction),
                       'to', jsonb_build_object('property_type', ptype, 'transaction', p_transaction)));
end $$;
revoke all on function set_mandate_type(uuid, text, text) from public, anon;
grant execute on function set_mandate_type(uuid, text, text) to authenticated;

-- ───────── 2. Pracovné listy ─────────
-- Jeden list na nábor a druh. Pri zmene typu náboru sa starý list nezmaže (pri návrate na pôvodný typ sa znova ukáže).
create table if not exists mandate_worksheets (
  mandate_id uuid not null references mandates (id) on delete cascade,
  kind text not null check (kind in ('byty', 'domy', 'pozemky', 'komercnepriestory', 'stavby')),
  data jsonb not null default '{}' check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 32768),
  updated_by uuid references staff (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (mandate_id, kind)
);
alter table mandate_worksheets enable row level security;

-- Čítať: maklér svoj nábor, admin všetko. Financie nie (je to pracovný podklad makléra). Zápis len cez save_worksheet().
drop policy if exists "worksheets read" on mandate_worksheets;
create policy "worksheets read" on mandate_worksheets for select to authenticated
  using (exists (select 1 from mandates m where m.id = mandate_id and (m.broker_id = auth.uid() or app_is_admin())));
revoke insert, update, delete on mandate_worksheets from anon, authenticated;

create or replace function save_worksheet(p_mandate uuid, p_kind text, p_data jsonb) returns timestamptz
  language plpgsql security definer set search_path = public as
$$
declare m mandates; ts timestamptz := now();
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into m from mandates where id = p_mandate;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if app_role() = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
  if m.status <> 'aktivny' then raise exception 'Nábor nie je aktívny'; end if;
  if p_kind is null or p_kind not in ('byty', 'domy', 'pozemky', 'komercnepriestory', 'stavby') then raise exception 'Vyberte typ nehnuteľnosti'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or pg_column_size(p_data) > 32768 then raise exception 'Pracovný list je príliš veľký'; end if;
  insert into mandate_worksheets (mandate_id, kind, data, updated_by, updated_at)
  values (p_mandate, p_kind, p_data, auth.uid(), ts)
  on conflict (mandate_id, kind) do update set data = excluded.data, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  perform audit('worksheet.saved', 'mandates', p_mandate::text, jsonb_build_object('kind', p_kind));
  return ts;
end $$;
revoke all on function save_worksheet(uuid, text, jsonb) from public, anon;
grant execute on function save_worksheet(uuid, text, jsonb) to authenticated;

-- ───────── 3. Anonymizácia ─────────
-- Keď sa nábor anonymizuje (0005, po 24 mesiacoch v archíve), zmažú sa aj jeho pracovné listy (obsahujú popis nehnuteľnosti).
create or replace function wipe_worksheets_on_anonymize() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if new.anonymized_at is not null and old.anonymized_at is null then
    delete from mandate_worksheets where mandate_id = new.id;
  end if;
  return new;
end $$;
revoke all on function wipe_worksheets_on_anonymize() from public, anon, authenticated;
drop trigger if exists mandates_wipe_worksheets on mandates;
create trigger mandates_wipe_worksheets after update of anonymized_at on mandates
  for each row execute function wipe_worksheets_on_anonymize();
