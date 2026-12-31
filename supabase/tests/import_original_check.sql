-- Kontrola importu nehnuteľností z originálu po dvojnásobnom spustení. Na konci po sebe všetko zmaže. Úspech = "IMPORT ORIGINALU PRESIEL".
do $$
declare n int;
begin
  select count(*) into n from mandates where source = 'najbyvanie-crm1';
  if n <> 4 then raise exception 'Nábory z originálu: čakal som 4 (3 + nový 306 z čerstvej zálohy), je %', n; end if;
  select count(*) into n from clients where source = 'najbyvanie-crm1-owner' and is_placeholder;
  if n <> 2 then raise exception 'Zástupní klienti: čakal som 2, je %', n; end if;
  if not exists (select 1 from mandates m join clients c on c.id = m.client_id where m.source_id = '301' and c.source_id = '9' and not c.is_placeholder
                 and m.broker_id = '00000000-0000-0000-0000-00000000c2a1' and m.status = 'archiv' and m.title = 'Upravené maklérom') then
    raise exception 'Nábor 301 sa mal spojiť so skutočným majiteľom, archivovať (predaný v čerstvej zálohe) a ponechať názov upravený maklérom';
  end if;
  if not exists (select 1 from mandates m join clients c on c.id = m.client_id where m.source_id = '302' and c.is_placeholder
                 and c.owner_id = m.broker_id and m.broker_id = '00000000-0000-0000-0000-00000000c2b1' and m.status = 'archiv' and m.archive_reason is not null) then
    raise exception 'Nábor 302 má mať zástupného majiteľa makléra B a byť v archíve';
  end if;
  if not exists (select 1 from mandates m join clients c on c.id = m.client_id where m.source_id = '305' and c.source_id = '9' and not c.is_placeholder) then
    raise exception 'Nábor 305 mal po čerstvej zálohe dostať skutočného majiteľa namiesto zástupného';
  end if;
  if not exists (select 1 from mandates where source_id = '306' and status = 'aktivny') then raise exception 'Nový nábor 306 z čerstvej zálohy chýba'; end if;
  if not exists (select 1 from legacy_deals where source_id = '1' and title = 'Upravené maklérom') then raise exception 'Opakovaný import prepísal obchod upravený v Rozii'; end if;
  if exists (select 1 from mandates where source = 'najbyvanie-crm1' and source_id in ('303', '304')) then raise exception 'Vložil sa nábor, ktorý sa mal preskočiť'; end if;
  select count(*) into n from legacy_deals where source = 'najbyvanie-crm1';
  if n <> 4 then raise exception 'Obchody z originálu: čakal som 4 riadky (2. beh nič nepridá), je %', n; end if;
  if not exists (select 1 from legacy_deals d join mandates m on m.id = d.mandate_id where d.source_id = '1' and m.source_id = '301' and d.amount = 1000 and d.kind = 'provizia' and d.closed_at = '2026-12-15' and d.sale_count = 1) then
    raise exception 'Obchod 1 sa mal spojiť s nábor 301 a mať sumu 1000 a dátum 15. 12.';
  end if;
  if exists (select 1 from legacy_deals where source = 'najbyvanie-crm1' and source_id in ('4', '5')) then raise exception 'Vložil sa obchod, ktorý sa mal preskočiť (zmazaný maklér, otvorený)'; end if;
  delete from legacy_deals where source = 'najbyvanie-crm1';
  delete from mandates where source = 'najbyvanie-crm1';
  delete from clients where source = 'najbyvanie-crm1-owner';
  delete from clients where id = '00000000-0000-0000-0000-0000000c0f09';
  delete from staff where id in ('00000000-0000-0000-0000-00000000c2a1', '00000000-0000-0000-0000-00000000c2b1');
  delete from auth.users where id in ('00000000-0000-0000-0000-00000000c2a1', '00000000-0000-0000-0000-00000000c2b1');
  raise notice 'IMPORT ORIGINALU PRESIEL';
end $$;
