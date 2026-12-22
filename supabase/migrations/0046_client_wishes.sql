-- Rozia CRM – 0046: čo klient hľadá (kritériá kupujúceho / nájomcu) pre párovanie s ponukou.
-- Nadväzuje na 0002 až 0045. Pridáva tabuľku client_wishes a dve funkcie. Bezpečné spustiť opakovane.
-- Kritériá sú len vecné (typ, obec, cena, plocha, izby), žiadny voľný text ani osobné údaje. Vidí ich ten, kto vidí klienta
-- (maklér klienta, admin). Zápis len cez funkcie. Párovanie s ponukou beží v aplikácii nad crm_listings (maklér vidí všetky nerozpracované inzeráty).
-- Pri zmazaní klienta sa kritériá zmažú kaskádou, pri anonymizácii ich maže trigger.

create table if not exists client_wishes (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients (id) on delete cascade,
  created_by uuid references staff (id) on delete set null,
  transaction text not null default 'predaj' check (transaction in ('predaj', 'prenajom')),
  property_type text check (property_type is null or property_type in ('byty', 'domy', 'pozemky', 'komercnepriestory', 'stavby')),
  localities text[] not null default '{}' check (cardinality(localities) <= 5),
  price_min numeric(12, 2) check (price_min is null or price_min >= 0),
  price_max numeric(12, 2) check (price_max is null or price_max > 0),
  area_min numeric(10, 2) check (area_min is null or area_min > 0),
  rooms_min numeric(3, 1) check (rooms_min is null or rooms_min > 0),
  created_at timestamptz not null default now(),
  check (price_min is null or price_max is null or price_min <= price_max)
);
create index if not exists client_wishes_client_idx on client_wishes (client_id);
create index if not exists client_wishes_created_by_idx on client_wishes (created_by) where created_by is not null;
alter table client_wishes enable row level security;

drop policy if exists "client wishes read" on client_wishes;
create policy "client wishes read" on client_wishes for select to authenticated
  using (exists (select 1 from clients c where c.id = client_id));
revoke insert, update, delete, truncate on client_wishes from anon, authenticated;
revoke all on client_wishes from anon;

-- Uloženie kritérií (maklér klienta, admin). Najviac 5 kritérií na klienta.
create or replace function save_client_wish(p_client uuid, p_transaction text, p_type text, p_localities text[],
                                            p_price_min numeric, p_price_max numeric, p_area_min numeric, p_rooms_min numeric)
  returns uuid language plpgsql security definer set search_path = public as
$$
declare c clients; loc text[]; nid uuid; n int;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into c from clients where id = p_client;
  if not found then raise exception 'Klient neexistuje'; end if;
  if c.anonymized_at is not null then raise exception 'Klient je anonymizovaný'; end if;
  if app_role() = 'broker' and c.owner_id is distinct from auth.uid() then raise exception 'Klient nie je váš'; end if;
  if p_transaction not in ('predaj', 'prenajom') then raise exception 'Vyberte predaj alebo prenájom'; end if;
  if nullif(p_type, '') is not null and p_type not in ('byty', 'domy', 'pozemky', 'komercnepriestory', 'stavby') then raise exception 'Neplatný typ nehnuteľnosti'; end if;
  select coalesce(array_agg(distinct left(btrim(x), 80)), '{}') into loc from unnest(coalesce(p_localities, '{}')) x where btrim(x) <> '';
  if cardinality(loc) > 5 then raise exception 'Najviac 5 obcí'; end if;
  if p_price_min is not null and p_price_max is not null and p_price_min > p_price_max then raise exception 'Minimálna cena je vyššia ako maximálna'; end if;
  if (p_price_min is not null and p_price_min < 0) or (p_price_max is not null and p_price_max <= 0)
     or (p_area_min is not null and p_area_min <= 0) or (p_rooms_min is not null and p_rooms_min <= 0) then raise exception 'Neplatná hodnota kritéria'; end if;
  select count(*) into n from client_wishes where client_id = p_client;
  if n >= 5 then raise exception 'Klient môže mať najviac 5 kritérií'; end if;
  insert into client_wishes (client_id, created_by, transaction, property_type, localities, price_min, price_max, area_min, rooms_min)
    values (p_client, auth.uid(), p_transaction, nullif(p_type, ''), loc, p_price_min, p_price_max, p_area_min, p_rooms_min) returning id into nid;
  perform audit('client.wish_add', 'clients', p_client::text, jsonb_build_object('wish', nid));
  return nid;
end $$;
revoke all on function save_client_wish(uuid, text, text, text[], numeric, numeric, numeric, numeric) from public, anon;
grant execute on function save_client_wish(uuid, text, text, text[], numeric, numeric, numeric, numeric) to authenticated;

-- Zmazanie kritéria (maklér klienta, admin).
create or replace function delete_client_wish(p_id uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare w client_wishes; c clients;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into w from client_wishes where id = p_id for update;
  if not found then raise exception 'Kritérium neexistuje'; end if;
  select * into c from clients where id = w.client_id;
  if app_role() = 'broker' and c.owner_id is distinct from auth.uid() then raise exception 'Klient nie je váš'; end if;
  delete from client_wishes where id = p_id;
  perform audit('client.wish_delete', 'clients', w.client_id::text, jsonb_build_object('wish', p_id));
end $$;
revoke all on function delete_client_wish(uuid) from public, anon;
grant execute on function delete_client_wish(uuid) to authenticated;

-- Anonymizovaný klient nemá mať ani svoje kritériá.
create or replace function client_wishes_purge_on_anonymize() returns trigger
  language plpgsql security definer set search_path = public as
$$
begin
  if new.anonymized_at is not null and old.anonymized_at is null then
    delete from client_wishes where client_id = new.id;
  end if;
  return new;
end $$;
revoke all on function client_wishes_purge_on_anonymize() from public, anon, authenticated;
drop trigger if exists client_wishes_purge on clients;
create trigger client_wishes_purge after update of anonymized_at on clients
  for each row execute function client_wishes_purge_on_anonymize();
