-- Rozia CRM – 0053: maklér vráti prevzaté ocenenie do Nepridelených.
-- Nadväzuje na 0002 až 0052. Pridáva jednu funkciu, tabuľky nemení. Bezpečné spustiť opakovane.
-- Dôvod: prevzatie (claim_unassigned) je dnes jednosmerné. Kto si ocenenie vezme a nechce ho riešiť, ho blokuje pred kolegami.
-- Vrátiť sa dá len kým k ocenení nie je nábor. Klient (kontakt) sa uvoľní spolu s ocenením, len ak je jeho majiteľom ten maklér
-- a klient nemá nábor ani iné ocenenie toho makléra. Limit 1 prevzatie za 24 h sa vrátením neobnoví (zabráni prehadzovaniu).

create or replace function release_valuation(p_valuation uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); v valuations;
begin
  if coalesce(app_role(), '') <> 'broker' then raise exception 'Len maklér môže vrátiť ocenenie'; end if;
  select * into v from valuations where id = p_valuation for update;
  if not found or v.assigned_to is distinct from me or v.status <> 'pridelene' then
    raise exception 'Ocenenie nie je vaše';
  end if;
  if exists (select 1 from mandates where valuation_id = p_valuation) then
    raise exception 'Ocenenie už má nábor a vrátiť sa nedá';
  end if;
  update valuations set status = 'nepridelene', assigned_to = null, assigned_at = null, unassigned_since = now()
   where id = p_valuation;
  if v.client_id is not null
     and not exists (select 1 from mandates where client_id = v.client_id)
     and not exists (select 1 from valuations x where x.client_id = v.client_id and x.assigned_to = me and x.id <> p_valuation)
  then
    update clients set owner_id = null, updated_at = now() where id = v.client_id and owner_id = me;
  end if;
  perform audit('valuation.release', 'valuations', p_valuation::text);
end $$;
revoke all on function release_valuation(uuid) from public, anon;
grant execute on function release_valuation(uuid) to authenticated;
