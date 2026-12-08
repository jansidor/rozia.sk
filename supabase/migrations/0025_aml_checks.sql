-- Rozia CRM – 0025: evidencia AML / KYC k náboru (modul Compliance → AML / KYC).
-- Nadväzuje na 0002 až 0024. Pridáva jednu tabuľku a štyri funkcie. Nič nemaže ani nemení v existujúcich údajoch.
-- Bezpečné spustiť opakovane.
--
-- Čo sa eviduje: pri každom nábore, za každú stranu (predávajúci, kupujúci) len fakt, že AML dotazník je prijatý a totožnosť overená,
-- spôsob overenia, úroveň rizika a schválenie adminom. NEUKLADÁ sa rodné číslo, číslo dokladu ani kópia dokladu.
-- Osoba sa označuje len krátkym označením (napr. „Predávajúci 1“ alebo iniciály). Poznámka sa kontroluje na rodné číslo a čísla dokladov.

-- ───────── 1. Tabuľka ─────────
create table if not exists aml_checks (
  id uuid primary key default gen_random_uuid(),
  mandate_id uuid not null references mandates (id) on delete cascade,
  party text not null check (party in ('predavajuci', 'kupujuci')),
  label text not null check (char_length(label) between 1 and 60),
  questionnaire_received boolean not null default false,
  identity_verified boolean not null default false,
  method text check (method in ('osobne', 'video', 'overovatel')),
  risk text not null default 'nizky' check (risk in ('nizky', 'stredny', 'vysoky')),
  note text check (char_length(note) <= 300),
  review_status text not null default 'caka' check (review_status in ('caka', 'schvaleny', 'zamietnuty')),
  created_by uuid references staff (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  reviewed_by uuid references staff (id),
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) <= 300),
  check ((review_status = 'caka') = (reviewed_at is null))
);
create index if not exists aml_checks_mandate_idx on aml_checks (mandate_id);
alter table aml_checks enable row level security;

drop policy if exists "aml checks read" on aml_checks;
create policy "aml checks read" on aml_checks for select to authenticated
  using (exists (select 1 from mandates m where m.id = mandate_id and (m.broker_id = auth.uid() or app_is_admin())));
revoke insert, update, delete, truncate on aml_checks from anon, authenticated;
revoke all on aml_checks from anon;

-- ───────── 2. Uloženie záznamu (maklér, admin) ─────────
-- p_id null = nový záznam. Maklér pracuje len so svojím aktívnym náborom a nemení záznam, ktorý admin už schválil.
-- Každá zmena vráti záznam na „čaká na kontrolu“.
create or replace function save_aml_check(p_mandate uuid, p_id uuid, p_party text, p_label text, p_questionnaire boolean,
                                          p_verified boolean, p_method text, p_risk text, p_note text default null) returns uuid
  language plpgsql security definer set search_path = public as
$$
declare m mandates; prev aml_checks; nid uuid; lb text := btrim(coalesce(p_label, '')); nt text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_party is null or p_party not in ('predavajuci', 'kupujuci') then raise exception 'Neplatná strana obchodu'; end if;
  if lb = '' or char_length(lb) > 60 then raise exception 'Označenie osoby musí mať 1 až 60 znakov'; end if;
  if note_has_personal_number(lb) or note_has_personal_number(nt) then raise exception 'Do poznámky nezadávajte rodné číslo ani číslo dokladu'; end if;
  if nt is not null and char_length(nt) > 300 then raise exception 'Poznámka je príliš dlhá'; end if;
  if p_risk is null or p_risk not in ('nizky', 'stredny', 'vysoky') then raise exception 'Neplatná úroveň rizika'; end if;
  if p_method is not null and p_method not in ('osobne', 'video', 'overovatel') then raise exception 'Neplatný spôsob overenia'; end if;
  if coalesce(p_verified, false) and p_method is null then raise exception 'Pri overenej totožnosti uveďte spôsob overenia'; end if;
  select * into m from mandates where id = p_mandate for share;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if m.anonymized_at is not null then raise exception 'Nábor je anonymizovaný'; end if;
  if app_role() = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
  if m.status <> 'aktivny' and not (app_is_admin() and m.status = 'predany') then raise exception 'Nábor nie je aktívny'; end if;

  if p_id is null then
    insert into aml_checks (mandate_id, party, label, questionnaire_received, identity_verified, method, risk, note, created_by)
      values (p_mandate, p_party, lb, coalesce(p_questionnaire, false), coalesce(p_verified, false), p_method, p_risk, nt, auth.uid())
      returning id into nid;
  else
    select * into prev from aml_checks where id = p_id and mandate_id = p_mandate for update;
    if not found then raise exception 'Záznam neexistuje'; end if;
    if prev.review_status = 'schvaleny' and not app_is_admin() then raise exception 'Záznam už schválil admin'; end if;
    update aml_checks set party = p_party, label = lb, questionnaire_received = coalesce(p_questionnaire, false),
           identity_verified = coalesce(p_verified, false), method = p_method, risk = p_risk, note = nt, updated_at = now(),
           review_status = 'caka', reviewed_by = null, reviewed_at = null, review_note = null
     where id = p_id;
    nid := p_id;
  end if;
  perform audit('aml.save', 'mandates', p_mandate::text, jsonb_build_object('check', nid, 'party', p_party, 'risk', p_risk, 'verified', coalesce(p_verified, false)));
  return nid;
