-- Rozia CRM – 0085: ručné prepojenie načítaného inzerátu s náborom.
-- Nadväzuje na 0042. Inzeráty načítané z realitynb.sk vznikajú bez náboru (mandate_id je null), pozri import_listing.
-- Admin ich môže prepojiť s náborom; maklér inzerátu sa potom riadi náborom (rovnako ako pri inzeráte vytvorenom z náboru). Bezpečné spustiť opakovane.

create or replace function link_listing_to_mandate(p_id uuid, p_mandate uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare l crm_listings; m mandates;
begin
  if not coalesce(app_is_admin(), false) then raise exception 'Nedostatočné oprávnenie'; end if;
  l := editable_listing(p_id);
  if l.mandate_id is not null then raise exception 'Inzerát už má nábor'; end if;
  select * into m from mandates where id = p_mandate for update;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if m.anonymized_at is not null then raise exception 'Nábor je anonymizovaný'; end if;
  if exists (select 1 from crm_listings where mandate_id = m.id) then raise exception 'Nábor už má inzerát'; end if;
  update crm_listings set mandate_id = m.id, broker_id = m.broker_id, updated_at = now() where id = l.id;
  perform audit('listing.link', 'crm_listings', l.id::text, jsonb_build_object('mandate', m.id, 'broker_from', l.broker_id, 'broker_to', m.broker_id));
end $$;
revoke all on function link_listing_to_mandate(uuid, uuid) from public, anon;
grant execute on function link_listing_to_mandate(uuid, uuid) to authenticated;
