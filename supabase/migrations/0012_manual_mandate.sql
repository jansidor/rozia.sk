-- Rozia CRM – 0012: nový nábor bez ocenenia (tlačidlo „Nový nábor“) a zmena typu nehnuteľnosti v nábore.
-- Nadväzuje na 0002 až 0011. Len pridáva funkcie, nič nemaže ani nemení v údajoch. Bezpečné spustiť opakovane.
--
-- Maklér (alebo admin) vyberie typ nehnuteľnosti (byt, dom, pozemok) a transakciu (predaj, prenájom), vyplní klienta a vznikne nábor.
-- Dokumenty sa k náboru priradia podľa typu a transakcie cez pravidlá document_rules (suggest_documents z 0011),
-- teda z knižnice šablón prevzatej z crm2. Zmena typu v detaile náboru zmení aj navrhnuté dokumenty.

-- ───────── 1. Povolené typy pre ručný nábor ─────────
create or replace function manual_property_type(t text) returns text language sql immutable as
$$ select case norm_property_type(t) when 'byty' then 'byty' when 'domy' then 'domy' when 'pozemky' then 'pozemky' end $$;
revoke all on function manual_property_type(text) from public, anon, authenticated;

-- ───────── 2. Nový nábor ─────────
-- Klient: ak maklér už má klienta s rovnakým telefónom alebo e-mailom, použije sa ten (nevznikne duplikát). Inak vznikne nový (zdroj „manual“).
create or replace function create_mandate_manual(
  p_property_type text, p_transaction text, p_full_name text,
  p_phone text default null, p_email text default null, p_address text default null
) returns uuid
  language plpgsql security definer set search_path = public as
$$
declare me uuid := auth.uid(); my_branch uuid; ptype text; c_id uuid; m_id uuid; nm text; ph text; em text; adr text; ttl text;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nábor môže vytvoriť len maklér'; end if;
  ptype := manual_property_type(p_property_type);
  if ptype is null then raise exception 'Vyberte typ nehnuteľnosti: byt, dom alebo pozemok'; end if;
  if p_transaction is null or p_transaction not in ('predaj', 'prenajom') then raise exception 'Vyberte predaj alebo prenájom'; end if;
  nm := btrim(coalesce(p_full_name, ''));
  if length(nm) = 0 or length(nm) > 120 then raise exception 'Uveďte meno a priezvisko'; end if;
  ph := nullif(btrim(coalesce(p_phone, '')), '');
  em := nullif(lower(btrim(coalesce(p_email, ''))), '');
  adr := nullif(btrim(coalesce(p_address, '')), '');
  if (ph is not null and length(ph) > 40) or (em is not null and (length(em) > 200 or em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')) or (adr is not null and length(adr) > 300) then
    raise exception 'Skontrolujte telefón, e-mail a adresu';
  end if;

  my_branch := app_branch();

  select c.id into c_id from clients c
   where c.owner_id = me
     and ((ph is not null and norm_phone(ph) is not null and norm_phone(c.phone) = norm_phone(ph))
       or (em is not null and lower(c.email) = em))
   order by c.created_at desc limit 1;
  if c_id is null then
    insert into clients (owner_id, branch_id, full_name, phone, email, source)
    values (me, my_branch, nm, ph, em, 'manual')
    returning id into c_id;
  end if;

  ttl := concat_ws(', ', case ptype when 'byty' then 'Byt' when 'domy' then 'Dom' else 'Pozemok' end, adr);
  insert into mandates (client_id, broker_id, branch_id, title, transaction, property_type, address)
  values (c_id, me, my_branch, ttl, p_transaction, ptype, adr)
  returning id into m_id;

  perform audit('mandate.created', 'mandates', m_id::text,
    jsonb_build_object('manual', true, 'property_type', ptype, 'transaction', p_transaction, 'by', me));
  return m_id;
end $$;
revoke all on function create_mandate_manual(text, text, text, text, text, text) from public, anon;
grant execute on function create_mandate_manual(text, text, text, text, text, text) to authenticated;

-- ───────── 3. Zmena typu a transakcie v nábore ─────────
-- Priamo ich maklér meniť nesmie (guard_mandate_columns z 0009), preto funkcia s kontrolou vlastníctva a auditom.
create or replace function set_mandate_type(p_mandate uuid, p_property_type text, p_transaction text) returns void
  language plpgsql security definer set search_path = public as
$$
declare m mandates; ptype text;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  select * into m from mandates where id = p_mandate for update;
  if not found then raise exception 'Nábor neexistuje'; end if;
  if app_role() = 'broker' and m.broker_id <> auth.uid() then raise exception 'Nábor nie je váš'; end if;
  if m.status <> 'aktivny' then raise exception 'Nábor nie je aktívny'; end if;
  ptype := manual_property_type(p_property_type);
  if ptype is null then raise exception 'Vyberte typ nehnuteľnosti: byt, dom alebo pozemok'; end if;
  if p_transaction is null or p_transaction not in ('predaj', 'prenajom') then raise exception 'Vyberte predaj alebo prenájom'; end if;
  if norm_property_type(m.property_type) is not distinct from ptype and m.transaction = p_transaction then return; end if;
  update mandates set property_type = ptype, transaction = p_transaction, updated_at = now() where id = p_mandate;
  perform audit('mandate.type_changed', 'mandates', p_mandate::text,
    jsonb_build_object('from', jsonb_build_object('property_type', m.property_type, 'transaction', m.transaction),
                       'to', jsonb_build_object('property_type', ptype, 'transaction', p_transaction)));
end $$;
revoke all on function set_mandate_type(uuid, text, text) from public, anon;
grant execute on function set_mandate_type(uuid, text, text) to authenticated;
