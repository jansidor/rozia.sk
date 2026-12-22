-- Rozia CRM – 0048: čas úlohy (napr. obhliadky) pre Kalendár.
-- Nadväzuje na 0002 až 0047. Pridáva stĺpec crm_tasks.due_time a nahrádza add_crm_task verziou s parametrom p_time. Bezpečné spustiť opakovane.
-- Čas je bez dátumu a pásma: berie sa ako čas v Bratislave. Úloha s časom musí mať aj dátum.

alter table crm_tasks add column if not exists due_time time;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'crm_tasks_time_needs_date') then
    alter table crm_tasks add constraint crm_tasks_time_needs_date check (due_time is null or due_date is not null);
  end if;
end $$;

drop function if exists add_crm_task(text, date, text, uuid, uuid, uuid);
create or replace function add_crm_task(p_title text, p_due date default null, p_note text default null,
                                        p_client uuid default null, p_mandate uuid default null, p_owner uuid default null,
                                        p_time time default null)
  returns uuid language plpgsql security definer set search_path = public as
$$
declare t text := btrim(coalesce(p_title, '')); n text := nullif(btrim(coalesce(p_note, '')), ''); who uuid; nid uuid; c clients; m mandates;
begin
  if coalesce(app_role(), '') not in ('broker', 'admin') then raise exception 'Nedostatočné oprávnenie'; end if;
  if t = '' then raise exception 'Napíšte úlohu'; end if;
  if char_length(t) > 200 then raise exception 'Úloha je príliš dlhá'; end if;
  if n is not null and char_length(n) > 1000 then raise exception 'Poznámka je príliš dlhá'; end if;
  if note_has_personal_number(t) or (n is not null and note_has_personal_number(n)) then
    raise exception 'Do úlohy nezadávajte rodné číslo ani číslo dokladu';
  end if;
  if p_time is not null and p_due is null then raise exception 'Čas úlohy vyžaduje dátum'; end if;
  who := coalesce(p_owner, auth.uid());
  if who is distinct from auth.uid() and not coalesce(app_is_admin(), false) then raise exception 'Úlohu môžete pridať len sebe'; end if;
  if not exists (select 1 from staff where id = who and active and role in ('broker', 'admin')) then raise exception 'Vyberte makléra'; end if;
  if p_client is not null then
    select * into c from clients where id = p_client;
    if not found then raise exception 'Klient neexistuje'; end if;
    if not coalesce(app_is_admin(), false) and c.owner_id is distinct from who then raise exception 'Klient nie je váš'; end if;
  end if;
  if p_mandate is not null then
    select * into m from mandates where id = p_mandate;
    if not found then raise exception 'Nábor neexistuje'; end if;
    if not coalesce(app_is_admin(), false) and m.broker_id is distinct from who then raise exception 'Nábor nie je váš'; end if;
  end if;
  insert into crm_tasks (owner_id, created_by, title, note, due_date, due_time, client_id, mandate_id)
    values (who, auth.uid(), t, n, p_due, p_time, p_client, p_mandate) returning id into nid;
  perform audit('task.add', 'crm_tasks', nid::text, jsonb_build_object('owner', who));
  return nid;
end $$;
revoke all on function add_crm_task(text, date, text, uuid, uuid, uuid, time) from public, anon;
grant execute on function add_crm_task(text, date, text, uuid, uuid, uuid, time) to authenticated;
