-- Kontrola importu nehnuteľností z originálu po dvojnásobnom spustení. Na konci po sebe všetko zmaže. Úspech = "IMPORT ORIGINALU PRESIEL".
do $$
declare n int;
begin
  select count(*) into n from mandates where source = 'najbyvanie-crm1';
  if n <> 3 then raise exception 'Nábory z originálu: čakal som 3, je %', n; end if;
  select count(*) into n from clients where source = 'najbyvanie-crm1-owner' and is_placeholder;
  if n <> 2 then raise exception 'Zástupní klienti: čakal som 2, je %', n; end if;
  if not exists (select 1 from mandates m join clients c on c.id = m.client_id where m.source_id = '301' and c.source_id = '9' and not c.is_placeholder
                 and m.broker_id = '00000000-0000-0000-0000-00000000c2a1' and m.status = 'aktivny') then
    raise exception 'Nábor 301 sa mal spojiť so skutočným majiteľom podľa telefónu';
  end if;
  if not exists (select 1 from mandates m join clients c on c.id = m.client_id where m.source_id = '302' and c.is_placeholder
                 and c.owner_id = m.broker_id and m.broker_id = '00000000-0000-0000-0000-00000000c2b1' and m.status = 'archiv' and m.archive_reason is not null) then
    raise exception 'Nábor 302 má mať zástupného majiteľa makléra B a byť v archíve';
  end if;
  if exists (select 1 from mandates where source = 'najbyvanie-crm1' and source_id in ('303', '304')) then raise exception 'Vložil sa nábor, ktorý sa mal preskočiť'; end if;
  delete from mandates where source = 'najbyvanie-crm1';
  delete from clients where source = 'najbyvanie-crm1-owner';
  delete from clients where id = '00000000-0000-0000-0000-0000000c0f09';
  delete from staff where id in ('00000000-0000-0000-0000-00000000c2a1', '00000000-0000-0000-0000-00000000c2b1');
  delete from auth.users where id in ('00000000-0000-0000-0000-00000000c2a1', '00000000-0000-0000-0000-00000000c2b1');
  raise notice 'IMPORT ORIGINALU PRESIEL';
end $$;