end $$;
revoke all on function save_aml_check(uuid, uuid, text, text, boolean, boolean, text, text, text) from public, anon;
grant execute on function save_aml_check(uuid, uuid, text, text, boolean, boolean, text, text, text) to authenticated;

-- ───────── 3. Zmazanie záznamu ─────────
-- Maklér len svoj záznam, ktorý ešte nikto nekontroloval. Admin ľubovoľný.
create or replace function delete_aml_check(p_id uuid) returns void
  language plpgsql security definer set search_path = public as
$$
declare c aml_checks; m mandates;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into c from aml_checks where id = p_id for update;
  if not found then raise exception 'Záznam neexistuje'; end if;
  select * into m from mandates where id = c.mandate_id;
  if app_role() = 'broker' then
    if m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
    if m.status <> 'aktivny' then raise exception 'Nábor nie je aktívny'; end if;
    if c.review_status <> 'caka' then raise exception 'Záznam už kontroloval admin'; end if;
  end if;
  delete from aml_checks where id = p_id;
  perform audit('aml.delete', 'mandates', c.mandate_id::text, jsonb_build_object('check', p_id, 'party', c.party));
end $$;
revoke all on function delete_aml_check(uuid) from public, anon;
grant execute on function delete_aml_check(uuid) to authenticated;

-- ───────── 4. Posúdenie adminom ─────────
-- Schváliť sa dá len záznam s prijatým dotazníkom a overenou totožnosťou; pri vysokom riziku je dôvod povinný.
create or replace function review_aml_check(p_id uuid, p_decision text, p_note text default null) returns void
  language plpgsql security definer set search_path = public as
$$
declare c aml_checks; nt text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not coalesce(app_is_admin(), false) then raise exception 'Nedostatočné oprávnenie'; end if;
  if p_decision is null or p_decision not in ('schvaleny', 'zamietnuty', 'caka') then raise exception 'Neplatné rozhodnutie'; end if;
  if nt is not null and char_length(nt) > 300 then raise exception 'Poznámka je príliš dlhá'; end if;
  if note_has_personal_number(nt) then raise exception 'Do poznámky nezadávajte rodné číslo ani číslo dokladu'; end if;
  select * into c from aml_checks where id = p_id for update;
  if not found then raise exception 'Záznam neexistuje'; end if;
  if p_decision = 'schvaleny' then
    if not (c.questionnaire_received and c.identity_verified) then raise exception 'Schváliť sa dá len záznam s dotazníkom a overenou totožnosťou'; end if;
    if c.risk = 'vysoky' and nt is null then raise exception 'Pri vysokom riziku napíšte dôvod schválenia'; end if;
  end if;
  if p_decision = 'zamietnuty' and nt is null then raise exception 'Napíšte, prečo záznam zamietate'; end if;
  if p_decision = 'caka' then
    update aml_checks set review_status = 'caka', reviewed_by = null, reviewed_at = null, review_note = null where id = p_id;
  else
    update aml_checks set review_status = p_decision, reviewed_by = auth.uid(), reviewed_at = now(), review_note = nt where id = p_id;
  end if;
  perform audit('aml.review', 'mandates', c.mandate_id::text, jsonb_build_object('check', p_id, 'decision', p_decision, 'risk', c.risk));
end $$;
revoke all on function review_aml_check(uuid, text, text) from public, anon;
grant execute on function review_aml_check(uuid, text, text) to authenticated;

-- ───────── 5. Prehľad aktívnych náborov ─────────
-- Maklér vidí svoje aktívne nábory, admin všetky (najviac 500 najnovších).
create or replace function aml_overview()
  returns table (mandate_id uuid, title text, broker_id uuid, deal_step smallint, created_at timestamptz,
                 sellers int, buyers int, approved int, pending int, rejected int, high_risk int)
  language plpgsql stable security definer set search_path = public as
$$
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  return query
    with vis as (
      select x.* from mandates x
       where x.status = 'aktivny' and x.anonymized_at is null and (app_is_admin() or x.broker_id = auth.uid())
       order by x.created_at desc limit 500
    )
    select v.id, v.title, v.broker_id, v.deal_step, v.created_at,
           count(*) filter (where a.party = 'predavajuci')::int,
           count(*) filter (where a.party = 'kupujuci')::int,
           count(*) filter (where a.review_status = 'schvaleny')::int,
           count(*) filter (where a.review_status = 'caka')::int,
           count(*) filter (where a.review_status = 'zamietnuty')::int,
           count(*) filter (where a.risk = 'vysoky')::int
      from vis v left join aml_checks a on a.mandate_id = v.id
     group by v.id, v.title, v.broker_id, v.deal_step, v.created_at
     order by v.created_at desc;
end $$;
revoke all on function aml_overview() from public, anon;
grant execute on function aml_overview() to authenticated;
