-- Rozia CRM – 0019: príznak „Klient chce financovanie cez nás“ na nábore.
-- Nadväzuje na 0002 až 0018. Len pridáva stĺpce a funkciu, nič nemaže ani nemení v existujúcich údajoch.
-- Bezpečné spustiť opakovane.
--
-- Maklér pri nábore označí, že klient chce financovanie (hypotéku) cez Financie Rozie. Rola Financie (finance)
-- vidí všetky nábory už od 0002 (politika „mandates finance read“) a označené má v zozname zvýraznené zelenou.
-- Príznak mení len funkcia set_financing_wanted (maklér svoj aktívny nábor, admin hocijaký); priamy zápis
-- makléra stráži guard_mandate_columns (0017: stĺpec nie je medzi upraviteľnými). Každá zmena ide do auditu.

alter table mandates add column if not exists financing_wanted boolean not null default false;
alter table mandates add column if not exists financing_wanted_at timestamptz;
alter table mandates add column if not exists financing_wanted_by uuid references staff (id) on delete set null;
create index if not exists mandates_financing_wanted on mandates (created_at desc) where financing_wanted;

create or replace function set_financing_wanted(p_mandate uuid, p_wanted boolean)
  returns void language plpgsql security definer set search_path = public as
$$
declare m mandates;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_wanted is null then raise exception 'Chýba hodnota'; end if;
  select * into m from mandates where id = p_mandate for update;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if not app_is_admin() then
    if m.broker_id <> auth.uid() then raise exception 'Nábor neexistuje'; end if;
    if m.status <> 'aktivny' then raise exception 'Uzavretý nábor mení už len admin'; end if;
  end if;
  if m.financing_wanted = p_wanted then return; end if;
  update mandates
     set financing_wanted = p_wanted,
         financing_wanted_at = case when p_wanted then now() end,
         financing_wanted_by = case when p_wanted then auth.uid() end,
         updated_at = now()
   where id = p_mandate;
  perform audit('mandate.financing_wanted', 'mandates', p_mandate::text, jsonb_build_object('to', p_wanted));
end $$;
revoke all on function set_financing_wanted(uuid, boolean) from public, anon, authenticated;
grant execute on function set_financing_wanted(uuid, boolean) to authenticated;
