-- Kontrola importu z crm2 po dvojnásobnom spustení vygenerovaného SQL (idempotencia). Na konci po sebe všetko zmaže.
-- Úspech = "IMPORT CRM2 PRESIEL".
do $$
declare n int;
begin
  select count(*) into n from clients where source = 'najbyvanie-import';
  if n <> 4 then raise exception 'Klienti: čakal som 4, je %', n; end if;
  select count(*) into n from clients where source = 'najbyvanie-import' and owner_id is null;
  if n <> 2 then raise exception 'Klienti bez vlastníka (na pridelenie): čakal som 2, je %', n; end if;
  if (select branch_id from clients where source = 'najbyvanie-import' and source_id = '102') is distinct from (select id from branches where name = 'Martin') then
    raise exception 'Pobočka klienta sa neodvodila od makléra';
  end if;

  if not exists (select 1 from clients where source = 'najbyvanie-import' and source_id = '101' and full_name = 'Upravené v Rozii' and phone = '+421900000000') then
    raise exception 'Opakovaný import prepísal zmenu klienta spravenú v Rozii';
  end if;

  select count(*) into n from mandates where source = 'najbyvanie-import';
  if n <> 4 then raise exception 'Nábory: čakal som 4, je %', n; end if;
  if not exists (select 1 from mandates m join clients c on c.id = m.client_id
                 where m.source_id = '201' and c.source_id = '101' and m.transaction = 'predaj' and m.property_type = 'byty'
                   and m.asking_price = 125000 and m.status = 'aktivny' and m.broker_id = '00000000-0000-0000-0000-00000000c2a1') then
    raise exception 'Nábor 201 nesedí';
  end if;
  if not exists (select 1 from mandates where source_id = '202' and transaction = 'prenajom' and property_type = 'domy'
                   and broker_id = '00000000-0000-0000-0000-00000000c2b1') then
    raise exception 'Nábor 202 (prenájom, maklér s veľkými písmenami v e-maile) nesedí';
  end if;
  if not exists (select 1 from mandates where source_id = '203' and status = 'predany' and asking_price is null
                   and broker_id = '00000000-0000-0000-0000-00000000c2a1') then
    raise exception 'Nábor 203 (bez makléra → vlastník klienta, predaný, bez ceny) nesedí';
  end if;
  if not exists (select 1 from mandates where source_id = '209' and status = 'archiv' and archived_at is not null) then
    raise exception 'Nábor 209 (neznámy stav → archív) nesedí';
  end if;
  if exists (select 1 from mandates where source = 'najbyvanie-import' and source_id in ('204', '205', '206', '207', '208')) then
    raise exception 'Vložil sa nábor, ktorý sa mal preskočiť';
  end if;

  select count(*) into n from buyer_inquiries where source = 'najbyvanie-import';
  if n <> 2 then raise exception 'Dopyty: čakal som 2, je %', n; end if;
  if not exists (select 1 from buyer_inquiries b join clients c on c.id = b.client_id
                 where b.source_id = '301' and c.source_id = '101' and b.status = 'aktivny'
                   and b.categories = array['byty', 'domy']::text[] and b.broker_id = '00000000-0000-0000-0000-00000000c2a1') then
    raise exception 'Dopyt 301 nesedí';
  end if;
  if not exists (select 1 from buyer_inquiries where source_id = '302' and status = 'uzavrety' and categories = array['byty']::text[]) then
    raise exception 'Dopyt 302 nesedí';
  end if;
  if exists (select 1 from buyer_inquiries where source_id in ('303', '304')) then
    raise exception 'Vložil sa dopyt, ktorý sa mal preskočiť';
  end if;

  -- vrátenie dávky: najprv nábory, potom klienti
  delete from mandates m using clients c where m.client_id = c.id and m.source = 'najbyvanie-import'
    and c.import_batch_id = '11111111-2222-3333-4444-555555555555';
  delete from clients where import_batch_id = '11111111-2222-3333-4444-555555555555';
  if exists (select 1 from clients where source = 'najbyvanie-import') or exists (select 1 from mandates where source = 'najbyvanie-import') then
    raise exception 'Vrátenie dávky nezmazalo všetko';
  end if;
  delete from staff where id in ('00000000-0000-0000-0000-00000000c2a1', '00000000-0000-0000-0000-00000000c2b1');
  delete from auth.users where id in ('00000000-0000-0000-0000-00000000c2a1', '00000000-0000-0000-0000-00000000c2b1');
  raise notice 'IMPORT CRM2 PRESIEL';
end $$;
