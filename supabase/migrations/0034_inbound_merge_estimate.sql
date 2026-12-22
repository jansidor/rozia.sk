-- Rozia CRM – 0034: leady z nacenime.sk k tomu istému odhadu sa spoja do jedného klienta a jedného ocenenia.
-- Nadväzuje na 0001 až 0033. Mení jednu funkciu (process_inbound_event). Nemení tabuľky ani existujúce údaje. Bezpečné spustiť opakovane.
--
-- Dôvod: zákazník z jedného odhadu môže vyplniť dva formuláre (Odhad v PDF: e-mail + súhlas, Zavolajte mi: meno + telefón).
-- Nacenime z nich pošle dve udalosti (každá s vlastným id leadu) a vznikli dvaja klienti („Bez mena“ s e-mailom a meno s telefónom).
-- Nacenime teraz posiela aj `odhad_id`. Ak v CRM už je ocenenie z nacenime s rovnakým odhad_id (nie staršie ako 7 dní)
-- a kontakty si neprotirečia (rôzny telefón alebo e-mail = iný človek), nová udalosť doplní chýbajúce meno, telefón, e-mail
-- a údaje odhadu do existujúceho klienta a ocenenia. Nové ocenenie ani klient nevzniknú, pridelenie makléra sa nemení.
-- Udalosti bez odhad_id (staršie, skúšobné) sa spracujú ako doteraz.

create or replace function process_inbound_event(p_event uuid) returns uuid
  language plpgsql security definer set search_path = public as
$$
#variable_conflict use_variable
declare
  e inbound_events; pl jsonb; lead text; v_id uuid; c_id uuid; br uuid;
  phone text; mail text; obec text; area numeric; lo numeric; hi numeric;
  odhad text; meno text; new_payload jsonb; old_payload jsonb;
