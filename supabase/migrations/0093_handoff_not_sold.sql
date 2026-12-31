-- Rozia CRM – 0093: predaný nábor sa nedá odovzdať kolegovi.
-- Nadväzuje na 0004 (handoff_mandate). Bezpečné spustiť opakovane. Existujúce údaje sa nemenia.
-- Dôvod: maklér mohol cez priame volanie odovzdať predaný nábor aj s vystavenou faktúrou; provízia a faktúra ostali
-- na pôvodnom makléroch a predaj sa započítal novému. Tlačidlo v aplikácii sa pri predanom nábore nezobrazuje,
-- teraz to stráži aj databáza. Zmenu makléra predaného obchodu robí admin cez zápis provízie (record_commission).
create or replace function public.handoff_mandate(p_mandate uuid, p_to uuid, p_note text default null)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare me uuid := auth.uid(); m mandates; t staff;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into m from mandates where id = p_mandate for update;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if app_role() = 'broker' and m.broker_id <> me then raise exception 'Odovzdať môžete len svoj nábor'; end if;
  if app_role() = 'broker' and m.status = 'predany' then raise exception 'Predaný nábor sa už neodovzdáva. Požiadajte administrátora.'; end if;
  if p_to = m.broker_id then raise exception 'Nábor už patrí tomuto maklérovi'; end if;
  t := handoff_target_ok(p_to);
  update mandates set broker_id = p_to, branch_id = t.branch_id, updated_at = now() where id = p_mandate;
  update clients set owner_id = p_to, branch_id = t.branch_id, updated_at = now() where id = m.client_id;
  if m.valuation_id is not null then
    update valuations set assigned_to = p_to, assigned_at = now() where id = m.valuation_id;
  end if;
  insert into handoffs (mandate_id, valuation_id, from_staff, to_staff, note)
  values (p_mandate, m.valuation_id, m.broker_id, p_to, p_note);
  perform audit('mandate.handoff', 'mandates', p_mandate::text,
                jsonb_build_object('from', m.broker_id, 'to', p_to, 'by', me));
end $function$;
