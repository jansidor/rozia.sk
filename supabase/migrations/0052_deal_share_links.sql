-- Rozia CRM – 0052: odkaz pre klienta na stav obchodu (bez prihlásenia).
-- Nadväzuje na 0002 až 0051. Pridáva tabuľku deal_share_links a tri funkcie. Bezpečné spustiť opakovane.
-- Funkcia deal_status_by_token (len pre server so servisným kľúčom, nie pre anon) vracia VÝHRADNE číslo kroku, príznak uzavretia a čas poslednej zmeny kroku.
-- Žiadny názov, adresa, meno, cena ani iný údaj z náboru sa cez ňu nedá získať. Texty krokov sú v kóde aplikácie.
-- Odkaz platí 90 dní, maklér náboru (alebo admin) ho môže kedykoľvek zrušiť. Tabuľku anon nevidí, zápis len cez funkcie.

create table if not exists deal_share_links (
  id uuid primary key default gen_random_uuid(),
  mandate_id uuid not null references mandates (id) on delete cascade,
  token text not null unique check (token ~ '^[0-9a-f]{48}$'),
  created_by uuid references staff (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '90 days',
  revoked_at timestamptz
);
create index if not exists deal_share_links_mandate_idx on deal_share_links (mandate_id);
create index if not exists deal_share_links_created_by_idx on deal_share_links (created_by) where created_by is not null;
alter table deal_share_links enable row level security;

drop policy if exists "deal share links read" on deal_share_links;
create policy "deal share links read" on deal_share_links for select to authenticated
  using (exists (select 1 from mandates m where m.id = mandate_id));
revoke insert, update, delete, truncate on deal_share_links from anon, authenticated;
revoke all on deal_share_links from anon;

-- Vytvorí odkaz (alebo vráti platný existujúci) a vráti jeho kód. Len pre aktívny nábor.
create or replace function create_deal_share(p_mandate uuid) returns text
  language plpgsql security definer set search_path = public, extensions as
$$
declare m mandates; v_role text := app_role(); t text;
begin
  if coalesce(v_role, '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into m from mandates where id = p_mandate;
  if not found or m.anonymized_at is not null then raise exception 'Nábor neexistuje'; end if;
  if v_role = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
  if m.status <> 'aktivny' then raise exception 'Nábor nie je aktívny'; end if;
  select token into t from deal_share_links
   where mandate_id = p_mandate and revoked_at is null and expires_at > now() order by created_at desc limit 1;
  if t is not null then return t; end if;
  t := encode(gen_random_bytes(24), 'hex');
  insert into deal_share_links (mandate_id, token, created_by) values (p_mandate, t, auth.uid());
  perform audit('deal.share_create', 'mandates', p_mandate::text, '{}'::jsonb);
  return t;
end $$;
revoke all on function create_deal_share(uuid) from public, anon;
grant execute on function create_deal_share(uuid) to authenticated;

-- Zruší všetky odkazy náboru. Nechá sa použiť aj na uzavretý nábor.
create or replace function revoke_deal_share(p_mandate uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare m mandates; v_role text := app_role();
begin
  if coalesce(v_role, '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into m from mandates where id = p_mandate;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if v_role = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
  update deal_share_links set revoked_at = now() where mandate_id = p_mandate and revoked_at is null;
  perform audit('deal.share_revoke', 'mandates', p_mandate::text, '{}'::jsonb);
end $$;
revoke all on function revoke_deal_share(uuid) from public, anon;
grant execute on function revoke_deal_share(uuid) to authenticated;

-- Stav obchodu podľa kódu odkazu (číta ho verejná stránka na serveri). Nič iné ako krok, uzavretie a čas zmeny kroku.
-- Neplatný, zrušený, vypršaný kód alebo nábor, ktorý nie je aktívny ani predaný, nevráti nič.
create or replace function deal_status_by_token(p_token text)
  returns table (step int, closed boolean, step_at timestamptz)
  language sql stable security definer set search_path = public as
$$
  select m.deal_step::int, (m.status = 'predany'), m.deal_step_at
    from deal_share_links l join mandates m on m.id = l.mandate_id
   where p_token ~ '^[0-9a-f]{48}$' and l.token = p_token
     and l.revoked_at is null and l.expires_at > now()
     and m.anonymized_at is null and m.status in ('aktivny', 'predany')
$$;
-- Volá ju len server aplikácie so servisným kľúčom (anon ani prihlásený ju volať nesmie, stráž N9 v supabase/tests).
revoke all on function deal_status_by_token(text) from public, anon, authenticated;
grant execute on function deal_status_by_token(text) to service_role;