begin
  if coalesce(auth.role(), 'service_role') <> 'service_role' then raise exception 'Len server'; end if;
  select * into e from inbound_events where id = p_event for update;
  if not found then raise exception 'Udalosť neexistuje'; end if;
  if e.status = 'processed' then
    select id into v_id from valuations where inbound_event_id = e.id;
    return v_id;
  end if;

  begin
    pl := e.payload;
    if jsonb_typeof(pl) is distinct from 'object' then raise exception 'Telo udalosti nie je objekt'; end if;
    if coalesce(pl ->> 'id', '') !~ '^\d{1,12}$' then raise exception 'Chýba platné id leadu'; end if;
    lead := pl ->> 'id';
    if e.event_id <> 'nacenime-lead-' || lead then raise exception 'ID udalosti nesedí s telom'; end if;

    phone := nullif(btrim(coalesce(pl ->> 'telefon', '')), '');
    mail := nullif(lower(btrim(coalesce(pl ->> 'email', ''))), '');
    if phone is null and mail is null then raise exception 'Lead nemá kontakt'; end if;
    if phone is null and coalesce(pl ->> 'ziadost', '') <> 'pdf_suhlas' then
      raise exception 'Lead bez telefónu a bez súhlasu s kontaktovaním';
    end if;

    area := nullif(btrim(coalesce(pl ->> 'vymera', '')), '')::numeric;
    lo := nullif(btrim(coalesce(pl ->> 'cena_od', '')), '')::numeric;
    hi := nullif(btrim(coalesce(pl ->> 'cena_do', '')), '')::numeric;
    if area is not null and (area <= 0 or area >= 1000000) then raise exception 'Neplatná výmera'; end if;
    if (lo is not null and lo < 0) or (hi is not null and hi < 0) then raise exception 'Neplatná cena'; end if;
    obec := nullif(btrim(coalesce(pl ->> 'obec', '')), '');
    meno := nullif(btrim(coalesce(pl ->> 'meno', '')), '');
    odhad := case when coalesce(pl ->> 'odhad_id', '') ~ '^\d{1,12}$' then pl ->> 'odhad_id' end;

    new_payload := jsonb_strip_nulls(jsonb_build_object(
      'adresa', nullif(btrim(coalesce(pl ->> 'adresa', '')), ''), 'psc', pl -> 'psc', 'obec', obec,
      'stav', pl -> 'stav', 'dovod', pl -> 'dovod', 'dom_popis', pl -> 'dom_popis',
      'predstava_ceny', pl -> 'predstava_ceny', 'ziadost', pl -> 'ziadost', 'vysledok', pl -> 'vysledok',
      'vytvorene_v_nacenime', pl -> 'vytvorene', 'odhad_id', odhad));

    -- idempotencia aj pre prípad, že ocenenie už existuje (napr. ručne zaznamenané)
    select id into v_id from valuations where source = 'nacenime' and source_id = lead;

    -- ten istý odhad = ten istý zákazník: dva formuláre z jedného odhadu sa spoja (viď hlavička súboru)
    if v_id is null and odhad is not null then
      perform pg_advisory_xact_lock(hashtext('nacenime-odhad-' || odhad));
      select v.id, v.client_id, v.payload into v_id, c_id, old_payload
        from valuations v join clients c on c.id = v.client_id
       where v.source = 'nacenime' and v.payload ->> 'odhad_id' = odhad and v.created_at > now() - interval '7 days'
         and (phone is null or c.phone is null or regexp_replace(c.phone, '\D', '', 'g') = regexp_replace(phone, '\D', '', 'g'))
         and (mail is null or c.email is null or lower(c.email) = mail)
       order by v.created_at desc limit 1;
      if v_id is not null then
        update clients set
          phone = coalesce(clients.phone, merge_phone.p),
          email = coalesce(clients.email, merge_phone.m),
          full_name = case when clients.full_name = 'Bez mena' and merge_phone.n is not null then merge_phone.n else clients.full_name end,
          updated_at = now()
         from (select phone as p, mail as m, meno as n) merge_phone
         where clients.id = c_id;
        -- staré hodnoty vyhrávajú, nové dopĺňajú chýbajúce; žiadosť o telefonát prevážia PDF
        update valuations set payload = new_payload || old_payload
               || case when pl ->> 'ziadost' = 'telefonat' then '{"ziadost":"telefonat"}'::jsonb else '{}'::jsonb end
         where id = v_id;
        perform audit('inbound.merged', 'valuations', v_id::text, jsonb_build_object('event', e.event_id));
      end if;
    end if;

    if v_id is null then
      insert into clients (full_name, phone, email, address, source, source_id)
      values (coalesce(meno, 'Bez mena'), phone, mail,
              nullif(concat_ws(', ', nullif(btrim(coalesce(pl ->> 'adresa', '')), ''),
                               nullif(concat_ws(' ', nullif(btrim(coalesce(pl ->> 'psc', '')), ''), obec), '')), ''),
              'nacenime', lead)
      on conflict (source, source_id) do update set updated_at = now()
      returning id into c_id;

      br := case when obec is null then null else branch_for_municipality(obec) end;

      insert into valuations (client_id, branch_id, status, source, source_id, inbound_event_id, property_type, city_slug,
                              area_m2, estimate_low, estimate_high, payload)
      values (c_id, br, 'nepridelene', 'nacenime', lead, e.id, nullif(btrim(coalesce(pl ->> 'typ', '')), ''),
              case when obec is null then null else norm_text(obec) end, area, lo, hi,
              -- kontakt (meno, telefón, e-mail) je v clients, do payloadu sa nekopíruje
              new_payload)
      returning id into v_id;

      -- nepodarené automatické pridelenie nesmie zahodiť lead: ocenenie ostane v Nepridelených
      begin
        perform auto_assign_valuation(v_id);
      exception when others then
        null;
      end;
    end if;

    update inbound_events set status = 'processed', processed_at = now(), error = null where id = e.id;
    perform audit('inbound.processed', 'valuations', v_id::text, jsonb_build_object('event', e.event_id));
    return v_id;
  exception when others then
    update inbound_events set status = 'error', error = left(sqlerrm, 300) where id = e.id;
    return null;
  end;
end $$;

revoke all on function process_inbound_event(uuid) from public, anon, authenticated;
