-- Manažér vidí všetky transakcie, maklér len svoje (Transakcie, 0055+).
-- Manažér je maklér s príznakom is_manager (nastavuje len admin, so záznamom do auditu). Pozícia v hierarchii ostáva len text.
-- Zoznam transakcií čítajú stránka aj export CSV cez list_transactions(). Politiky na mandates a deal_commissions sa NEROZŠIRUJÚ,
-- inak by manažér cez priame čítanie videl aj osobné údaje klientov a cudzie nábory.

alter table staff_profiles add column if not exists is_manager boolean not null default false;

create function app_is_manager() returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from staff s join staff_profiles p on p.staff_id = s.id
                   where s.id = auth.uid() and s.active and s.role = 'broker' and p.is_manager) $$;
revoke all on function app_is_manager() from public, anon, authenticated;

-- Admin urči, či maklér je manažér.
create function admin_set_staff_manager(p_staff uuid, p_manager boolean) returns void
  language plpgsql security definer set search_path = public as
$$
declare r text;
begin
  if not coalesce(app_is_admin(), false) then raise exception 'Nedostatočné oprávnenie'; end if;
  select role into r from staff where id = p_staff;
  if not found then raise exception 'Zamestnanec neexistuje'; end if;
  if coalesce(p_manager, false) and r <> 'broker' then raise exception 'Manažér môže byť len maklér'; end if;
  insert into staff_profiles (staff_id, is_manager) values (p_staff, coalesce(p_manager, false))
    on conflict (staff_id) do update set is_manager = excluded.is_manager, updated_at = now();
  perform audit('staff.manager', 'staff', p_staff::text, jsonb_build_object('manager', coalesce(p_manager, false)));
end $$;
revoke all on function admin_set_staff_manager(uuid, boolean) from public, anon;
grant execute on function admin_set_staff_manager(uuid, boolean) to authenticated;

-- Uzavreté obchody (nábory v stave Predaný) a ich zaúčtovaná provízia: admin a manažér všetky, maklér len svoje, iné roly nič.
create function list_transactions() returns table (
  id uuid, title text, transaction text, property_type text, address text, broker_id uuid, broker_name text, branch_id uuid, closed_at timestamptz,
  c_closed_at timestamptz, sale_price numeric, gross numeric, share numeric, broker_amount numeric)
  language sql stable security definer set search_path = public as
$$
  select m.id, m.title, m.transaction, m.property_type, m.address, m.broker_id, b.full_name, m.branch_id, m.closed_at,
         c.closed_at, c.sale_price, c.gross, c.share, c.broker_amount
    from mandates m left join deal_commissions c on c.mandate_id = m.id left join staff b on b.id = m.broker_id
   where m.status = 'predany'
     and (coalesce(app_is_admin(), false) or (app_role() = 'broker' and (m.broker_id = auth.uid() or app_is_manager())))
   order by coalesce(c.closed_at, m.closed_at) desc nulls last
   limit 2000
$$;
revoke all on function list_transactions() from public, anon;
grant execute on function list_transactions() to authenticated;
