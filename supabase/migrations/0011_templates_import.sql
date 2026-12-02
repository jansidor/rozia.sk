-- Rozia CRM – 0011: varianty šablón (rodina), fáza pravidiel návrhu dokumentov, firemné údaje klienta a dávka importu.
-- Nadväzuje na 0002 až 0010. Len pridáva stĺpce a mení jednu funkciu (create or replace). Nič nemaže ani neprepisuje údaje. Bezpečné spustiť opakovane.
--
-- PREDPOKLADY (potvrdí Radovan, pozri docs/crm2-import.md): varianty zmluvy vyberá maklér pri návrhu (rodina šablón),
-- rezervácia a „po predaji“ majú vlastnú fázu, firemné údaje klienta (IČO, DIČ, IČ DPH) sa pri importe z crm2 preberajú len na výslovné zapnutie.

-- ───────── 1. Šablóny: rodina a názov varianty ─────────
-- Rodina zoskupí varianty jednej zmluvy (napr. predaj: v priestoroch / mimo, exkluzívna / neexkluzívna).
-- Pravidlo v document_rules môže odkazovať na kód šablóny alebo na kód rodiny; návrh potom ukáže každý variant zvlášť.
alter table document_templates add column if not exists family text;
alter table document_templates add column if not exists variant_label text;
create index if not exists document_templates_family on document_templates (family) where family is not null;

-- ───────── 2. Pravidlá: fáza ─────────
-- nabor = návrh pri nábore (predvolené), rezervacia = pri rezervácii kupujúceho, po_predaji = po predaji.
-- Návrh dokumentov v detaile náboru ukazuje len fázu „nabor“; ostatné fázy sú pripravené pre budúce obrazovky a ostávajú v knižnici.
alter table document_rules add column if not exists stage text not null default 'nabor';
alter table document_rules drop constraint if exists document_rules_stage_check;
alter table document_rules add constraint document_rules_stage_check check (stage in ('nabor', 'rezervacia', 'po_predaji'));

-- ───────── 3. Klienti: firemné údaje a dávka importu ─────────
-- Firemné údaje (IČO, DIČ, IČ DPH) potrebuje zmluva o sprostredkovaní. Stĺpce sú voliteľné; import ich napĺňa len s prepínačom --with-company.
-- Číslo dokladu a rodné číslo sa NEUKLADAJÚ (maklér ich dopíše ručne do dokumentu).
alter table clients add column if not exists is_company boolean not null default false;
alter table clients add column if not exists company_name text;
alter table clients add column if not exists ico text;
alter table clients add column if not exists dic text;
alter table clients add column if not exists ic_dph text;
-- Dávka importu: umožní vrátiť celý import (delete from clients where import_batch_id = '…' a nemá nábor ani ocenenie).
alter table clients add column if not exists import_batch_id uuid;
create index if not exists clients_import_batch on clients (import_batch_id) where import_batch_id is not null;

-- ───────── 4. Návrh dokumentov: rodiny šablón a fáza ─────────
-- Rovnaké stĺpce výstupu ako v 0005, aby sa nezmenilo rozhranie. Rozdiely:
--  • pravidlo sa spáruje so šablónou podľa kódu ALEBO podľa rodiny (jeden riadok na každý variant, vždy najnovšia verzia),
--  • berú sa len pravidlá fázy „nabor“,
--  • ak pravidlu zodpovedá viac riadkov toho istého kódu, vyhrá povinná a nižšia pozícia (ako doteraz).
create or replace function suggest_documents(p_mandate uuid)
  returns table (template_code text, requirement text, sort_pos int, title text, template_version int, template_missing boolean)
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
      select r.template_code as rule_code, r.requirement as req, r.position as pos
        from document_rules r
       where r.active and r.stage = 'nabor' and rule_matches(r.when_cond, m.property_type, m.transaction)
    ),
    latest as (
      select distinct on (t.code) t.code, t.family, t.title, t.version
        from document_templates t order by t.code, t.version desc
    ),
    cand as (
      select l.code as code, h.req, h.pos, l.title as title, l.version as version, false as missing
        from hit h join latest l on (l.code = h.rule_code or l.family = h.rule_code)
      union all
      select h.rule_code, h.req, h.pos, null::text, null::int, true
        from hit h
       where not exists (select 1 from latest l where l.code = h.rule_code or l.family = h.rule_code)
    ),
    best as (
      select distinct on (c.code) c.code, c.req, c.pos, c.title, c.version, c.missing
        from cand c order by c.code, (c.req = 'povinna') desc, c.pos
    )
    select b.code, b.req, b.pos, b.title, b.version, b.missing
      from best b order by (b.req = 'povinna') desc, b.pos, b.code;
end $$;
revoke all on function suggest_documents(uuid) from public, anon;
grant execute on function suggest_documents(uuid) to authenticated;
