-- Rozia CRM – 0024: kontrola dokladov k náboru (modul Compliance → Kontrola dokladov).
-- Nadväzuje na 0002 až 0023. Pridáva jednu tabuľku a tri funkcie. Nič nemaže ani nemení v existujúcich údajoch.
-- Bezpečné spustiť opakovane.
--
-- Čo sa eviduje: pri každom nábore stav každého dokladu z pravidiel (document_rules, fáza „nabor“, rovnaké pravidlá ako návrh dokumentov):
--   chýba (bez riadku) → prijatý (maklér má podpísaný doklad) → skontrolovaný (admin ho skontroloval) alebo nepotrebný (s dôvodom).
-- Ukladá sa len stav a krátka poznámka, NIE obsah dokladu (žiadne rodné čísla ani čísla dokladov; poznámka s nimi sa odmietne).
-- Kľúč dokladu = kód pravidla (rodina šablón alebo samostatná šablóna), takže „zmluva o sprostredkovaní predaja“ je jeden doklad bez ohľadu na variant.
-- Zapisuje len vlastník aktívneho náboru alebo admin, a to cez funkcie. Kontrolu (skontrolovaný) robí len admin.

-- ───────── 1. Tabuľka ─────────
create table if not exists mandate_documents (
  mandate_id uuid not null references mandates (id) on delete cascade,
  template_code text not null check (template_code ~ '^[a-z0-9_-]{1,80}$'),
  status text not null check (status in ('prijaty', 'skontrolovany', 'nepotrebny')),
  note text check (note is null or char_length(note) <= 300),
  set_by uuid references staff (id),
  set_at timestamptz not null default now(),
  checked_by uuid references staff (id),
  checked_at timestamptz,
  primary key (mandate_id, template_code),
  check ((status = 'skontrolovany') = (checked_at is not null))
);
alter table mandate_documents enable row level security;

drop policy if exists "mandate documents read" on mandate_documents;
create policy "mandate documents read" on mandate_documents for select to authenticated
  using (exists (select 1 from mandates m where m.id = mandate_id and (m.broker_id = auth.uid() or app_is_admin())));
revoke insert, update, delete, truncate on mandate_documents from anon, authenticated;
revoke all on mandate_documents from anon;

-- ───────── 2. Pomocná kontrola poznámky ─────────
-- Odmietne text, ktorý vyzerá ako rodné číslo (6 číslic, lomka, 3 až 4 číslice) alebo dlhý rad číslic (číslo dokladu, účtu).
create or replace function note_has_personal_number(p_text text) returns boolean
  language sql immutable set search_path = public as
$$ select coalesce(p_text ~ '\d{6}\s*/\s*\d{3,4}' or regexp_replace(coalesce(p_text, ''), '[\s.-]', '', 'g') ~ '\d{9,}', false) $$;
revoke all on function note_has_personal_number(text) from public, anon, authenticated;

-- ───────── 3. Stav dokladov jedného náboru ─────────
-- Jeden riadok na doklad z pravidiel (povinná vyhráva nad odporúčanou), s aktuálnym stavom. Poradie: povinné, potom podľa pozície.
create or replace function mandate_documents_state(p_mandate uuid)
  returns table (template_code text, requirement text, sort_pos int, title text, status text, note text, set_at timestamptz, checked_at timestamptz)
  language plpgsql stable security definer set search_path = public as
$$
declare m mandates;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into m from mandates where id = p_mandate;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if app_role() = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
  return query
    with hit as (
      select r.template_code as code, bool_or(r.requirement = 'povinna') as must, min(r.position) as pos
        from document_rules r
       where r.active and r.stage = 'nabor' and rule_matches(r.when_cond, m.property_type, m.transaction)
       group by r.template_code
    )
    select h.code, case when h.must then 'povinna' else 'odporucana' end, h.pos,
           (select t.title from document_templates t where t.code = h.code order by t.version desc limit 1),
           d.status, d.note, d.set_at, d.checked_at
      from hit h left join mandate_documents d on d.mandate_id = p_mandate and d.template_code = h.code
     order by h.must desc, h.pos, h.code;
end $$;
revoke all on function mandate_documents_state(uuid) from public, anon;
grant execute on function mandate_documents_state(uuid) to authenticated;

-- ───────── 4. Zmena stavu dokladu (maklér, admin) ─────────
-- p_status: 'prijaty', 'nepotrebny' (dôvod v poznámke je povinný) alebo 'chyba' (vráti doklad medzi chýbajúce).
-- Maklér mení len svoj aktívny nábor a nesmie meniť doklad, ktorý admin už skontroloval. Admin smie aj uzavretý nábor.
create or replace function set_mandate_document(p_mandate uuid, p_code text, p_status text, p_note text default null) returns void
  language plpgsql security definer set search_path = public as
