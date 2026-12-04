-- Rozia CRM – 0016: potvrdenie uzavretého obchodu (7. krok „Obchod uzavretý“ → nábor Predaný s dátumom uzavretia).
-- Nadväzuje na 0002 až 0015. Pridáva jeden stĺpec a dve funkcie. Nič nemaže ani nemení v existujúcich údajoch.
-- Bezpečné spustiť opakovane.
--
-- Uzavrieť smie maklér náboru alebo admin, len aktívny nábor v 7. kroku a len keď sú odškrtnuté všetky doklady,
-- ktoré aplikácia pošle (zoznam dokladov je v lib/crm/deal.ts; funkcia overí, že sú naozaj v deal_checks).
-- Omylom uzavretý obchod vráti do aktívnych len admin.

alter table mandates add column if not exists closed_at timestamptz;

create or replace function close_deal(p_mandate uuid, p_items text[]) returns timestamptz
  language plpgsql security definer set search_path = public as
$$
declare m mandates; missing int; ts timestamptz := now();
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into m from mandates where id = p_mandate for update;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if app_role() = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
  if m.status <> 'aktivny' then raise exception 'Nábor nie je aktívny'; end if;
  if m.deal_step <> 7 then raise exception 'Obchod sa uzatvára v 7. kroku'; end if;
  if p_items is null or cardinality(p_items) = 0 or cardinality(p_items) > 100 then raise exception 'Neplatná položka'; end if;
  select count(*) into missing from unnest(p_items) i
    where not exists (select 1 from deal_checks c where c.mandate_id = p_mandate and c.item = i);
  if missing > 0 then raise exception 'Najprv odškrtnite všetky doklady'; end if;
  update mandates set status = 'predany', closed_at = ts, deal_step_at = ts, updated_at = ts where id = p_mandate;
  perform audit('deal.closed', 'mandates', p_mandate::text, jsonb_build_object('items', cardinality(p_items)));
  return ts;
end $$;
revoke all on function close_deal(uuid, text[]) from public, anon;
grant execute on function close_deal(uuid, text[]) to authenticated;

create or replace function reopen_deal(p_mandate uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare m mandates;
begin
  if not coalesce(app_is_admin(), false) then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into m from mandates where id = p_mandate for update;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if m.status <> 'predany' then raise exception 'Obchod nie je uzavretý'; end if;
  if m.anonymized_at is not null then raise exception 'Nábor je anonymizovaný'; end if;
  update mandates set status = 'aktivny', closed_at = null, updated_at = now() where id = p_mandate;
  perform audit('deal.reopened', 'mandates', p_mandate::text, jsonb_build_object('closed_at', m.closed_at));
end $$;
revoke all on function reopen_deal(uuid) from public, anon;
grant execute on function reopen_deal(uuid) to authenticated;
