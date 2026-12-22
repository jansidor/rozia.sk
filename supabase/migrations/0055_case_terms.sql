-- Rozia CRM – 0055: obchodný prípad nehnuteľnosti (číslo prípadu, spolupráca, tipérstvo).
-- Nadväzuje na 0002 až 0054. Pridáva stĺpce do mandates a jednu funkciu. Nič nemaže ani nemení v existujúcich údajoch. Bezpečné spustiť opakovane.
--
-- case_no je krátke poradové číslo nehnuteľnosti (R0001…) ako ID v zozname pôvodného CRM. Existujúcim náborom sa doplní podľa dátumu vytvorenia.
-- Spolupráca (podiel v % pre nás, zvyšok má kolega z inej realitky) a tipérstvo (% z provízie tipérovi) sú len údaje prípadu:
-- do výpočtu provízie (0018) zatiaľ nezasahujú, zaúčtovanú províziu zapisuje admin ako doteraz. Dátumy rezervácie a zmluvy o sprostredkovaní
-- ostávajú v mandate_deadlines (0049), URL na nehnutelnosti.sk v crm_listing_portals (0042), cena a provízia v mandates a deal_commissions.

create sequence if not exists mandates_case_no_seq;
alter table mandates add column if not exists case_no integer;
alter table mandates add column if not exists cooperation boolean not null default false;
alter table mandates add column if not exists cooperation_share numeric(5, 2) not null default 100 check (cooperation_share > 0 and cooperation_share <= 100);
alter table mandates add column if not exists tip boolean not null default false;
alter table mandates add column if not exists tip_pct numeric(5, 2) not null default 0 check (tip_pct >= 0 and tip_pct <= 100);

-- Doplnenie čísel existujúcim náborom podľa dátumu vytvorenia (len tým, ktoré ešte číslo nemajú).
do $$
declare r record;
begin
  for r in select id from mandates where case_no is null order by created_at, id loop
    update mandates set case_no = nextval('mandates_case_no_seq') where id = r.id;
  end loop;
end $$;
alter table mandates alter column case_no set default nextval('mandates_case_no_seq');
alter table mandates alter column case_no set not null;
create unique index if not exists mandates_case_no_uq on mandates (case_no);

-- Uloží spoluprácu a tipérstvo. Maklér svoj aktívny nábor, admin hocijaký. Zmena ide do auditu.
create or replace function save_case_terms(p_mandate uuid, p_cooperation boolean, p_share numeric, p_tip boolean, p_tip_pct numeric)
  returns void language plpgsql security definer set search_path = public as
$$
declare m mandates; v_share numeric := coalesce(p_share, 100); v_tip numeric := coalesce(p_tip_pct, 0);
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_cooperation is null or p_tip is null then raise exception 'Chýba hodnota'; end if;
  select * into m from mandates where id = p_mandate for update;
  if not found or m.anonymized_at is not null then raise exception 'Nábor neexistuje'; end if;
  if not app_is_admin() then
    if m.broker_id <> auth.uid() then raise exception 'Nábor neexistuje'; end if;
    if m.status <> 'aktivny' then raise exception 'Uzavretý nábor mení už len admin'; end if;
  end if;
  if p_cooperation and (v_share <= 0 or v_share > 100) then raise exception 'Neplatný podiel spolupráce'; end if;
  if p_tip and (v_tip < 0 or v_tip > 100) then raise exception 'Neplatné tipérstvo'; end if;
  update mandates
     set cooperation = p_cooperation, cooperation_share = case when p_cooperation then v_share else 100 end,
         tip = p_tip, tip_pct = case when p_tip then v_tip else 0 end, updated_at = now()
   where id = p_mandate;
  perform audit('mandate.case_terms', 'mandates', p_mandate::text,
    jsonb_build_object('cooperation', p_cooperation, 'share', v_share, 'tip', p_tip, 'tip_pct', v_tip));
end $$;
revoke all on function save_case_terms(uuid, boolean, numeric, boolean, numeric) from public, anon, authenticated;
grant execute on function save_case_terms(uuid, boolean, numeric, boolean, numeric) to authenticated;
