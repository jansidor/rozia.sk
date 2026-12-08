-- Rozia CRM – 0026: notifikácie (modul Compliance → Notifikácie, zvonček v menu).
-- Nadväzuje na 0002 až 0025. Pridáva tabuľku notifications, štyri funkcie a spúšťače, ktoré pri udalostiach zapíšu upozornenie.
-- Bezpečné spustiť opakovane. Existujúce údaje sa nemenia.
--
-- Kto čo dostane:
--   * nový dopyt z webu (leads)                        → všetci admini
--   * zmena kroku obchodu (mandates.deal_step)         → maklér náboru, ak krok zmenil niekto iný; inak admini
--   * zaúčtovaná alebo vyplatená provízia              → maklér
--   * žiadosť o dobropis                               → admini; rozhodnutie → žiadateľ
--   * faktúra makléra nahraná                          → admini; prijatá alebo vrátená → maklér
-- Text upozornenia je krátky a bez osobných údajov (len druh udalosti a názov náboru).

-- ───────── 1. Tabuľka ─────────
create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references staff (id) on delete cascade,
  kind text not null check (kind in ('dopyt', 'krok', 'provizia', 'dobropis', 'faktura')),
  title text not null check (char_length(title) between 1 and 200),
  link text check (link is null or link ~ '^/crm/[a-z0-9/_-]*$'),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists notifications_staff_idx on notifications (staff_id, created_at desc);
create index if not exists notifications_unread_idx on notifications (staff_id) where read_at is null;
alter table notifications enable row level security;

drop policy if exists "notifications read own" on notifications;
create policy "notifications read own" on notifications for select to authenticated using (staff_id = auth.uid());
revoke insert, update, delete, truncate on notifications from anon, authenticated;
revoke all on notifications from anon;

-- ───────── 2. Zápis upozornenia (interná funkcia) ─────────
-- p_staff = konkrétny zamestnanec, alebo null = všetci aktívni admini. Zamestnanec, ktorý udalosť spôsobil, upozornenie nedostane.
create or replace function notify_staff(p_staff uuid, p_kind text, p_title text, p_link text) returns void
  language plpgsql security definer set search_path = public as
$$
begin
  insert into notifications (staff_id, kind, title, link)
    select s.id, p_kind, left(p_title, 200), p_link
      from staff s
     where s.active and s.id is distinct from auth.uid()
       and ((p_staff is not null and s.id = p_staff) or (p_staff is null and s.role = 'admin'));
end $$;
revoke all on function notify_staff(uuid, text, text, text) from public, anon, authenticated;

-- ───────── 3. Spúšťače ─────────
create or replace function notify_lead() returns trigger language plpgsql security definer set search_path = public as
$$
begin
  perform notify_staff(null, 'dopyt', 'Nový dopyt z webu: ' || case new.kind when 'ocenenie' then 'ocenenie' when 'kontakt' then 'kontakt'
                                                                         when 'kariera' then 'kariéra' else 'dopyt' end, '/crm/dopyty/');
  return new;
end $$;
drop trigger if exists leads_notify on leads;
create trigger leads_notify after insert on leads for each row execute function notify_lead();

create or replace function notify_deal_step() returns trigger language plpgsql security definer set search_path = public as
$$
declare t text := 'Nábor „' || left(coalesce(new.title, 'bez názvu'), 80) || '“: krok ' || new.deal_step || ' z 7';
begin
  if new.deal_step is distinct from old.deal_step then
    if new.broker_id is not null and new.broker_id is distinct from auth.uid() then
      perform notify_staff(new.broker_id, 'krok', t, '/crm/nabory/' || new.id || '/');
    else
      perform notify_staff(null, 'krok', t, '/crm/nabory/' || new.id || '/');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists mandates_notify_step on mandates;
create trigger mandates_notify_step after update of deal_step on mandates for each row execute function notify_deal_step();

create or replace function notify_commission() returns trigger language plpgsql security definer set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    perform notify_staff(new.broker_id, 'provizia', 'Zaúčtovaná provízia z uzavretého obchodu', '/crm/provizie/');
  elsif new.status = 'vyplatena' and old.status is distinct from 'vyplatena' then
    perform notify_staff(new.broker_id, 'provizia', 'Provízia je vyplatená', '/crm/provizie/');
  end if;
  return new;
end $$;
drop trigger if exists commissions_notify on deal_commissions;
create trigger commissions_notify after insert or update of status on deal_commissions for each row execute function notify_commission();

create or replace function notify_credit() returns trigger language plpgsql security definer set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    perform notify_staff(null, 'dobropis', 'Nová žiadosť o dobropis', '/crm/dobropisy/');
  elsif new.status <> 'caka' and old.status = 'caka' then
    perform notify_staff(new.requested_by, 'dobropis', case new.status when 'schvalena' then 'Dobropis schválený' else 'Žiadosť o dobropis zamietnutá' end, '/crm/dobropisy/');
  end if;
  return new;
end $$;
drop trigger if exists credit_notify on credit_requests;
create trigger credit_notify after insert or update of status on credit_requests for each row execute function notify_credit();

create or replace function notify_broker_invoice() returns trigger language plpgsql security definer set search_path = public as
$$
begin
  if tg_op = 'INSERT' then
    perform notify_staff(null, 'faktura', 'Maklér nahral faktúru na kontrolu', '/crm/faktury/');
  elsif new.status <> 'nahrata' and old.status = 'nahrata' then
    perform notify_staff(new.broker_id, 'faktura', case new.status when 'prijata' then 'Vaša faktúra je prijatá' else 'Vaša faktúra bola vrátená' end, '/crm/faktury/');
  end if;
  return new;
end $$;
drop trigger if exists broker_invoices_notify on broker_invoices;
create trigger broker_invoices_notify after insert or update of status on broker_invoices for each row execute function notify_broker_invoice();

-- ───────── 4. Čítanie a označenie ako prečítané ─────────
create or replace function unread_notifications() returns int
  language sql stable security definer set search_path = public as
$$ select count(*)::int from notifications where staff_id = auth.uid() and read_at is null $$;
revoke all on function unread_notifications() from public, anon;
grant execute on function unread_notifications() to authenticated;

-- p_id null = všetky moje neprečítané. Pri tom sa zmažú moje prečítané upozornenia staršie ako 90 dní.
create or replace function mark_notifications_read(p_id uuid default null) returns void
  language plpgsql security definer set search_path = public as
$$
begin
  if auth.uid() is null then raise exception 'Nedostatočné oprávnenie'; end if;
  update notifications set read_at = now() where staff_id = auth.uid() and read_at is null and (p_id is null or id = p_id);
  delete from notifications where staff_id = auth.uid() and read_at < now() - interval '90 days';
end $$;
revoke all on function mark_notifications_read(uuid) from public, anon;
grant execute on function mark_notifications_read(uuid) to authenticated;