$$
declare m mandates; prev mandate_documents; nt text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_status is null or p_status not in ('prijaty', 'nepotrebny', 'chyba') then raise exception 'Neplatný stav dokladu'; end if;
  if nt is not null and char_length(nt) > 300 then raise exception 'Poznámka je príliš dlhá'; end if;
  if note_has_personal_number(nt) then raise exception 'Do poznámky nezadávajte rodné číslo ani číslo dokladu'; end if;
  if p_status = 'nepotrebny' and nt is null then raise exception 'Napíšte, prečo doklad nie je potrebný'; end if;
  select * into m from mandates where id = p_mandate for share;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if m.anonymized_at is not null then raise exception 'Nábor je anonymizovaný'; end if;
  if app_role() = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
  if m.status <> 'aktivny' and not (app_is_admin() and m.status = 'predany') then raise exception 'Nábor nie je aktívny'; end if;
  if not exists (
    select 1 from document_rules r
     where r.active and r.stage = 'nabor' and r.template_code = p_code and rule_matches(r.when_cond, m.property_type, m.transaction)
  ) then raise exception 'Tento doklad sa k náboru nevyžaduje'; end if;

  select * into prev from mandate_documents where mandate_id = p_mandate and template_code = p_code for update;
  if found and prev.status = 'skontrolovany' and not app_is_admin() then raise exception 'Doklad už skontroloval admin'; end if;

  if p_status = 'chyba' then
    delete from mandate_documents where mandate_id = p_mandate and template_code = p_code;
  else
    insert into mandate_documents (mandate_id, template_code, status, note, set_by, set_at)
      values (p_mandate, p_code, p_status, nt, auth.uid(), now())
    on conflict (mandate_id, template_code) do update
      set status = excluded.status, note = excluded.note, set_by = excluded.set_by, set_at = now(), checked_by = null, checked_at = null;
  end if;
  perform audit('document.set', 'mandates', p_mandate::text, jsonb_build_object('code', p_code, 'status', p_status, 'old', prev.status));
end $$;
revoke all on function set_mandate_document(uuid, text, text, text) from public, anon;
grant execute on function set_mandate_document(uuid, text, text, text) to authenticated;

-- ───────── 5. Kontrola dokladu (len admin) ─────────
create or replace function check_mandate_document(p_mandate uuid, p_code text, p_ok boolean) returns void
  language plpgsql security definer set search_path = public as
$$
declare d mandate_documents;
begin
  if not coalesce(app_is_admin(), false) then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into d from mandate_documents where mandate_id = p_mandate and template_code = p_code for update;
  if not found then raise exception 'Doklad nie je označený ako prijatý'; end if;
  if coalesce(p_ok, false) then
    if d.status = 'skontrolovany' then return; end if;
    if d.status <> 'prijaty' then raise exception 'Skontrolovať sa dá len prijatý doklad'; end if;
    update mandate_documents set status = 'skontrolovany', checked_by = auth.uid(), checked_at = now() where mandate_id = p_mandate and template_code = p_code;
  else
    if d.status <> 'skontrolovany' then return; end if;
    update mandate_documents set status = 'prijaty', checked_by = null, checked_at = null where mandate_id = p_mandate and template_code = p_code;
  end if;
  perform audit('document.checked', 'mandates', p_mandate::text, jsonb_build_object('code', p_code, 'ok', coalesce(p_ok, false)));
end $$;
revoke all on function check_mandate_document(uuid, text, boolean) from public, anon;
grant execute on function check_mandate_document(uuid, text, boolean) to authenticated;

-- ───────── 6. Prehľad aktívnych náborov (povinné doklady) ─────────
-- Maklér vidí svoje aktívne nábory, admin všetky (najviac 500 najnovších). „missing“ = kódy povinných dokladov bez záznamu.
create or replace function documents_overview()
  returns table (mandate_id uuid, title text, broker_id uuid, property_type text, transaction text, deal_step smallint, created_at timestamptz,
                 required int, done int, checked int, missing text[])
  language plpgsql stable security definer set search_path = public as
$$
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  return query
    with vis as (
      select x.* from mandates x
       where x.status = 'aktivny' and x.anonymized_at is null and (app_is_admin() or x.broker_id = auth.uid())
       order by x.created_at desc limit 500
    ),
    req as (
      select v.id as mid, r.template_code as code
        from vis v join document_rules r on r.active and r.stage = 'nabor' and r.requirement = 'povinna'
                                         and rule_matches(r.when_cond, v.property_type, v.transaction)
       group by v.id, r.template_code
    ),
    st as (
      select q.mid, q.code, d.status from req q left join mandate_documents d on d.mandate_id = q.mid and d.template_code = q.code
    )
    select v.id, v.title, v.broker_id, v.property_type, v.transaction, v.deal_step, v.created_at,
           count(s.code)::int,
           count(s.status)::int,
           count(*) filter (where s.status = 'skontrolovany')::int,
           coalesce(array_agg(s.code order by s.code) filter (where s.status is null and s.code is not null), '{}')
      from vis v left join st s on s.mid = v.id
     group by v.id, v.title, v.broker_id, v.property_type, v.transaction, v.deal_step, v.created_at
     order by v.created_at desc;
end $$;
revoke all on function documents_overview() from public, anon;
grant execute on function documents_overview() to authenticated;
