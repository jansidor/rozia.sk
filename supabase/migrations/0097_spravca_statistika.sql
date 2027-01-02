-- Rozia CRM – 0097: štatistika a náhľady pre lokálneho správcu Rozie (nadväzuje na 0096, rovnaký účet v spravca_access).
-- Len čítanie cez dve funkcie. Nič nemení.
--  spravca_statistika: surové riadky pre KPI (makléri, nábory, pridelené ocenenia, provízie). NIE sú v nich klienti ani texty, len id makléra, stavy, dátumy a sumy.
--    KPI sa z nich počítajú v programe rovnako ako na stránke Výkon (lib/crm/kpi.ts).
--  spravca_nahlad: posledné nové nábory a posledné vytvorené dokumenty (zmluvy) s menom klienta, makléra a názvom. Je to ÚDAJ KLIENTOV: program ho ukáže len v okne na počítači majiteľa,
--    neposiela ho do Clauda ani do pamäte. Obsah dokumentov sa nevracia, len kód šablóny, stav a dátum.
-- Bezpečné spustiť opakovane.

create or replace function spravca_statistika(p_dni integer default 400)
  returns jsonb language plpgsql stable security definer set search_path = public as
$$
declare d integer := least(greatest(coalesce(p_dni, 400), 30), 800); od timestamptz;
begin
  if not app_is_spravca() then raise exception 'Nemáte oprávnenie'; end if;
  od := now() - make_interval(days => d);
  return jsonb_build_object(
    'makleri', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'meno', s.full_name, 'aktivny', s.active) order by s.full_name), '[]'::jsonb) from staff s where s.role = 'broker'),
    'nabory', (select coalesce(jsonb_agg(jsonb_build_object('broker_id', m.broker_id, 'status', m.status, 'created_at', m.created_at, 'closed_at', m.closed_at, 'valuation_id', m.valuation_id)), '[]'::jsonb)
                 from mandates m where m.status = 'aktivny' or m.created_at >= od or m.closed_at >= od),
    'ocenenia', (select coalesce(jsonb_agg(jsonb_build_object('assigned_to', v.assigned_to, 'status', v.status, 'assigned_at', v.assigned_at)), '[]'::jsonb)
                   from valuations v where v.assigned_to is not null and v.assigned_at >= od),
    'provizie', (select coalesce(jsonb_agg(jsonb_build_object('broker_id', c.broker_id, 'closed_at', c.closed_at, 'gross', c.gross, 'broker_amount', c.broker_amount, 'company_amount', c.company_amount)), '[]'::jsonb)
                   from deal_commissions c where c.closed_at >= od));
end $$;
revoke all on function spravca_statistika(integer) from public, anon;
grant execute on function spravca_statistika(integer) to authenticated;

create or replace function spravca_nahlad(p_limit integer default 15)
  returns jsonb language plpgsql stable security definer set search_path = public as
$$
declare n integer := least(greatest(coalesce(p_limit, 15), 1), 50);
begin
  if not app_is_spravca() then raise exception 'Nemáte oprávnenie'; end if;
  return jsonb_build_object(
    'nabory', (select coalesce(jsonb_agg(x order by (x->>'created_at') desc), '[]'::jsonb) from (
        select jsonb_build_object('id', m.id, 'created_at', m.created_at, 'nazov', m.title, 'transakcia', m.transaction, 'typ', m.property_type, 'adresa', m.address,
                                  'cena', m.asking_price, 'klient', c.full_name, 'makler', s.full_name, 'stav', m.status) x
          from mandates m join clients c on c.id = m.client_id left join staff s on s.id = m.broker_id order by m.created_at desc limit n) t),
    'dokumenty', (select coalesce(jsonb_agg(x order by (x->>'created_at') desc), '[]'::jsonb) from (
        select jsonb_build_object('id', d.id, 'created_at', d.created_at, 'sablona', d.template_code, 'stav', d.status, 'chyba_poli', coalesce(array_length(d.missing_fields, 1), 0),
                                  'nabor', m.title, 'klient', c.full_name, 'makler', s.full_name) x
          from client_documents d join clients c on c.id = d.client_id left join mandates m on m.id = d.mandate_id left join staff s on s.id = d.created_by order by d.created_at desc limit n) t));
end $$;
revoke all on function spravca_nahlad(integer) from public, anon;
grant execute on function spravca_nahlad(integer) to authenticated;
