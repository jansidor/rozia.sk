-- 0044: audit generovania ďalších dokumentov (kód dalsie-plnomocenstvo-energie|plnomocenstvo-prevod|obhliadka|upi). Mení len povolené kódy vo funkcii z 0036.

create or replace function log_document_generated(p_mandate uuid, p_code text) returns void
  language plpgsql security definer set search_path = public as
$$
declare m mandates;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into m from mandates where id = p_mandate;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if app_role() = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
  if m.anonymized_at is not null then raise exception 'Nábor je anonymizovaný'; end if;
  if p_code is null or p_code !~ '^((trojdohoda|express-dohoda)-(byt|dom|pozemok|stavba)|preberaci-protokol-predaj|kupna-zmluva-(byt|dom|pozemok|stavba)|dalsie-(plnomocenstvo-energie|plnomocenstvo-prevod|obhliadka|upi))$' then
    raise exception 'Šablóna neexistuje';
  end if;
  perform audit('document.generated', 'mandates', p_mandate::text, jsonb_build_object('template', p_code));
end $$;
revoke all on function log_document_generated(uuid, text) from public, anon;
grant execute on function log_document_generated(uuid, text) to authenticated;
