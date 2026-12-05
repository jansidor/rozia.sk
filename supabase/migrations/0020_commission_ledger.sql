-- Rozia CRM – 0020: denník pohybov provízií (modul Financie → Denník pohybov).
-- Nadväzuje na 0018. Pridáva jednu tabuľku a trigger na deal_commissions. Nič nemaže ani nemení v existujúcich údajoch.
-- Bezpečné spustiť opakovane.
--
-- Každá zmena provízie zapíše do denníka riadok s rozdielom (nie stav), takže súčet riadkov sedí so stavom:
--   zauctovanie    nová provízia (+ hrubá, + nárok makléra, + podiel Rozie)
--   oprava         admin zmenil sumy nevyplatenej provízie (rozdiel)
--   prepocet       zmenilo sa pásmo, lebo pribudol/zmizol starší obchod (rozdiel)
--   vyplata        provízia označená ako vyplatená (+ vyplatené)
--   storno_vyplaty výplata vrátená omylom (− vyplatené)
--   zrusenie       obchod znova otvorený, nevyplatená provízia zrušená (− všetko)
-- Zostatok makléra na vyplatenie = súčet „broker“ − súčet „payout“.
-- Denník je len na čítanie: zapisuje ho výhradne trigger. Maklér vidí svoje riadky, admin všetky, Financie nič.

-- ───────── 1. Tabuľka ─────────
create table if not exists commission_ledger (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  mandate_id uuid not null references mandates (id),
  broker_id uuid not null references staff (id),
  kind text not null check (kind in ('zauctovanie', 'oprava', 'prepocet', 'vyplata', 'storno_vyplaty', 'zrusenie')),
  gross numeric(12, 2) not null default 0,
  broker numeric(12, 2) not null default 0,
  company numeric(12, 2) not null default 0,
  payout numeric(12, 2) not null default 0,
  share numeric(4, 3),
  actor uuid,
  note text
);
create index if not exists commission_ledger_broker on commission_ledger (broker_id, at);
create index if not exists commission_ledger_at on commission_ledger (at);
alter table commission_ledger enable row level security;

drop policy if exists "ledger read" on commission_ledger;
create policy "ledger read" on commission_ledger for select to authenticated
  using (broker_id = auth.uid() or app_is_admin());
revoke insert, update, delete, truncate on commission_ledger from anon, authenticated;
revoke all on commission_ledger from anon;

-- ───────── 2. Trigger ─────────
create or replace function commission_ledger_log() returns trigger
  language plpgsql security definer set search_path = public as
$$
declare who uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    insert into commission_ledger (mandate_id, broker_id, kind, gross, broker, company, share, actor)
      values (new.mandate_id, new.broker_id, 'zauctovanie', new.gross, new.broker_amount, new.company_amount, new.share, who);
    if new.status = 'vyplatena' then
      insert into commission_ledger (mandate_id, broker_id, kind, payout, share, actor)
        values (new.mandate_id, new.broker_id, 'vyplata', new.broker_amount, new.share, who);
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.status = 'vyplatena' then
      insert into commission_ledger (mandate_id, broker_id, kind, payout, share, actor)
        values (old.mandate_id, old.broker_id, 'storno_vyplaty', -old.broker_amount, old.share, who);
    end if;
    insert into commission_ledger (mandate_id, broker_id, kind, gross, broker, company, share, actor)
      values (old.mandate_id, old.broker_id, 'zrusenie', -old.gross, -old.broker_amount, -old.company_amount, old.share, who);
    return old;
  end if;

  -- UPDATE
  if old.broker_id is distinct from new.broker_id then
    -- iný maklér: u pôvodného sa provízia zruší, novému sa zaúčtuje
    insert into commission_ledger (mandate_id, broker_id, kind, gross, broker, company, share, actor)
      values (old.mandate_id, old.broker_id, 'zrusenie', -old.gross, -old.broker_amount, -old.company_amount, old.share, who),
             (new.mandate_id, new.broker_id, 'zauctovanie', new.gross, new.broker_amount, new.company_amount, new.share, who);
  elsif (old.gross, old.broker_amount, old.company_amount) is distinct from (new.gross, new.broker_amount, new.company_amount) then
    insert into commission_ledger (mandate_id, broker_id, kind, gross, broker, company, share, actor)
      values (new.mandate_id, new.broker_id,
              case when old.gross is distinct from new.gross then 'oprava' else 'prepocet' end,
              new.gross - old.gross, new.broker_amount - old.broker_amount, new.company_amount - old.company_amount, new.share, who);
  end if;
  if old.status is distinct from new.status then
    insert into commission_ledger (mandate_id, broker_id, kind, payout, share, actor)
      values (new.mandate_id, new.broker_id,
              case when new.status = 'vyplatena' then 'vyplata' else 'storno_vyplaty' end,
              case when new.status = 'vyplatena' then new.broker_amount else -new.broker_amount end, new.share, who);
  end if;
  return new;
end $$;
revoke all on function commission_ledger_log() from public, anon, authenticated;

drop trigger if exists deal_commissions_ledger on deal_commissions;
create trigger deal_commissions_ledger after insert or update or delete on deal_commissions
  for each row execute function commission_ledger_log();

-- ───────── 3. Prenos existujúcich provízií ─────────
-- Provízie zapísané pred touto migráciou (len tie, ktoré v denníku ešte nemajú žiadny riadok): zaúčtovanie k dátumu zápisu
-- v aktuálnej výške a pri vyplatených aj výplata k dátumu výplaty. Staršie opravy sa spätne nezistia.
insert into commission_ledger (at, mandate_id, broker_id, kind, gross, broker, company, share, actor, note)
  select c.created_at, c.mandate_id, c.broker_id, 'zauctovanie', c.gross, c.broker_amount, c.company_amount, c.share, c.created_by,
         'Prenesené pri zavedení denníka'
  from deal_commissions c
  where not exists (select 1 from commission_ledger l where l.mandate_id = c.mandate_id);
insert into commission_ledger (at, mandate_id, broker_id, kind, payout, share, note)
  select c.paid_at, c.mandate_id, c.broker_id, 'vyplata', c.broker_amount, c.share, 'Prenesené pri zavedení denníka'
  from deal_commissions c
  where c.status = 'vyplatena'
    and not exists (select 1 from commission_ledger l where l.mandate_id = c.mandate_id and l.kind = 'vyplata');
