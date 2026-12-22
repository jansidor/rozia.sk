-- Rozia CRM – 0051: odoslané výbery ponúk klientovi (párovanie dopytov s ponukou).
-- Nadväzuje na 0002 až 0050. Pridáva tabuľku client_offer_sends a dve funkcie. Bezpečné spustiť opakovane.
-- Eviduje, ktorú ponuku maklér už klientovi poslal, aby sa nenavrhovala dvakrát. Zápis len cez funkcie, vidí to, kto vidí klienta.
-- Poistka proti zneužitiu: jednému klientovi sa e-mailom dá poslať výber najviac raz za 10 minút a najviac 10 ponúk naraz.

create table if not exists client_offer_sends (
  client_id uuid not null references clients (id) on delete cascade,
  listing_id uuid not null references crm_listings (id) on delete cascade,
  sent_by uuid references staff (id) on delete set null,
  channel text not null default 'email' check (channel in ('email', 'rucne')),
  sent_at timestamptz not null default now(),
  primary key (client_id, listing_id)
);
create index if not exists client_offer_sends_listing_idx on client_offer_sends (listing_id);
create index if not exists client_offer_sends_sent_by_idx on client_offer_sends (sent_by) where sent_by is not null;
alter table client_offer_sends enable row level security;

drop policy if exists "client offer sends read" on client_offer_sends;
create policy "client offer sends read" on client_offer_sends for select to authenticated
  using (exists (select 1 from clients c where c.id = client_id));
revoke insert, update, delete, truncate on client_offer_sends from anon, authenticated;
revoke all on client_offer_sends from anon;

-- Zapíše odoslanie výberu (maklér klienta, admin). Vráti počet novo zapísaných ponúk.
create or replace function record_offer_sends(p_client uuid, p_listings uuid[], p_channel text default 'email')
  returns int language plpgsql security definer set search_path = public as
$$
declare c clients; ids uuid[]; n int;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into c from clients where id = p_client;
  if not found then raise exception 'Klient neexistuje'; end if;
  if c.anonymized_at is not null then raise exception 'Klient je anonymizovaný'; end if;
  if app_role() = 'broker' and c.owner_id is distinct from auth.uid() then raise exception 'Klient nie je váš'; end if;
  if p_channel not in ('email', 'rucne') then raise exception 'Neplatný spôsob odoslania'; end if;
  select coalesce(array_agg(distinct x), '{}') into ids from unnest(coalesce(p_listings, '{}')) x;
  if cardinality(ids) = 0 then raise exception 'Vyberte aspoň jednu ponuku'; end if;
  if cardinality(ids) > 10 then raise exception 'Najviac 10 ponúk naraz'; end if;
  if p_channel = 'email' and exists (select 1 from client_offer_sends s where s.client_id = p_client and s.channel = 'email' and s.sent_at > now() - interval '10 minutes') then
    raise exception 'Výber ste klientovi práve poslali, skúste o chvíľu';
  end if;
  if exists (select 1 from unnest(ids) x where not exists (select 1 from crm_listings l where l.id = x and l.status = 'aktivny')) then
    raise exception 'Ponuka nie je aktívna';
  end if;
  insert into client_offer_sends (client_id, listing_id, sent_by, channel) select p_client, x, auth.uid(), p_channel from unnest(ids) x
    on conflict (client_id, listing_id) do nothing;
  get diagnostics n = row_count;
  perform audit('client.offers_sent', 'clients', p_client::text, jsonb_build_object('count', n, 'channel', p_channel));
  return n;
end $$;
revoke all on function record_offer_sends(uuid, uuid[], text) from public, anon;
grant execute on function record_offer_sends(uuid, uuid[], text) to authenticated;

-- Vráti späť zápis, keď e-mail neodišiel (len vlastné zápisy z poslednej minúty).
create or replace function revert_offer_sends(p_client uuid, p_listings uuid[]) returns void
  language plpgsql security definer set search_path = public as
$$
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  delete from client_offer_sends
   where client_id = p_client and listing_id = any (coalesce(p_listings, '{}')) and sent_by = auth.uid()
     and channel = 'email' and sent_at > now() - interval '1 minute';
end $$;
revoke all on function revert_offer_sends(uuid, uuid[]) from public, anon;
grant execute on function revert_offer_sends(uuid, uuid[]) to authenticated;
