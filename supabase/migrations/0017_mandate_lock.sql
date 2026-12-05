-- Rozia CRM – 0017: zámok údajov uzavretého a nedohodnutého náboru v databáze.
-- Nadväzuje na 0002 až 0016. Mení len funkciu guard_mandate_columns (trigger z 0009 ostáva). Nič nemaže ani nemení v údajoch.
-- Bezpečné spustiť opakovane.
--
-- Doteraz bránilo zmene ceny či provízie predaného (alebo nedohodnutého) náboru len rozhranie (PR #22).
-- Teraz to stráži aj databáza: maklér cez priamy zápis (API, PostgREST) smie meniť údaje náboru len kým je nábor aktívny.
-- Admin smie meniť ďalej. Funkcie (security definer: close_deal, reopen_deal, restore_mandate, anonymizácia…)
-- bežia pod vlastníkom tabuľky, takže ich zámok neovplyvní.

create or replace function guard_mandate_columns() returns trigger
  language plpgsql as
$$
declare editable constant text[] := array['title', 'address', 'parcel_no', 'lv_no', 'area_m2', 'asking_price', 'commission_pct', 'updated_at'];
begin
  if current_user in ('anon', 'authenticated') and not coalesce(app_is_admin(), false) then
    if (to_jsonb(new) - editable) is distinct from (to_jsonb(old) - editable) then
      raise exception 'Maklér smie priamo meniť len údaje náboru';
    end if;
    if old.status <> 'aktivny' and (to_jsonb(new) - 'updated_at') is distinct from (to_jsonb(old) - 'updated_at') then
      raise exception 'Uzavretý nábor mení už len admin';
    end if;
  end if;
  return new;
end $$;
revoke all on function guard_mandate_columns() from public, anon, authenticated;
drop trigger if exists mandates_guard_columns on mandates;
create trigger mandates_guard_columns before update on mandates
  for each row execute function guard_mandate_columns();
