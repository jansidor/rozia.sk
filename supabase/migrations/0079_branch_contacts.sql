-- Rozia CRM – 0079: kontakty pobočiek (adresa, PSČ, telefón, e-mail) a stránka Pobočky ako v starom CRM.
-- Nadväzuje na 0002 až 0078. Bezpečné spustiť opakovane. Nič nemaže: pobočky sa len upravujú alebo vypínajú (stĺpec active).
-- Čítanie ostáva podľa 0002 (každý zamestnanec). Zápis ide cez save_branch (len admin, záznam v audite).

alter table branches add column if not exists street text check (street is null or char_length(street) <= 200);
alter table branches add column if not exists zip text check (zip is null or char_length(zip) <= 12);
alter table branches add column if not exists phone text check (phone is null or char_length(phone) <= 40);
alter table branches add column if not exists email text check (email is null or char_length(email) <= 254);

-- Údaje zo starého CRM (crm1, stránka Pobočky). Dopĺňa sa len tam, kde je políčko prázdne, takže ručné úpravy v Rozii ostanú.
-- Adresa Martina (ulica) a Dolného Kubína nie je známa, ostáva prázdna na doplnenie v Rozii.
insert into branches (name, city) values ('Backoffice', 'Ružomberok') on conflict (name) do nothing;

update branches b set
  street = coalesce(b.street, v.street), zip = coalesce(b.zip, v.zip),
  phone = coalesce(b.phone, v.phone), email = coalesce(b.email, v.email)
from (values
  ('Ružomberok', 'Podhora 1330/48', '03401', '0951161561', 'info@realitynb.sk'),
  ('Backoffice', 'Podhora 1330/48', '03401', '095 116 1561', 'info@najbyvanie.sk'),
  ('Liptovský Mikuláš', null, '03101', '095 116 1561', 'info@najbyvanie.sk'),
  ('Martin', null, '03601', '095 116 1561', 'info@najbyvanie.sk')
) as v(name, street, zip, phone, email)
where b.name = v.name;

create or replace function save_branch(p_id uuid, p_name text, p_city text, p_street text, p_zip text, p_phone text, p_email text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_name text := nullif(btrim(p_name), ''); v_city text := nullif(btrim(p_city), '');
begin
  if not app_is_admin() then raise exception 'Len admin môže spravovať pobočky.' using errcode = '42501'; end if;
  if v_name is null or v_city is null then raise exception 'Názov a mesto pobočky sú povinné.'; end if;
  if p_id is null then
    insert into branches (name, city, street, zip, phone, email)
    values (v_name, v_city, nullif(btrim(p_street), ''), nullif(btrim(p_zip), ''), nullif(btrim(p_phone), ''), nullif(btrim(p_email), ''))
    returning id into v_id;
    perform audit('branch_create', 'branch', v_id::text, jsonb_build_object('name', v_name));
  else
    update branches set name = v_name, city = v_city, street = nullif(btrim(p_street), ''), zip = nullif(btrim(p_zip), ''),
      phone = nullif(btrim(p_phone), ''), email = nullif(btrim(p_email), '')
    where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Pobočka neexistuje.'; end if;
    perform audit('branch_update', 'branch', v_id::text, jsonb_build_object('name', v_name));
  end if;
  return v_id;
exception when unique_violation then raise exception 'Pobočka s týmto názvom už existuje.';
end $$;
revoke all on function save_branch(uuid, text, text, text, text, text, text) from public, anon;
grant execute on function save_branch(uuid, text, text, text, text, text, text) to authenticated;
