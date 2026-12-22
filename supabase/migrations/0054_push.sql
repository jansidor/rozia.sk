-- Rozia CRM – 0054: upozornenia do telefónu (Web Push) a nová zhoda ponuky s tým, čo klient hľadá.
-- Nadväzuje na 0002 až 0053. Pridáva dve tabuľky, tri funkcie a druh upozornenia „zhoda“. Bezpečné spustiť opakovane.
-- Upozornenia si zapína každý sám (predplatné na zariadení), musia sa dať vypnúť (zmazanie predplatného alebo vypnutie druhu).
-- Text upozornenia nikdy neobsahuje osobné údaje klienta. Odosiela ich server (servisný kľúč), prihlásený používateľ spravuje len svoje predplatné.

-- ───────── 1. Predplatné zariadení ─────────
create table if not exists push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references staff (id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh text not null check (char_length(p256dh) between 1 and 200),
  auth text not null check (char_length(auth) between 1 and 100),
  on_lead boolean not null default true,
  on_match boolean not null default true,
  created_at timestamptz not null default now(),
  last_ok_at timestamptz
);
create index if not exists push_subscriptions_staff_idx on push_subscriptions (staff_id);
alter table push_subscriptions enable row level security;
drop policy if exists "push read own" on push_subscriptions;
create policy "push read own" on push_subscriptions for select to authenticated using (staff_id = auth.uid());
revoke insert, update, delete, truncate on push_subscriptions from anon, authenticated;
revoke all on push_subscriptions from anon;
grant select, update, delete on push_subscriptions to service_role;

-- Uloženie predplatného tohto zariadenia. Rovnaké zariadenie (endpoint) po prihlásení iného používateľa prejde na neho. Najviac 5 zariadení na osobu.
create or replace function save_push_subscription(p_endpoint text, p_p256dh text, p_auth text) returns void
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid();
begin
  if coalesce(app_role(), '') not in ('broker', 'admin', 'finance') then raise exception 'Nedostatočné oprávnenie'; end if;
  if (select count(*) from push_subscriptions where staff_id = me and endpoint <> p_endpoint) >= 5 then
    raise exception 'Upozornenia môžete mať najviac na 5 zariadeniach';
  end if;
  insert into push_subscriptions (staff_id, endpoint, p256dh, auth) values (me, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set staff_id = me, p256dh = excluded.p256dh, auth = excluded.auth;
end $$;
revoke all on function save_push_subscription(text, text, text) from public, anon;
grant execute on function save_push_subscription(text, text, text) to authenticated;

-- Ktoré druhy upozornení chce toto zariadenie.
create or replace function set_push_kinds(p_endpoint text, p_lead boolean, p_match boolean) returns void
  language plpgsql security definer set search_path = public as
$$
begin
  update push_subscriptions set on_lead = coalesce(p_lead, false), on_match = coalesce(p_match, false)
   where endpoint = p_endpoint and staff_id = auth.uid();
end $$;
revoke all on function set_push_kinds(text, boolean, boolean) from public, anon;
grant execute on function set_push_kinds(text, boolean, boolean) to authenticated;

-- Vypnutie upozornení na tomto zariadení.
create or replace function delete_push_subscription(p_endpoint text) returns void
  language plpgsql security definer set search_path = public as
$$
begin
  delete from push_subscriptions where endpoint = p_endpoint and staff_id = auth.uid();
end $$;
revoke all on function delete_push_subscription(text) from public, anon;
grant execute on function delete_push_subscription(text) to authenticated;

-- ───────── 2. Zhoda ponuky s kritériami klienta ─────────
-- Zapisuje sa, o ktorej dvojici (kritérium, inzerát) už makléra upozornenie prišlo, aby sa neopakovalo.
create table if not exists wish_match_notified (
  wish_id uuid not null references client_wishes (id) on delete cascade,
  listing_id uuid not null references crm_listings (id) on delete cascade,
  notified_at timestamptz not null default now(),
  primary key (wish_id, listing_id)
);
create index if not exists wish_match_notified_listing_idx on wish_match_notified (listing_id);
alter table wish_match_notified enable row level security;
revoke all on wish_match_notified from anon, authenticated;
grant select, insert, delete on wish_match_notified to service_role;

alter table notifications drop constraint if exists notifications_kind_check;
alter table notifications add constraint notifications_kind_check
  check (kind in ('dopyt', 'krok', 'provizia', 'dobropis', 'faktura', 'pravnik', 'inzerat', 'zhoda'));
grant insert on notifications to service_role;
